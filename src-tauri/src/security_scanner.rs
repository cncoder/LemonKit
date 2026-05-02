// 敏感信息扫描 — 调用 gitleaks / trufflehog / git-secrets
// 给每个 repo 一个 sensitivity 等级
use serde::Serialize;
use std::path::Path;
use tokio::process::Command;

#[derive(Debug, Serialize, Clone)]
pub struct SensitivityFinding {
    pub rule: String,
    pub file: String,
    pub line: Option<u32>,
    pub secret_preview: String,  // 前 8 字符遮蔽
    pub verified: bool,
    pub source: String,          // gitleaks / trufflehog / git-secrets
    pub commit: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct SensitivityReport {
    pub level: String,            // clean / medium / high / critical / unscanned
    pub findings: Vec<SensitivityFinding>,
    pub scanner_used: Vec<String>,
    pub error: Option<String>,
}

fn mask(secret: &str) -> String {
    if secret.len() <= 8 { return "****".into(); }
    let head: String = secret.chars().take(4).collect();
    format!("{}...({}chars)", head, secret.len())
}

async fn which(cmd: &str) -> bool {
    // bundle 内存在 or 系统 PATH 存在都算 yes
    if bundled_bin(cmd) != cmd && std::path::Path::new(&bundled_bin(cmd)).exists() {
        return true;
    }
    Command::new("which").arg(cmd).output().await
        .map(|o| o.status.success()).unwrap_or(false)
}

/// 定位 bundle 内二进制：LemonKit.app/Contents/Resources/* 下找
fn bundled_bin(name: &str) -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(contents) = exe.parent().and_then(|p| p.parent()) {
            let res = contents.join("Resources");
            let candidates = [
                res.join(name),
                res.join("bin").join(name),
                res.join("_up_").join("bin").join(name),
                res.join("resources").join("bin").join(name),
            ];
            for c in &candidates {
                if c.exists() {
                    return c.to_string_lossy().into_owned();
                }
            }
        }
    }
    name.to_string()
}

