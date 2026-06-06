# LemonKit 产品蓝图 — 从「清理抽屉」到「本机治理台」

> 本文是产品方向的单一事实源(single source of truth)。也是给 AI 编码助手对齐领域语言用的
> 前置文件(matt pocock `improve-codebase-architecture` skill 读的 domain glossary)。
> 写于 2026-06-07,基于当晚实测数据。

## 一句话定位

LemonKit 要从「30 个互不相干的扫描器」变成一个**会思考的本机运行健康与自动化治理台**:
开机第一眼就回答一句话——「过去 24 小时,真正卡住你生产力的是这几件事,按严重程度排好,
每件附一个解决方案,能一键修的给按钮。」

## 为什么要变

### 现状之痛

现在的 LemonKit 是一个**塞满工具的抽屉**:大文件扫描、重复文件、相似照片、Docker 查看器、
健康检查……30 个页面各扫各的,每个都要你**自己点进去、自己看、自己判断**。它们是一堆「被动查看器」,
没有一个东西帮你把碎片聚合成「现在该干什么」。

结果就是:今天磁盘、swap、podcast-portal 死循环、晨报 stale 这一摊,全得 Abel 手动处理。
工具明明在采数据,却没把数据变成决策。

### 报告会过期,治理台不会

2026-06-07 当晚,某份治理报告说「Data 卷仅 3.2GiB 可用、99% used」。实测 `df`:

```
/System/Volumes/Data   183Gi used / 228Gi   91% used   19Gi 可用
```

不是 3.2GiB,是 **19GiB**;不是 99%,是 **91%**。swap 也从报告的 4.31G 降到 3.94G。
说明那份报告是几小时前的快照,**已经过期**。这恰恰是治理台存在的理由:显示实时真值 + 趋势,
而不是一张随时会过期的快照。

### 白屏卡死:和「加页面太烦」是同一个病

`src/App.tsx` 把 25 个页面**同时挂载**,只用 CSS `hidden` 藏起来(不是按需渲染)。
App 一启动,十几个页面的 `useEffect` 一起触发后端扫描(Dashboard 取系统信息、DockerManager 扫 docker、
HealthCheck 跑健康检查、SystemMonitor 每 2 秒轮询且切走也不停……),**几十个 IO/进程级扫描同时向 Rust 开火**,
后端被打满,前端全在等 → 白屏卡死。

根子是:**页面没有被当成可独立按需加载的模块,也没有统一的聚合中枢。** 建治理中枢顺手就治白屏:
启动只跑中枢的轻量聚合,重扫描按需触发。

## 目标形态:治理台(雷达 + 四象限)

```
┌─────────────────────────────────────────────────────┐
│  🚨 24h 阻塞雷达 (Blocker Radar)                       │
│  ┌─ P0 磁盘 Data 仅剩 19GiB (91%)   [查看清理候选] ──┐ │  ← 横切聚合
│  ┌─ P1 swap 3.94G/5G 压力偏高       [审查长驻进程] ─┐ │     按 P0/P1/P2 排序
│  ┌─ P1 podcast-portal 健康检查死循环 [修复 plist] ──┐ │     每条带实时真值+影响+动作
├─────────────────────────────────────────────────────┤
│  四象限明细 (Quadrants)                                │
│  ┌──────────────┬──────────────┐                      │
│  │ 资源容量      │ 自动化健康    │                      │  ← 纵深分域
│  │ runway       │ launchd/cron │                      │     每域一张卡
│  ├──────────────┼──────────────┤                      │     雷达告警来自这里
│  │ Agent 工具链  │ 关键项目状态  │                      │
│  │ MCP helper   │ git dirty    │                      │
│  └──────────────┴──────────────┘                      │
└─────────────────────────────────────────────────────┘
```

**雷达**回答「现在最该干什么」,**四象限**回答「每个域具体怎样」。雷达每条告警都源自某个象限,可点击下钻。

## 领域语言(Glossary)

团队和 AI 助手统一用这套词,不要漂移成 "component / service / widget":

- **治理台 (Governance Console)** — 首页整体。
- **阻塞雷达 (Blocker Radar)** — 首页顶部,横切所有域、按严重度排序的告警流。
- **治理域 (Governance Domain)** — 四象限之一,见下表共 6 个。
- **信号 (Signal)** — 采集到的一条原始指标(如「Data 剩余 19GiB」)。无好坏,只是事实。
- **告警 (Alert)** — 信号越过阈值后产生的、需要关注的事项,带优先级 P0/P1/P2。
- **采集器 (Collector)** — 后端 Rust 模块,产出信号。对应现有的扫描器,复用不重写。
- **解决方案档位 (Remediation Tier)** — 每条告警附带的动作分三档,见下文。
- **容量 runway** — 按当前消耗速度,资源还能撑多久(把「剩 19G」翻译成「还能撑几天」)。
- **降噪 (Suppression)** — disabled/deleted 的服务自动从健康检查里剔除,不再制造假告警。

## 六个治理域 × 数据源映射 × 缺口

好消息:数据采集几乎都有,缺的是**顶层聚合 + 优先级 + 解决方案**。

