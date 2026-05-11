// AI Advisor — 通过 AWS CLI 调用 Bedrock Claude Opus 4.7，给扫描结果加智能建议
//
// 架构：
//   前端 invoke get_ai_advice(advice_type, items_json)
//     → 本模块拼 prompt → aws bedrock-runtime converse → 解析 JSON → 写缓存 → 返回
//
// 依赖：AWS CLI + Bedrock access（需本地 `aws configure` 并开通 Claude 模型）
// 缓存：~/.lemonkit/ai_cache.json，按 (advice_type + item_key) 去重

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use tokio::process::Command;

const MODEL_ID: &str = "us.anthropic.claude-opus-4-7";
const REGION: &str = "us-west-2";
const BATCH_SIZE: usize = 30;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AIAdvice {
    pub key: String,                 // 条目唯一键（hash / path / bundle_id）
    pub action: String,              // safe_delete / review / keep_all / archive / dedupe
    pub confidence: String,          // high / medium / low
    pub reason: String,              // 一句话理由（中文）
    #[serde(default)]
    pub keep: Option<String>,        // 建议保留的 path（重复文件/相似图片用）
    #[serde(default)]
    pub delete: Vec<String>,         // 建议删除的 path 列表
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AIAdviceResponse {
    pub advice: Vec<AIAdvice>,
    pub from_cache: usize,
    pub from_ai: usize,
    pub error: Option<String>,
}

fn cache_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_default();
    let dir = home.join(".lemonkit");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("ai_cache.json")
}

fn load_cache() -> HashMap<String, AIAdvice> {
    let path = cache_path();
    if let Ok(s) = std::fs::read_to_string(&path) {
        if let Ok(map) = serde_json::from_str::<HashMap<String, AIAdvice>>(&s) {
            return map;
        }
    }
    HashMap::new()
}

fn save_cache(cache: &HashMap<String, AIAdvice>) {
    let path = cache_path();
    if let Ok(s) = serde_json::to_string_pretty(cache) {
        let _ = std::fs::write(&path, s);
    }
}

