// 把 LemonKit 当前页面数据作为 prompt 交给 Claude CLI / OpenClaw TUI
// 流程：
//   1. 写 prompt 到临时文件
//   2. 用 pbcopy 复制到剪贴板
//   3. AppleScript 让 iTerm 开新窗口，启动 `claude` 或 `openclaw tui`
//   4. 用户在终端里 Cmd+V 粘贴即可；同时 prompt 也留在临时文件方便追溯

use std::io::Write;
use tokio::process::Command;

pub async fn ask(prompt: String, launcher: String) -> Result<String, String> {
    // 白名单校验 launcher — 防止前端传入恶意字符串被插入到 AppleScript
    let launcher = match launcher.as_str() {
        "claude" | "openclaw" => launcher,
        _ => return Err(format!("不支持的 launcher: {}", launcher)),
    };
    // 1. 写临时文件（方便找回）
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let tmp_dir = std::env::temp_dir().join("lemonkit-prompts");
    std::fs::create_dir_all(&tmp_dir).map_err(|e| format!("创建临时目录失败: {}", e))?;
    let tmp_file = tmp_dir.join(format!("prompt-{}.md", ts));
    {
        let mut f =
            std::fs::File::create(&tmp_file).map_err(|e| format!("写临时文件失败: {}", e))?;
        f.write_all(prompt.as_bytes())
            .map_err(|e| format!("写 prompt 失败: {}", e))?;
    }

    // 2. 复制到剪贴板（pbcopy）
    let mut pbcopy = Command::new("/usr/bin/pbcopy")
        .stdin(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("pbcopy 启动失败: {}", e))?;
    if let Some(stdin) = pbcopy.stdin.as_mut() {
        use tokio::io::AsyncWriteExt;
        stdin
            .write_all(prompt.as_bytes())
            .await
            .map_err(|e| format!("写剪贴板失败: {}", e))?;
    }
    pbcopy
        .wait()
        .await
        .map_err(|e| format!("pbcopy 等待失败: {}", e))?;

    // 3. 开终端并启动 launcher — 优先顺序：Ghostty > iTerm > Terminal
    let cmd = match launcher.as_str() {
        "openclaw" => {
            // 按优先级探测 openclaw：PATH > pnpm 全局 > npm 全局
            let home = std::env::var("HOME").unwrap_or_default();
            let candidates = [
                format!("{}/Library/pnpm/openclaw", home),
                format!("{}/.local/share/pnpm/openclaw", home),
                "/opt/homebrew/bin/openclaw".to_string(),
                "/usr/local/bin/openclaw".to_string(),
            ];
            let bin = candidates
                .iter()
                .find(|p| std::path::Path::new(p).exists())
                .cloned()
                .unwrap_or_else(|| "openclaw".to_string());
            format!("{} tui", bin)
        }
        _ => "claude".to_string(),
    };

    // 选择可用终端
    let (term_app, script) = if std::path::Path::new("/Applications/Ghostty.app").exists() {
        // Ghostty 没有 AppleScript 接口，用 open -a + 环境方式不稳；
        // 改为：pbcopy 已完成，用 osascript 通过 System Events 打开 Ghostty 再模拟粘贴回车
        // 最简单可靠：open -a Ghostty，用户自己 Cmd+V 粘贴
        (
            "Ghostty",
            r#"tell application "Ghostty" to activate"#.to_string(),
        )
    } else if std::path::Path::new("/Applications/iTerm.app").exists() {
        (
            "iTerm",
            format!(
                r#"tell application "iTerm"
  activate
  try
    create window with default profile
  on error
    create window with default profile
  end try
  delay 0.3
  tell current session of current window
    write text "{}"
  end tell
end tell"#,
                cmd.replace('"', "\\\"")
            ),
        )
    } else {
        (
            "Terminal",
            format!(
                r#"tell application "Terminal"
  activate
  do script "{}"
end tell"#,
                cmd.replace('"', "\\\"")
            ),
        )
    };

    let out = Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(&script)
        .output()
        .await
        .map_err(|e| format!("osascript 启动失败: {}", e))?;

    if !out.status.success() {
        return Err(format!(
            "{} 启动失败: {}",
            term_app,
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    // Ghostty 不能直接写命令，但 pbcopy 里的 prompt 已含完整上下文；
    // 用户在 Ghostty 里手动启动 `claude` 再 Cmd+V 即可（比强行自动化更稳定）
    let hint = if term_app == "Ghostty" {
        format!(" Ghostty 已启动，请运行 `{}` 然后 Cmd+V 粘贴 prompt", cmd)
    } else {
        String::new()
    };

    Ok(format!(
        "prompt 已复制到剪贴板 + 临时文件: {}{}",
        tmp_file.display(),
        hint
    ))
}
