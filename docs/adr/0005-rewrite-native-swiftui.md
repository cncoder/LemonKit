# 重写为纯原生 SwiftUI app(放弃 Tauri/React/Rust)

---
Status: accepted
---

LemonKit 从 Tauri 2(Rust + React/WebView)整体重写为纯原生 macOS app:SwiftUI 做 GUI,
Swift 做采集引擎和 MCP server。放弃现有 9400 行 React 前端和 33 个 Rust 模块。

## 背景

核心诉求是「省内存」(本机 swap 已 3.94G/5G)和「酷炫原生体验 + Demo 导向」。Tauri 拖着一个
WebKit 进程,是内存大户;React 全量挂载导致白屏卡死。提供过「SwiftUI 外壳 + 保留 Rust 核心」
的混合方案(更省工、复用全部采集逻辑),Abel 在知情下仍选纯原生全重写。

## 决定

纯 SwiftUI + Swift 全重写。一并根治:WebKit 内存占用消失、SwiftUI 天生懒加载消灭白屏、单一语言栈。

## 降险策略(关键,否则变踩坑大会)

- **现有 Rust/TS 代码作为行为规格,不是从零想**。按治理域逐个重写,每个 Swift 实现拿对应
  Rust 模块的输出对照验证后才算完成。
- **已踩平的 macOS 坑必须照搬**,典型:
  - 内存统计要含 wired + compressor(commit 8f9cd86),不能只看 free
  - shell 子进程 PATH 不含 homebrew,需显式 `/opt/homebrew/bin` `/usr/local/bin`
  - 外部命令(docker/git/launchctl)必须超时,否则卡 UI
  - 删除走 `~/Documents/trashllm/`,永不直接 rm
- Swift 用 `Process` API 调 df/sysctl/vm_stat/docker/launchctl,与 Rust 调 shell 等价,迁移直接。

## 对前序 ADR 的影响

- ADR-0001(纯自采)、0002(轻重分层 + idle 门控)、0004(存活 vs 产出两种监控):语言无关,**全部存活**。
- ADR-0003(同一二进制 + --collect 子命令):**形态存活,语言改 Swift**。「一个二进制多模式
  (collect / mcp / ui)」继续成立,只是从 Rust 二进制变成 Swift 二进制。idle 判定逻辑
  (原 `idle_detector.rs`)用 Swift 重写。

## 技术可行性已验证

- **MCP server**:官方 `modelcontextprotocol/swift-sdk` 存在且活跃(Anthropic 出品,1403⭐,
  2026-05 仍在更新),Swift 当 MCP server 是一等公民支持,非冒险。`--mcp` 模式技术可行。
- **采集**:Swift `Process` API 调 df/sysctl/vm_stat/docker/launchctl,与现有 Rust 调 shell 等价。
- **idle 判定**:`ioreg` 读 HIDIdleTime + CPU,Swift 同样能调(原 `idle_detector.rs` 逻辑可直译)。

## 取舍后果

- 代价:最大的工作量和风险。33 个模块的逻辑要重写。SwiftUI 的告警卡片/四象限布局要从头搭。
- 收益:内存大幅下降、原生流畅、Demo 观感最佳、单一 Swift 栈、彻底告别白屏。
- 现有 Rust/React 代码不删除,保留在 git 历史 + 一个 `legacy/` 分支作为重写期间的对照规格。