| 治理域 | 现有数据源(复用) | 缺口 |
|---|---|---|
| **资源容量 runway** | SystemMonitor / DevCaches / LargeFiles / DeepClean | 聚合「Data 剩余 / swap / Docker 可回收 / 最大缓存目录」成一张卡 + runway 趋势 |
| **Docker / Colima** | DockerManager(已能读 `docker system df`) | 标出 `.colima` 27.7G、镜像可回收 10.3G 为「快速释放候选」 |
| **自动化系统发现** | HealthCheck / CronManager | podcast-portal 死循环定位;launchd 废弃项「disabled 即停监控」降噪 |
| **Agent 工具链** | MCPManager | helper 泄漏雷达:按 MCP 类型聚合进程数 / 年龄 / RSS;闲置清理策略 |
| **关键项目状态** | GitRepos | dirty 数 + 最近提交 + 是否关联当前 P0/P1 |
| **告警聚合一致性** | (新增) | active.md 说「无告警」但 incidents 仍 ongoing → 实时刷新消除不一致 |

底层全有,只差一个会思考的中枢把它们串起来。

## 解决方案三档(Remediation Tier)

每条告警都必须标档位,跟动作按钮的危险度一一对应:

| 档位 | 含义 | UI | 例子 |
|---|---|---|---|
| 🔴 **人工确认** | 只给候选和建议,绝不替用户动手 | 「查看候选」按钮,跳到对应页 | 磁盘清理候选、git dirty 整理 |
| 🟡 **半自动** | 带白名单,用户勾选后执行,删除走 trashllm | 勾选 + 「执行」按钮 + 二次确认 | Docker 镜像清理、缓存目录清理 |
| 🟢 **可自动修** | 配置类修复,幂等、可回滚,低风险 | 「一键修复」按钮 | 改 watchdog 检查指向云端 rsshub、修 active 聚合规则、晨报重跑 |
| 🔵 **交给 Claude Code** | 代码类异常(git dirty、TTS 没产出、构建失败),LemonKit 拼好诊断上下文 + cwd,一键唤起 `claude` 去修 | 「让 Claude 修」按钮 | podcast-hub TTS 缺失、项目 dirty 整理、构建报错 |

「交给 Claude Code」复用现有 `ask_claude.rs`,需扩展:① 带项目 cwd(在异常项目目录里启 claude);
② prompt = 治理诊断上下文(哪个信号告警 + 实测数据 + 涉及文件),而非通用页面数据。

## 对外接口:MCP Server

LemonKit 除了 GUI,还作为 **MCP server** 把治理数据暴露给其他 agent(Lena、HermesBot)。
同一二进制加 `lemonkit --mcp` 模式(stdio MCP server),复用 `--collect` 已确立的「一二进制多模式」先例。
让 agent 能问「现在本机最严重的阻塞是什么」「磁盘 runway 还剩几天」,而不必各自重复采集。

### MCP 暴露的 tool(粗粒度只读 + 收口执行)

只读(agent 拿来判断现状):
- `get_blockers` — 当前 24h 阻塞雷达:P0/P1/P2 排序的告警,每条含域、实测真值、影响、建议动作 + 档位。
  **核心**:一个调用给 agent「现在最该干什么」的完整结论。
- `get_domain(domain)` — 某治理域明细(资源容量 / 自动化健康 / Agent工具链 / 项目状态)。
- `get_cleanup_candidates` — 清理候选,**带再生率标签**,按净收益排序(见 ADR-0006)。

执行(受档位约束,安全闸门在 LemonKit 侧):
- `run_remediation(alert_id)` — 执行某告警的修复。LemonKit 内部校验档位:**只有 🟢自动修真执行,
  🟡/🔴/删除/kill 一律拒绝**并返回「需人工 / 需 Hermes 审批」。不靠 agent 自觉,schema + 校验双重把守。

**配套交付 `lemonkit-skill`**:一份 skill 文档,写清上述 tool 的参数、返回结构、调用场景。
供 HermesBot 等 agent 加载。设计树钻完后单独成文。

**HermesBot 自主调度执行**:HermesBot 能通过 MCP 自主轮询 LemonKit 治理状态,并在授权范围内自主触发修复
(如磁盘紧张时自动清 Docker 可回收镜像)。这把 LemonKit 从「人看的台」升级成「agent 可编程的治理平台」。
⚠️ 自主执行的授权边界是关键安全决策,见 ADR-0005。

铁律不变:**永不直接 `rm` 用户文件**,一切删除走 `~/Documents/trashllm/`(见 `lib.rs` 的 `move_to_trashllm`)。
进程**不直接 kill**,helper 泄漏只给「闲置清理策略」建议。

## 落地路线

### P0 — 救命 + 立骨架(先让软件能打开)
1. 修白屏:`App.tsx` 改按需懒加载,启动只 mount 当前页;轮询页面切走即暂停。
2. 顺手把 25 个页面收进路由表,消灭「加页面要改 App+Sidebar+lib.rs 三处」的散点。
3. 建治理台首页骨架:阻塞雷达 + 四象限,先接磁盘 / 内存 / Docker 三张实时卡。
   → 验收:`pnpm tauri dev` 打开不卡,首页显示**实测真值**(Data 19GiB、swap 3.94G、Docker 可回收 10.3G)。

### P1 — 接入解决方案
4. 每张卡的告警挂「建议动作」,标三档位。
5. 把现有残缺的扫描(「连硬盘扫描都不全」)用 `diagnose` skill 逐个补完整。

### P2 — 治理规则
6. 告警聚合一致性、disabled 即停监控、helper 闲置清理、晨报 stale 重跑。

## 架构含义(给重构 skill 的提示)

治理中枢是一个**深模块**:小接口(一个 `collect_governance_snapshot()` 聚合命令),
背后藏大量采集逻辑。建成后,现有 30 个页面退为二级「工具柜」,按需加载。
这正是 `improve-codebase-architecture` 说的「把浅模块变深」:`App.tsx` 的 200 行 if/else
全量渲染是典型浅架构,删掉它复杂度应该收敛到一个路由表 + 一个中枢,而不是散到 30 处。
