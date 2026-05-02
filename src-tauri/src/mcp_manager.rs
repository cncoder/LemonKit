// MCP Manager — 扫描 Claude Code / Cursor / Claude Desktop / OpenClaw 的 MCP 配置

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MCPServer {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub source: String,       // "Claude Code" / "Cursor" / "Claude Desktop" / "OpenClaw"
    pub config_path: String,
    pub disabled: bool,
    pub env_keys: Vec<String>, // 只显示 key 名，不显示 value（避免泄露）
}

pub async fn scan_mcp_servers() -> Vec<MCPServer> {
    let mut out = Vec::new();
    let home = match dirs::home_dir() { Some(h) => h, None => return out };

    // Claude Code（~/.claude/settings.json, ~/.claude.json）
    for rel in ["Library/Application Support/Claude/claude_desktop_config.json",
                ".claude/settings.json", ".claude.json"] {
        let p = home.join(rel);
        let source = if rel.contains("Claude/claude_desktop_config.json") { "Claude Desktop" }
                    else { "Claude Code" };
        parse_mcp_config(&p, source, &mut out);
    }

    // Cursor
    parse_mcp_config(&home.join(".cursor/mcp.json"), "Cursor", &mut out);

    // OpenClaw
    for rel in [".openclaw/config.json", ".openclaw/settings.json"] {
        parse_mcp_config(&home.join(rel), "OpenClaw", &mut out);
    }

    out
}

fn parse_mcp_config(path: &PathBuf, source: &str, out: &mut Vec<MCPServer>) {
    let content = match std::fs::read_to_string(path) { Ok(c) => c, Err(_) => return };
    let json: serde_json::Value = match serde_json::from_str(&content) { Ok(j) => j, Err(_) => return };

    // 可能的字段：mcpServers / mcp_servers / servers
    let servers_obj = json.get("mcpServers")
        .or_else(|| json.get("mcp_servers"))
        .or_else(|| json.get("servers"));

    if let Some(obj) = servers_obj.and_then(|v| v.as_object()) {
        for (name, cfg) in obj {
            let command = cfg.get("command").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let args: Vec<String> = cfg.get("args")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let disabled = cfg.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false);
            let env_keys: Vec<String> = cfg.get("env")
                .and_then(|v| v.as_object())
                .map(|o| o.keys().cloned().collect())
                .unwrap_or_default();

            out.push(MCPServer {
                name: name.clone(),
                command, args,
                source: source.into(),
                config_path: path.display().to_string(),
                disabled,
                env_keys,
            });
        }
    }
}
