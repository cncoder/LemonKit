# LemonKit

macOS 开发者的本机运行健康与自动化治理台。开机第一眼回答「过去 24 小时真正卡住生产力的是哪几件事」,
按严重度排序,每件附解决方案。

## Language

**治理台 (Governance Console)**:
应用首页整体。顶部是阻塞雷达,下方是四象限明细。
_Avoid_: 仪表盘、Dashboard(那是旧的概览页,是治理台的一个数据源)

**阻塞雷达 (Blocker Radar)**:
治理台顶部,横切所有治理域、按 P0/P1/P2 排序的告警流。回答「现在最该干什么」。
_Avoid_: 告警列表、通知栏

**治理域 (Governance Domain)**:
四象限之一:资源容量、自动化健康、Agent 工具链、关键项目状态(另含告警一致性)。回答「某个域具体怎样」。
_Avoid_: 模块、分类、tab

**信号 (Signal)**:
采集到的一条原始指标,如「Data 剩余 19GiB」。本身无好坏,只是事实。
_Avoid_: 指标、metric、数据点

**告警 (Alert)**:
信号越过阈值后产生的、需要关注的事项,带优先级 P0/P1/P2。
_Avoid_: 通知、warning、issue

**采集器 (Collector)**:
后端 Rust 模块,产出信号。LemonKit 完全自采,采集器不读任何外部系统(见 ADR-0001)。
_Avoid_: 扫描器(scanner 特指现有那批一次性的、被动的页面级扫描)

**解决方案档位 (Remediation Tier)**:
每条告警附带动作的危险度分级:人工确认 / 半自动 / 可自动修。
_Avoid_: 修复级别、action type

**容量 runway**:
按当前消耗速度,资源还能撑多久。把「剩 19G」翻译成「还能撑几天」。
_Avoid_: 剩余空间、余量

**降噪 (Suppression)**:
disabled/deleted 的服务自动从健康检查里剔除,不再产生假告警。
_Avoid_: 过滤、屏蔽、忽略
