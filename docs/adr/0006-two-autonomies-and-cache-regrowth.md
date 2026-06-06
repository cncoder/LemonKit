# 两套自主性 + 缓存再生率(清理按净收益而非体积排序)

---
Status: accepted
---

LemonKit 存在两条独立的自主线,不冲突:① LemonKit 自身的后台自主(采集 + 🟢自动修);
② HermesBot 经**用户触发**调用 LemonKit MCP 能力。MCP 只是「提供能力」,不等于无人值守自动执行。
另:清理候选按「净收益」排序,引入**缓存再生率**——删后 24h 内重新生成的不该删。

## 背景

澄清自:Hermes 读 MCP 由用户触发,不是无人值守自动跑。故先前担心的「半夜无人看管 agent
自动 rm/kill」风险不成立。同时 Abel 指出:不能只按体积推荐清理,有些缓存删了 24h 内
全量重生,省一阵又回来,白搅动磁盘 IO——这类缓存其实不该删。

## 决定

### 两套自主性
- **LemonKit 自身自主**:后台采集器按 ADR-0002 节奏跑;🟢自动修(幂等可回滚的配置类)可自主执行。
- **MCP 能力面向 Hermes**:`lemonkit --mcp`(stdio,被 Hermes 标准 `mcp_servers` 配置拉起)。
  Hermes 调用由用户触发。LemonKit 不主动 push 给 Hermes。
- MCP 暴露的可执行 tool 仍受档位约束:只读查询 + 🟢自动修可被调用执行;🟡半自动 / 🔴 / 删除 / kill
  只暴露为「建议」,落到 Hermes 已有的「dangerous command approval」机制审批,LemonKit 不另造审批层。

### 缓存再生率(清理净收益)
- 每个清理候选打**再生率标签**:删除后 24h 内重新生成的比例。
- 可检测性已验证:
  - 内容寻址缓存(huggingface blobs = hash 命名,npm `_cacache` = sha512):同 hash 重现 = 同内容再生成。
  - 非寻址(.colima / node_modules / target):看删除后 size 是否重新长大 + mtime。
- 清理候选**按净收益排序**,不按体积:大但高再生(huggingface 9.9G、node_modules)往后排并标
  「⚠️ 删了会回来」;小但零再生(Downloads 旧文件、旧 dmg)往前推标「✅ 放心清」。

### 「Hermes 一键清垃圾/杀孤儿进程」= 一键发起 + 用户确认

Abel 提出 Hermes 能一键清文件垃圾和内存垃圾(如长时间 idle 占大内存的孤儿进程)。这与删除铁律
冲突,澄清后定为:**Hermes 整理好「垃圾清单 + 孤儿进程清单」弹给用户,用户一键确认后 LemonKit 才
真删/真 kill**。一键手感保留,但扣住「agent 自己决定删什么/杀什么」这个危险扳机。删除走 trashllm。

**孤儿进程是高危误判区**:实测 PPID=1 + 高 RSS + 长跑的进程几乎全是在用的关键服务——
colima VM(919MB,杀了 Docker 栈全挂)、node 服务(还在监听端口)、Codex.app、系统 Input 服务。
朴素的「孤儿」定义会把这些全列为清理目标。故识别孤儿必须多条件叠加:PPID=1 + 高 RSS + 长 etime
+ **不在 PROCESS_WHITELIST**(idle_detector 已有)+ **端口未在监听** + 一段时间真 0 CPU(需历史)。
即便全中也只标「疑似」,**永不自动 kill**。

## 取舍后果

- 再生率需要历史数据支撑(删除前后对比 / 长期观测 size 变化),依赖 ADR-0002 的历史存储能力。
  初期没历史时,用「内容寻址 + 已知缓存类型」给保守预估(huggingface/npm/pnpm-store 默认标高再生)。
- 收益:清理建议从「按大小」进化到「按净收益」,避免推荐用户删了又回来的缓存——真正的产品深度。
- 安全:两套自主清晰分离,MCP 不打开 rm/kill 的自主扳机,符合删除铁律。