fn system_prompt(advice_type: &str) -> &'static str {
    match advice_type {
        "duplicates" => r#"你是 macOS 系统清理专家。用户给你一批重复文件组（同内容多副本），帮他判断是否安全删除多余副本。

关键判断规则：
- `site-packages/` 或 `venv/` 或 `.venv/` 或 `conda`/`miniforge` 下的文件：keep_all（每个 venv 独立，删了环境就废）
- `.cache/huggingface/` 或 `hub/models--`：review（模型缓存，但多个 snapshot 可能用 symlink 共享，盲删危险）
- `node_modules/`：review（pnpm 有 content-addressable store，其他包管理器每项目独立）
- 构建产物（`target/` `build/` `dist/` `.next/`）：safe_delete（能重新构建）
- 用户文档（Desktop/Documents/Downloads）里同名大文件：safe_delete，保留路径最短/最新那个
- 系统路径 `/Applications/` `/Library/`：keep_all
- 长 hash 文件名（git objects / 内容寻址缓存）：review
- 无法判断：review

输出严格 JSON 数组，每组一个对象：
[{"key":"<hash>","action":"safe_delete|review|keep_all","confidence":"high|medium|low","reason":"一句话中文理由","keep":"<保留的完整路径>","delete":["<删除路径1>",...]}]
只输出 JSON，不要 markdown 代码块。"#,

        "large_files" => r#"你是 macOS 存储清理专家。用户给你一批大文件，帮他判断是否安全删除。

关键规则：
- Xcode DerivedData/Archives、iOS Simulator：safe_delete
- .dmg / .pkg 安装包（已安装的软件）：safe_delete
- 视频/音频在 Downloads 且名字像临时下载：review
- 用户珍贵文件（照片/文档/视频在 Documents/Desktop）：keep
- 虚拟机磁盘 .vmdk/.qcow2：review（可能在用）
- Docker overlay2、colima：review（清理可能影响运行中容器）
- 数据库文件 .sqlite / .db：keep
- 模型权重 .safetensors / .gguf / .bin（几 GB）：review（可能在用）
- 日志文件 .log > 1GB：safe_delete

输出严格 JSON 数组，每文件一对象：
[{"key":"<path>","action":"safe_delete|review|keep|archive","confidence":"high|medium|low","reason":"一句话中文理由"}]
只输出 JSON。"#,

        "similar_photos" => r#"你是照片整理助手。用户给你相似/截图组，帮他判断保留哪张、删哪些。

规则：
- 截图组：保留最新的，其他 safe_delete
- 相似尺寸：保留文件最大（通常质量最好）的
- 日期很久（>1 年）的截图：可安全删
- Desktop 和 Downloads 的截图：safe_delete
- Photos Library 内的：review（在相册里管理）

输出严格 JSON 数组：
[{"key":"<group_id>","action":"safe_delete|review","confidence":"high|medium|low","reason":"一句话","keep":"<保留路径>","delete":["<删除路径>"]}]
只输出 JSON。"#,

        "app_uninstall" => r#"你是 macOS 应用管理助手。用户给你一批应用列表，帮他判断哪些适合卸载。

规则：
- 系统关键应用（Safari/Mail/Messages/Calendar/Photos 等 Apple 自带）：keep
- 开发必备（Xcode/Docker/VSCode/iTerm/Chrome）：keep
- 长期不用的三方应用（不在常用列表）：review
- 同类多个应用（装了 3 个视频播放器）：review
- 残留大于应用本体：review（卸载时清理残留收益大）

输出严格 JSON 数组：
[{"key":"<bundle_id>","action":"safe_uninstall|review|keep","confidence":"high|medium|low","reason":"一句话中文理由"}]
只输出 JSON。"#,

        "browser_privacy" => r#"你是隐私清理助手。用户给你浏览器各类数据，帮他判断清理优先级。

规则：
- cache: safe_delete（随时可重建）
- service_worker: safe_delete（离线站点数据）
- history: review（清了失去历史）
- cookies: review（清了要重新登录）

输出严格 JSON 数组：
[{"key":"<browser>:<category>","action":"safe_delete|review|keep","confidence":"high|medium|low","reason":"一句话"}]
只输出 JSON。"#,

        "deep_clean" => r#"你是 macOS 开发环境深度清理专家。用户给你系统隐藏大户目录（Xcode/HF/Docker/cargo/go 等），帮判断：应删、应外挂、应保留。

输出 action：
- safe_delete: 可安全清空内容（目录保留）
- movable: 建议外挂到外置 SSD（容量大、可再生、写入多）
- review: 需人工判断（如包含项目数据）
- keep: 不要动

规则：
- HuggingFace/PyTorch Hub/cargo/go mod/pnpm store/npm/pip 缓存 → movable（大且可再生）
- Xcode DerivedData/iOS DeviceSupport → safe_delete（Xcode 重建）
- iOS Simulator → movable（大但不能直接删，会失配置）
- Docker/OrbStack/Colima VM → movable（大，但挪前停容器）
- 用户缓存 ~/Library/Caches → safe_delete
- 崩溃报告、Homebrew 缓存 → safe_delete
- Mail、Messages、WeChat/QQ 数据 → keep（重要聊天记录）
- 下载/桌面/影片/Downloads → review（看是否还需要）

输出严格 JSON 数组：
[{"key":"<key>","action":"safe_delete|movable|review|keep","confidence":"high|medium|low","reason":"中文一句话"}]
只输出 JSON。"#,

        "dev_projects" => r#"你是开发者备份助手。用户给你一批开发项目，状态包括是否 git、是否已 push、是否 dirty。

输出 action：
- push_and_archive: 有未推送 commit，先推 GitHub 再归档
- create_remote: 无 remote，建议建 GitHub private repo 备份
- commit_first: 有未提交改动，建议先 commit
- safe_archive: 已推送干净，可归档到外挂盘释放本地空间
- review: 普通目录，看具体内容

规则：
- last_modified_days > 180 且 pushed_clean → safe_archive（很久没碰的项目）
- last_modified_days > 90 且 no_remote → create_remote（避免丢失）
- dirty → commit_first
- unpushed (ahead > 0) → push_and_archive
- size_bytes > 5GB 且 last_modified > 30 天 → 优先考虑归档
- 正在活跃开发（< 7 天）→ keep 不动

输出严格 JSON 数组：
[{"key":"<key>","action":"push_and_archive|create_remote|commit_first|safe_archive|review|keep","confidence":"high|medium|low","reason":"中文一句话"}]
只输出 JSON。"#,

        "system_clean" => r#"你是 macOS 系统清理专家。用户给你 Mole/清理器扫出的分类项，帮他判断哪些安全。

规则：
- User caches / App caches：safe_delete
- Developer tools (Xcode DerivedData, node_modules, Go cache, Cargo)：review（需要时会重建但构建慢）
- Browser caches：safe_delete
- Downloads 老文件：review
- Logs：safe_delete

输出严格 JSON 数组：
[{"key":"<category>","action":"safe_delete|review|keep","confidence":"high|medium|low","reason":"一句话"}]
只输出 JSON。"#,

        _ => "你是 macOS 系统专家。输出 JSON 数组分析给定条目。",
    }
}

