# LemonKit 重写路线图

> grilling 收口产物(2026-06-07)。把 11 个 ADR + 蓝图 + 采集清单串成可执行计划。
> 配套文档:[CONTEXT.md](../CONTEXT.md) · [PRODUCT-VISION.md](./PRODUCT-VISION.md) ·
> [COLLECTION-SPEC.md](./COLLECTION-SPEC.md) · [docs/adr/](./adr/)

## 一句话

把 Tauri 版 LemonKit(30 个被动扫描器,启动白屏)用 **纯 SwiftUI 原生**重写成
**本机运行健康与自动化治理台**:后台自采、阻塞雷达 + 四象限、解决方案分档、MCP 暴露给 HermesBot。

## 已固化的架构决策(11 个 ADR)

| ADR | 决策 |
|---|---|
| 0001 | 治理数据全部自采,不依赖 OpenClaw(它在退役) |
| 0002 | LaunchAgent 后台采集;轻信号(~0.02s)无视 idle 小时级,重扫描严格 idle 半天级、凌晨密集 |
| 0003 | 单二进制多模式:`lemonkit`(UI) / `--collect`(短命采集) / `--mcp`(MCP server) |
| 0004 | 两种监控:存活探测 vs 产出契约(podcast-hub 看 TTS+CDN 是否生成);服务带期望状态,retired 自动停监控 |
| 0005 | 纯 SwiftUI + Swift 全重写;官方 swift-sdk 撑 MCP;旧 Rust 代码作行为规格对照 |
| 0006 | 两套自主性(LemonKit 自身 + Hermes 用户触发);清理按净收益排序(缓存再生率);删除/kill 一键发起+用户确认 |
| 0007 | 三模式共享数据用 SQLite(WAL),淘汰 scan_state.json |
| 0008 | 历史分级保留:原始 3 天 / 降采样 90 天 / 告警永久 |
| 0009 | 告警规则 UI 可编辑 + runway 动态定级 |
| 0010 | 告警信号驱动自动开合,单一事实源,滞后防抖(根治告警不一致) |
| 0011 | 主动哨兵:仅 P0 跃迁推送,凌晨硬危机立即响、其余压到早上 |

## 定级哲学(贯穿全局)

- **渐变型**(磁盘/swap/缓存):越拖越糟,用 runway 定级(还能撑几天)。
- **窗口型**(TTS/晨报/产出):有交付窗口,错过即废,**产出失败直接 P0**。

## 解决方案四档

🔴 人工确认 · 🟡 半自动(白名单+确认,走 trashllm) · 🟢 可自动修(幂等可回滚) · 🔵 交给 Claude Code(带 cwd+诊断上下文)

## 分阶段实施

### Phase 0 — MVP(第一刀,验证手感)
- SwiftUI 壳 + SQLite(WAL)库 + `--collect` 短命进程
- 只采 3 个轻信号:磁盘 / swap / 内存(含 wired+compressor)
- 阻塞雷达显示这 3 条 + runway 动态定级
- **不碰**:MCP、四象限全域、产出契约、UI 规则编辑器、通知
- **验收**:`open LemonKit` 不白屏、显示实测真值(磁盘剩 19G 那种)、runway 会随时间变、内存占用 << Tauri 版
- 开 `legacy-tauri` 分支封存旧代码,main 起新工程

### Phase 1 — 四象限 + 解决方案
- 补齐四象限采集(COLLECTION-SPEC 全清单):自动化健康、Agent 工具链、项目状态(按活跃度排名)
- 产出契约监控(podcast-hub TTS+CDN)
- 解决方案四档动作 + 🔵交给 Claude(扩展现有 ask_claude 思路,带 cwd)
- 告警生命周期状态机(ADR-0010)、retired 降噪
- LaunchAgent 注册(ADR-0002 节奏)、P0 通知(ADR-0011)

### Phase 2 — 平台化
- `--mcp` server(官方 swift-sdk)+ 4 个 tool(get_blockers / get_domain / get_cleanup_candidates / run_remediation)
- `lemonkit-skill` 写入 `~/.agents/skills/lemonkit/`,加到 hermes agent
- 缓存再生率(需历史积累)、UI 规则编辑器、告警时间线视图

## 仍待 Abel 最终确认的小项(不阻塞动工)

- ADR-0011 凌晨分级阈值(分钟级硬危机立即响 / 其余压早上 8 点)—— 当前默认,可后调
- 各信号具体阈值数字 —— Phase 0 用保守默认,UI 编辑器上线后随时调
