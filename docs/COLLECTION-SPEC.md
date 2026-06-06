# 采集范围清单 (Collection Spec)

> 采集器要覆盖的信号清单,按四象限 + 轻/重分层组织。来源:Abel 2026-06-07 给定范围。
> 「包括但不限于」——清单是起点不是封顶。轻=无视 idle 小时级采;重=idle 门控半天级采(见 ADR-0002)。
> Docker 等可能卡住的命令必须设合理超时,超时即报告,不长等(见下「超时纪律」)。

## 象限一:资源容量 (Resource Capacity)

**轻信号**(~0.02s):
- `memory_pressure`、`vm_stat`、`sysctl vm.swapusage`(swap used/free)
- 压缩内存(compressor)、wired memory — macOS 专属,见 commit 8f9cd86 已有逻辑
- `df -h /` 与 Data 卷可用空间、容量百分比
- `top`/`ps` 中 RSS 最高的若干进程

**重扫描**(目录遍历,idle 门控):
- 缓存大头:`~/Library/Caches`、`~/.cache`(含 huggingface)、`~/.npm`、`~/.pnpm-store`、
  `~/.cargo`、`~/.rustup`、`~/.mlx`、`~/.ollama`
- Agent 大头:`~/.openclaw`、`~/.codex`、`~/.claude`
- 下载/桌面堆积:`~/Downloads`、`~/Desktop`
- 项目构建产物:`/Users/abel/code/ccdev` 下大项目的 node_modules / target / build / dist
- Docker/Colima 占用:`~/.colima` 体积

## 象限二:自动化健康 (Automation Health) — launchd / crontab

**轻信号**:
- 用户 LaunchAgents 列表、`launchctl list`(看非零退出码、反复失败)
- 当前 `crontab -l`

**判定逻辑**(治理价值所在):
- 标出:非零退出、反复失败、缺失 plist(如 podcast-portal 找不到服务)、
  疑似废弃的 `.bak`/`.disabled`、重复或过期任务
- **降噪铁律**:`.disabled`/`deleted` 的服务自动停止监控,不再产假告警(如 rsshub/tts/xiaozhi)
- 重点对象:Abel/OpenClaw/Hermes/Codex/Claude/worldmonitor/xiaozhi/HomeAssistant/
  TTS/podcast/rsshub/colima/guardian/agent/Lark/CDP/Chrome/Browser

## 象限三:Agent 工具链 (Agent Toolchain)

**轻信号**:
- `docker ps` 健康状态 + 重启次数;重点容器:RSSHub、browserless/real-browser、
  HomeAssistant、health-data-hub、n8n、openclaw-searxng
- **关键服务存活探测**(端口/进程,严格监控):
  - `podcast-hub`(`~/code/ccdev/podcast-hub`,Python agent pipeline,当前无 pm2/launchd 托管)
    — 但它的核心监控不是存活,是**产出正确性**,见下「产出契约监控」
  - **已退役 / 即将下线(标 `retired`,自动停止监控,不产假告警)**:
    - `podcast-portal` — 即将下线,被 podcast-hub 替代
    - `local-mactts` — 即将下线,被 podcast-hub 替代
    - rsshub(本地)/ tts-proxy / xiaozhi 三 plist — 已 disabled
  - 退役名单是「降噪铁律」的载体:今天 podcast-portal 健康检查死循环报 49 次,
    根因就是在监控一个该退役的服务。retired 标记一上,这类噪声立即归零。

### 产出契约监控 (Artifact Correctness) — podcast-hub 专属

podcast-hub 不看进程活没活,看**每日产出契约是否完整**。实测 2026-06-07 发现真实异常:
`data/voiceover/2026-06-05/<hash>/audio/` 目录建好了、`lines.json`+`render_input.json` 都在,
但 **audio/ 里 0 个音频文件**——脚手架齐全,TTS 没产出。这正是要抓的失败。

产出目录契约(按日期 + edition):
- `data/digests/<date>/<profile>/digest.json`(+ `script_<date>.txt`)— 文稿
- `data/voiceover/<date>/<hash>/`:`lines.json` + `render_input.json` + `audio/*`(音频,**当前为空 = 告警**)
- `data/covers/<hash>/` — 封面
- CDN 链接:`digest.json` 的 `data` 字段内(待补精确路径)

一个 edition「健康」的定义:文稿 ✓ + 音频文件非空 ✓ + CDN 链接可达 ✓,缺一即告警。
对应你的要求:「CDN 链接和 TTS 都生成了才算正常」。
- helper 泄漏雷达:按类型聚合进程数/年龄/RSS — chrome-devtools-mcp、node_repl、
  Computer Use helper;标出长跑(>20h)+ 高 MEM 的
- 24h 工具可用性:OpenClaw / Hermes / Claude Code / Codex / CDP / Playwright / MCP server /
  Lark CLI / node_repl / 代理网络 是否出现 error/fail/timeout/stall/retry/crash/OOM/
  rate limit/permission denied/connection refused/queue backlog/zombie session

**重扫描**:
- `docker system df`(可回收镜像量)— 设超时

## 象限四:关键项目状态 (Project Status)

**重扫描**(git 操作,idle 门控;实测 52 个仓库 ×25ms ≈ 1.3s):
- **按活跃度排名,不固定清单**(Abel 定):排序键 = 近30天提交数 + 最近提交时间 + dirty 数。
  - 第一梯队(近30天高频):local-mactts/abelagent/agentmemory/cli/oneclaw/podcast-portal/
    LemonKit/HomeAssistant — 默认进雷达
  - 第二梯队(本月有动静):podcast-hub/worldmonitor/ironman-config 等 — 显示
  - 长尾(>2月没动,多为 clean):默认折叠,不进雷达;受关注阈值可在 UI 调
- **只总结风险,绝不替用户提交或清理**(档位「人工确认」)
- 风险关联(简单规则):若某项目正是当前 P0/P1 告警来源(如 podcast-hub TTS 失败 + 该项目 dirty),
  其 dirty 提升一档高亮。靠「同名匹配 + 告警来源标记」,不做复杂推断。
  实测真实风险点:podcast-hub 提交少但 dirty 60、process-guardian dirty 6 —— 活跃在改没沉淀。

## 横切:告警聚合一致性 (Alert Consistency)

- 自采的当前告警 vs 历史 incidents:消除「说无告警但仍有 ongoing」这类不一致
- (注:不读 OpenClaw 的 active.md,自己维护一致的告警状态机 — ADR-0001)

## 超时纪律

- 任何外部命令(尤其 docker、git、launchctl)必须包 `tokio::time::timeout`
- 超时不等待、不卡 UI,该信号标记为「采集超时」并照常出其余信号
- 重扫描整体也有总预算,超预算就用上一轮缓存值 + 标记 stale