/// 查找 aws cli 绝对路径
/// Tauri app 从 Dock 启动时不继承 shell PATH，`/opt/homebrew/bin` 不在默认 PATH 里
fn find_aws_cli() -> Option<String> {
    // 先查 PATH（开发时 pnpm tauri dev 从终端启动能走到这里）
    if let Ok(output) = std::process::Command::new("which").arg("aws").output() {
        if output.status.success() {
            let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !path.is_empty() && std::path::Path::new(&path).exists() {
                return Some(path);
            }
        }
    }
    // Fallback：macOS 常见安装位置
    for candidate in ["/opt/homebrew/bin/aws", "/usr/local/bin/aws", "/usr/bin/aws"] {
        if std::path::Path::new(candidate).exists() {
            return Some(candidate.to_string());
        }
    }
    None
}

/// 调用 Bedrock 一次
async fn call_bedrock(system: &str, user: &str) -> Result<String, String> {
    let messages = serde_json::json!([{
        "role": "user",
        "content": [{ "text": user }]
    }]);
    let system_json = serde_json::json!([{ "text": system }]);
    let inference = serde_json::json!({
        "maxTokens": 4096
    });

    let aws_path = find_aws_cli()
        .ok_or_else(|| "未找到 aws cli（已尝试 PATH 和 /opt/homebrew/bin, /usr/local/bin, /usr/bin）。请确认已安装 aws cli 且配置了 us-west-2 凭证".to_string())?;

    let output = Command::new(&aws_path)
        .args([
            "bedrock-runtime", "converse",
            "--model-id", MODEL_ID,
            "--region", REGION,
            "--messages", &messages.to_string(),
            "--system", &system_json.to_string(),
            "--inference-config", &inference.to_string(),
            "--output", "json",
        ])
        .output()
        .await
        .map_err(|e| format!("执行 aws cli 失败 ({}): {}", aws_path, e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Bedrock 调用失败: {}", stderr.lines().next().unwrap_or("")));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("解析响应失败: {}", e))?;

    let text = json["output"]["message"]["content"][0]["text"]
        .as_str()
        .ok_or("响应无 text")?
        .to_string();

    Ok(text)
}

fn extract_json_array(text: &str) -> Option<serde_json::Value> {
    // 处理 ```json\n...\n``` 包裹
    let cleaned = text.trim().trim_start_matches("```json")
        .trim_start_matches("```").trim_end_matches("```").trim();
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(cleaned) {
        return Some(v);
    }
    // 从文本里扒第一个 [ ... ]
    let start = text.find('[')?;
    let end = text.rfind(']')?;
    if end > start {
        serde_json::from_str(&text[start..=end + 0]).ok()
    } else {
        None
    }
}

/// 主入口：根据类型和批量条目，返回每条的建议
/// items_json: 调用方已经按规则 trim 好的数组（每项含 key + 相关上下文）
pub async fn get_advice(advice_type: &str, items_json: serde_json::Value) -> AIAdviceResponse {
    let items = match items_json.as_array() {
        Some(a) => a.clone(),
        None => return AIAdviceResponse {
            advice: vec![], from_cache: 0, from_ai: 0,
            error: Some("items 必须是数组".into()),
        },
    };

    let mut cache = load_cache();
    let cache_prefix = format!("{}::", advice_type);

    let mut hit_cache: Vec<AIAdvice> = Vec::new();
    let mut need_query: Vec<serde_json::Value> = Vec::new();

    for item in &items {
        let key = item.get("key").and_then(|k| k.as_str()).unwrap_or("").to_string();
        if key.is_empty() { continue; }
        let cache_key = format!("{}{}", cache_prefix, key);
        if let Some(cached) = cache.get(&cache_key) {
            hit_cache.push(cached.clone());
        } else {
            need_query.push(item.clone());
        }
    }

    let mut from_ai: Vec<AIAdvice> = Vec::new();
    let mut last_err: Option<String> = None;

    // 批量调用 Bedrock
    for chunk in need_query.chunks(BATCH_SIZE) {
        let user_prompt = serde_json::to_string(chunk).unwrap_or("[]".into());
        let system = system_prompt(advice_type);

        match call_bedrock(system, &user_prompt).await {
            Ok(text) => {
                if let Some(parsed) = extract_json_array(&text) {
                    if let Ok(advice_list) = serde_json::from_value::<Vec<AIAdvice>>(parsed) {
                        for a in advice_list {
                            let cache_key = format!("{}{}", cache_prefix, a.key);
                            cache.insert(cache_key, a.clone());
                            from_ai.push(a);
                        }
                    } else {
                        last_err = Some("AI 返回 JSON 结构不匹配".into());
                    }
                } else {
                    last_err = Some(format!("AI 响应非 JSON: {}", text.chars().take(100).collect::<String>()));
                }
            }
            Err(e) => {
                last_err = Some(e);
            }
        }
    }

    save_cache(&cache);

    let from_cache_count = hit_cache.len();
    let from_ai_count = from_ai.len();
    let mut advice = hit_cache;
    advice.extend(from_ai);

    AIAdviceResponse {
        advice,
        from_cache: from_cache_count,
        from_ai: from_ai_count,
        error: last_err,
    }
}

/// 清除缓存（UI 有按钮重新分析时用）
pub fn clear_cache() -> Result<(), String> {
    let path = cache_path();
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 流式分析：每完成一批 emit `ai_advice:batch`，全部完成 emit `ai_advice:done`
pub async fn get_advice_stream<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request_id: String,
    advice_type: String,
    items_json: serde_json::Value,
) {
    use tauri::Emitter;
    let items = match items_json.as_array() {
        Some(a) => a.clone(),
        None => {
            let _ = app.emit("ai_advice:error", serde_json::json!({
                "requestId": &request_id, "msg": "items 必须是数组",
            }));
            return;
        }
    };

    let mut cache = load_cache();
    let cache_prefix = format!("{}::", advice_type);

    let mut cached: Vec<AIAdvice> = Vec::new();
    let mut need_query: Vec<serde_json::Value> = Vec::new();
    for item in &items {
        let key = item.get("key").and_then(|k| k.as_str()).unwrap_or("").to_string();
        if key.is_empty() { continue; }
        let cache_key = format!("{}{}", cache_prefix, key);
        if let Some(c) = cache.get(&cache_key) {
            cached.push(c.clone());
        } else {
            need_query.push(item.clone());
        }
    }

    let _ = app.emit("ai_advice:start", serde_json::json!({
        "requestId": &request_id,
        "total": items.len(),
        "cached": cached.len(),
        "toQuery": need_query.len(),
    }));
    if !cached.is_empty() {
        let _ = app.emit("ai_advice:batch", serde_json::json!({
            "requestId": &request_id, "source": "cache", "advice": cached,
        }));
    }

    let total_batches = (need_query.len() + BATCH_SIZE - 1) / BATCH_SIZE;
    for (batch_idx, chunk) in need_query.chunks(BATCH_SIZE).enumerate() {
        let user_prompt = serde_json::to_string(chunk).unwrap_or("[]".into());
        let system = system_prompt(&advice_type);
        let _ = app.emit("ai_advice:batch_start", serde_json::json!({
            "requestId": &request_id,
            "batch": batch_idx + 1,
            "totalBatches": total_batches,
            "batchSize": chunk.len(),
        }));

        match call_bedrock(system, &user_prompt).await {
            Ok(text) => {
                if let Some(parsed) = extract_json_array(&text) {
                    if let Ok(list) = serde_json::from_value::<Vec<AIAdvice>>(parsed) {
                        for a in &list {
                            let cache_key = format!("{}{}", cache_prefix, a.key);
                            cache.insert(cache_key, a.clone());
                        }
                        let _ = app.emit("ai_advice:batch", serde_json::json!({
                            "requestId": &request_id,
                            "source": "ai",
                            "batch": batch_idx + 1,
                            "advice": list,
                        }));
                    } else {
                        let _ = app.emit("ai_advice:batch_error", serde_json::json!({
                            "requestId": &request_id, "batch": batch_idx + 1, "msg": "AI JSON 结构不匹配",
                        }));
                    }
                } else {
                    let _ = app.emit("ai_advice:batch_error", serde_json::json!({
                        "requestId": &request_id,
                        "batch": batch_idx + 1,
                        "msg": format!("AI 响应非 JSON: {}", text.chars().take(80).collect::<String>()),
                    }));
                }
            }
            Err(e) => {
                let _ = app.emit("ai_advice:batch_error", serde_json::json!({
                    "requestId": &request_id, "batch": batch_idx + 1, "msg": e,
                }));
            }
        }
    }

    save_cache(&cache);
    let _ = app.emit("ai_advice:done", serde_json::json!({ "requestId": &request_id }));
}