/// 运行 gitleaks，返回 findings
async fn run_gitleaks(repo: &Path) -> (Vec<SensitivityFinding>, Option<String>) {
    let tmp = std::env::temp_dir().join(format!("lemonkit_gitleaks_{}.json",
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default().as_nanos()));
    let tmp_str = tmp.to_string_lossy().to_string();

    // 写临时 .gitleaksignore 覆盖常见噪音路径
    let ignore_file = std::env::temp_dir().join(format!("lemonkit_gl_ignore_{}.toml",
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
    let config_content = r#"
[extend]
useDefault = true

[[rules]]
id = "placeholder-skip-no-op"
regex = '''lemonkit-placeholder-never-match-xyz123'''

[allowlist]
paths = [
  '''node_modules/''',
  '''\.pnpm-store/''',
  '''vendor/''',
  '''\.venv/''',
  '''__pycache__/''',
  '''target/''',
  '''\.next/''',
  '''dist/''',
  '''build/''',
  '''resources/bin/''',
]
"#;
    let _ = std::fs::write(&ignore_file, config_content);
    let cfg_str = ignore_file.to_string_lossy().to_string();

    let out = Command::new(bundled_bin("gitleaks"))
        .args(["detect",
            "--source", &repo.to_string_lossy(),
            "--report-format", "json",
            "--report-path", &tmp_str,
            "--config", &cfg_str,
            "--no-banner",
            "--redact"])
        .output().await;
    let _ = std::fs::remove_file(&ignore_file);

    match out {
        Ok(_) => {
            let Ok(content) = std::fs::read_to_string(&tmp) else {
                let _ = std::fs::remove_file(&tmp);
                return (vec![], None);
            };
            let _ = std::fs::remove_file(&tmp);
            if content.trim().is_empty() { return (vec![], None); }
            let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) else {
                return (vec![], None);
            };
            let mut out: Vec<SensitivityFinding> = Vec::new();
            if let Some(arr) = json.as_array() {
                for item in arr {
                    out.push(SensitivityFinding {
                        rule: item["RuleID"].as_str().unwrap_or("").into(),
                        file: item["File"].as_str().unwrap_or("").into(),
                        line: item["StartLine"].as_u64().map(|n| n as u32),
                        secret_preview: mask(item["Secret"].as_str().unwrap_or("")),
                        verified: false,
                        source: "gitleaks".into(),
                        commit: item["Commit"].as_str().map(|s| s.to_string()).filter(|s| !s.is_empty()),
                    });
                }
            }
            (out, None)
        }
        Err(e) => (vec![], Some(format!("gitleaks 执行失败: {}", e))),
    }
}

/// trufflehog v3 filesystem 模式（快，不跑 git history 避免太慢）
async fn run_trufflehog(repo: &Path) -> (Vec<SensitivityFinding>, Option<String>) {
    // trufflehog filesystem <path> --json --no-verification（先不验证防止联网慢）
    // 写临时 exclude-paths 文件
    let ex_path = std::env::temp_dir().join(format!("lemonkit_th_ex_{}.txt",
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
    let _ = std::fs::write(&ex_path, "node_modules\n.pnpm-store\nvendor\n.venv\n__pycache__\ntarget\n.next\ndist\nbuild\nresources/bin\n");
    let ex_str = ex_path.to_string_lossy().to_string();

    let out = Command::new(bundled_bin("trufflehog"))
        .args(["filesystem", &repo.to_string_lossy(),
            "--json", "--no-verification", "--no-update",
            "--exclude-paths", &ex_str])
        .output().await;
    let _ = std::fs::remove_file(&ex_path);
    match out {
        Ok(o) => {
            let stdout = String::from_utf8_lossy(&o.stdout);
            let mut findings: Vec<SensitivityFinding> = Vec::new();
            for line in stdout.lines() {
                let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
                let file = v["SourceMetadata"]["Data"]["Filesystem"]["file"].as_str().unwrap_or("").to_string();
                let line_no = v["SourceMetadata"]["Data"]["Filesystem"]["line"].as_u64().map(|n| n as u32);
                let raw = v["Raw"].as_str().unwrap_or("");
                let rule = v["DetectorName"].as_str().unwrap_or("").to_string();
                let verified = v["Verified"].as_bool().unwrap_or(false);
                findings.push(SensitivityFinding {
                    rule, file, line: line_no,
                    secret_preview: mask(raw),
                    verified,
                    source: "trufflehog".into(),
                    commit: None,
                });
            }
            (findings, None)
        }
        Err(e) => (vec![], Some(format!("trufflehog 执行失败: {}", e))),
    }
}

/// git-secrets: 仅扫 AWS key 等已注册 pattern
async fn run_git_secrets(repo: &Path) -> (Vec<SensitivityFinding>, Option<String>) {
    // 需要先 git secrets --register-aws，不在这扫，只用 scan
    let out = Command::new("git")
        .args(["-C", &repo.to_string_lossy(), "secrets", "--scan"])
        .output().await;
    match out {
        Ok(o) => {
            // git-secrets 有 findings 时 exit code != 0，信息在 stderr
            let text = String::from_utf8_lossy(&o.stderr);
            let mut findings: Vec<SensitivityFinding> = Vec::new();
            for line in text.lines() {
                if line.contains(':') && !line.starts_with('[') {
                    // format: file:line:content
                    let parts: Vec<&str> = line.splitn(3, ':').collect();
                    if parts.len() >= 3 {
                        findings.push(SensitivityFinding {
                            rule: "git-secrets".into(),
                            file: parts[0].into(),
                            line: parts[1].parse().ok(),
                            secret_preview: mask(parts[2].trim()),
                            verified: false,
                            source: "git-secrets".into(),
                            commit: None,
                        });
                    }
                }
            }
            (findings, None)
        }
        Err(_) => (vec![], None),
    }
}

/// 纯 Rust 原生扫描（不依赖外部二进制），内置 git-secrets 风格规则
/// 作为 gitleaks/trufflehog 未安装时的 fallback
async fn run_native_scan(repo: &Path) -> Vec<SensitivityFinding> {
    use regex::Regex;
    // 核心规则（覆盖 awslabs/git-secrets 的 aws-patterns 和最常见的私钥）
    let rules: Vec<(&str, Regex)> = vec![
        ("aws-access-key-id", Regex::new(r"(?i)(AKIA|ASIA)[0-9A-Z]{16}").unwrap()),
        ("aws-secret-access-key", Regex::new(r#"(?i)aws[_-]?secret[_-]?access[_-]?key[^A-Za-z0-9]{0,5}[A-Za-z0-9/+=]{40}"#).unwrap()),
        ("github-pat", Regex::new(r"gh[pousr]_[A-Za-z0-9]{36,251}").unwrap()),
        ("openai-key", Regex::new(r"sk-(?:proj-)?[A-Za-z0-9_-]{20,}").unwrap()),
        ("anthropic-key", Regex::new(r"sk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{80,}").unwrap()),
        ("slack-token", Regex::new(r"xox[baprs]-[A-Za-z0-9-]+").unwrap()),
        ("google-api-key", Regex::new(r"AIza[0-9A-Za-z_-]{35}").unwrap()),
        ("stripe-key", Regex::new(r"(?:sk|rk)_(?:test|live)_[A-Za-z0-9]{24,}").unwrap()),
        ("private-key-pem", Regex::new(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----").unwrap()),
        ("jwt", Regex::new(r"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}").unwrap()),
        ("generic-secret-assignment", Regex::new(r#"(?i)(password|passwd|secret|api[_-]?key|token)[^A-Za-z0-9]{0,4}["']([A-Za-z0-9_/+=-]{16,})["']"#).unwrap()),
    ];

    // 扫描 target paths：常见配置文件优先
    let mut findings = Vec::new();
    let skip_dirs: [&str; 15] = [
        "node_modules", ".git", "target", "build", "dist", ".next", ".venv", "venv",
        "__pycache__", ".cache", "vendor", ".turbo", ".pnpm-store",
        "resources", "test", // resources/bin 二进制 + test 里的示例
    ];

    let walker = walk_files(repo, &skip_dirs, 5_000);
    for path in walker {
        // 只扫文本类文件 < 1 MB
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        if meta.len() > 1_048_576 { continue; }
        let Ok(content) = std::fs::read_to_string(&path) else { continue };

        for (rule, re) in &rules {
            for mat in re.find_iter(&content).take(3) {
                let line_no = content[..mat.start()].matches('\n').count() as u32 + 1;
                findings.push(SensitivityFinding {
                    rule: (*rule).to_string(),
                    file: path.to_string_lossy().into(),
                    line: Some(line_no),
                    secret_preview: mask(mat.as_str()),
                    verified: false,
                    source: "native".into(),
                    commit: None,
                });
            }
        }
        if findings.len() > 50 { break; }
    }
    findings
}

fn walk_files(root: &Path, skip_dirs: &[&str], max: usize) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if out.len() > max { break; }
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.filter_map(|e| e.ok()) {
            let p = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with(".git") { continue; }
            if p.is_dir() {
                if skip_dirs.iter().any(|s| *s == name) { continue; }
                stack.push(p);
            } else {
                // 只扫文本常见后缀和无后缀文件
                let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
                let interesting = ext.is_empty() ||
                    matches!(ext, "env"|"yml"|"yaml"|"json"|"toml"|"conf"|"config"|"ini"|"sh"|"zsh"|"bash"|
                        "py"|"js"|"ts"|"tsx"|"jsx"|"go"|"rs"|"rb"|"java"|"kt"|"swift"|"php"|
                        "md"|"txt"|"xml"|"properties"|"gradle"|"lock");
                if !interesting { continue; }
                // 排除一些已知的大/无关文件
                if name == "pnpm-lock.yaml" || name == "package-lock.json" || name == "Cargo.lock" { continue; }
                out.push(p);
            }
        }
    }
    out
}

fn classify(findings: &[SensitivityFinding]) -> &'static str {
    if findings.iter().any(|f| f.verified) { return "critical"; }
    if findings.iter().any(|f| f.commit.is_some()) { return "high"; }
    if !findings.is_empty() { return "medium"; }
    "clean"
}

pub async fn scan_repo(repo_path: &str) -> SensitivityReport {
    let repo = Path::new(repo_path);
    if !repo.exists() {
        return SensitivityReport {
            level: "unscanned".into(),
            findings: vec![],
            scanner_used: vec![],
            error: Some("路径不存在".into()),
        };
    }

    let has_gitleaks = which("gitleaks").await;
    let has_trufflehog = which("trufflehog").await;
    let has_git_secrets = which("git-secrets").await || which("git").await;

    let mut all_findings = Vec::new();
    let mut scanners = Vec::new();
    let mut errors = Vec::new();

    if has_gitleaks {
        let (f, err) = run_gitleaks(repo).await;
        all_findings.extend(f);
        scanners.push("gitleaks".to_string());
        if let Some(e) = err { errors.push(e); }
    }
    if has_trufflehog {
        let (f, err) = run_trufflehog(repo).await;
        all_findings.extend(f);
        scanners.push("trufflehog".to_string());
        if let Some(e) = err { errors.push(e); }
    }
    if has_git_secrets && repo.join(".git").exists() {
        let (f, _err) = run_git_secrets(repo).await;
        all_findings.extend(f);
        scanners.push("git-secrets".to_string());
    }

    // 始终跑一次 Rust 原生规则扫（零依赖保底，尤其应用启动首次或二进制缺失时）
    let native = run_native_scan(repo).await;
    if !native.is_empty() {
        all_findings.extend(native);
        if !scanners.iter().any(|s| s == "native") {
            scanners.push("native".to_string());
        }
    } else if scanners.is_empty() {
        // 没匹配到任何规则且没有外部工具，也记录 native 已扫
        scanners.push("native".to_string());
    }

    // 去重（按 rule + file + line 近似去重）
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    all_findings.retain(|f| {
        let key = format!("{}::{}::{:?}", f.rule, f.file, f.line);
        seen.insert(key)
    });

    // 裁剪到 top 20
    if all_findings.len() > 20 {
        all_findings.truncate(20);
    }

    let level = classify(&all_findings).to_string();
    SensitivityReport {
        level,
        findings: all_findings,
        scanner_used: scanners,
        error: if errors.is_empty() { None } else { Some(errors.join("; ")) },
    }
}

pub async fn check_tools_installed() -> serde_json::Value {
    serde_json::json!({
        "gitleaks": which("gitleaks").await,
        "trufflehog": which("trufflehog").await,
        "git_secrets": which("git-secrets").await,
        "gh": which("gh").await,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn smoke_bundled_bin_fallback() {
        // 在测试环境下应该回退到命令名本身
        let p = bundled_bin("gitleaks");
        println!("bundled_bin(gitleaks) = {}", p);
    }

    #[tokio::test]
    async fn smoke_native_scan_finds_fake_secret() {
        // 建一个临时目录塞进去一个假 AWS key，看 native 扫描能否抓到
        let tmp = std::env::temp_dir().join(format!("lemonkit_sec_test_{}",
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(&tmp).unwrap();
        let f = tmp.join("config.env");
        std::fs::write(&f, "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\nOPENAI_KEY=sk-proj-abcdefghijklmnopqrstuv\n").unwrap();
        let findings = run_native_scan(&tmp).await;
        println!("\n=== native scan 发现 {} 处 ===", findings.len());
        for f in &findings {
            println!("  [{}] {}:{:?} — {}", f.rule, f.file, f.line, f.secret_preview);
        }
        assert!(!findings.is_empty(), "应该抓到 AWS key");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn smoke_scan_self_repo() {
        // 扫 LemonKit 仓库本身，应该是 clean 或 medium
        let home = dirs::home_dir().unwrap();
        let repo = home.join("code/ccdev/LemonKit");
        if !repo.exists() { return; }
        let report = scan_repo(&repo.to_string_lossy()).await;
        println!("\n=== LemonKit 敏感度: {} ===", report.level);
        println!("扫描器: {:?}", report.scanner_used);
        println!("发现: {}", report.findings.len());
        for f in report.findings.iter().take(5) {
            println!("  [{}] {}", f.rule, f.file);
        }
    }
}
