# 后台采集:LaunchAgent 常驻 + 轻重分层 + idle 门控

---
Status: accepted
---

治理历史由一个常驻 LaunchAgent 后台采集,App 不开时也在记。采集分轻/重两层,
重扫描严格等待机器 idle 才跑、低频(半天级,凌晨/早晨密集),轻信号无视 idle 照常采(小时级)。

## 背景

「24h 阻塞雷达」需要跨时间历史(如「podcast-portal 连续失败 49 次」),但桌面 App
不开就不跑。且 ADR-0001 决定纯自采,不能读 OpenClaw 现成日志。所以必须自己常驻采集。
约束:本机负载已经很高(swap 3.94G/5G),采集绝不能加重负担;用户在用电脑时禁止重采集。

## 决定

- **常驻方式**:注册一个 LaunchAgent(吃自己的狗粮——LemonKit 本来就管 launchd)。
  已有 `com.lemonkit.chrome-idle-kill.plist` 作为 StartInterval 后台脚本先例。
- **轻信号层**(实测 ~0.02s:df / sysctl swap / vm_stat / memory_pressure / docker ps 健康 /
  launchd 失败项 / 告警一致性):成本可忽略,**无视 idle**,小时级采集,保证雷达真值永远新鲜。
- **重扫描层**(秒级~分钟级:大目录体积遍历如 .colima/.cache/huggingface/~code 构建产物、
  docker system df、git dirty 全扫):**严格 idle 才跑**,半天级低频,凌晨/早晨用户不在时密集。
  凌晨密集这一点正好覆盖痛点时段——cron 类问题也多发于凌晨。

## 取舍后果

- 现有 `background_scanner.rs` 是 App 内 tokio 任务(App 开着才跑),需抽出为可独立运行的
  采集进程(进程模型见后续 ADR)。
- idle 判定复用现有 `idle_detector.rs`(键鼠空闲 + CPU 低 + 无重载进程 + 插电)。
- 代价:重数据(清理候选)用凌晨缓存结果,可能滞后半天。可接受——.colima 多大不会一小时变一次。
- 收益:满足「少占资源 + 用电脑时不打扰 + 真值实时」三个约束,且密集采集时段刚好命中痛点时段。
