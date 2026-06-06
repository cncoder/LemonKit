# 治理数据全部自采,不依赖 OpenClaw watchdog

---
Status: accepted
---

LemonKit 的治理台(阻塞雷达 + 四象限)所需的全部信号,由 LemonKit 后端采集器当场采集,
不读取 `~/.openclaw/` 下 watchdog 产出的 `incidents.jsonl` / `active.md` / 各类 `*.log`。

## 背景

OpenClaw watchdog 已经在持续产治理数据(告警流水、磁盘守卫日志、portal 健康检查)。
直接读它能立刻拿到跨时间的自动化异常(如 podcast-portal 连续失败 49 次),是最省事的路。

## 决定

仍然选择完全自采。原因:**这些 OpenClaw 任务都准备过时了**(2026-06 在迁移/退役中)。
把一个新工具建在一个将死系统的输出格式上,等于一上线就背技术债——对方一改格式或停跑,LemonKit 就瞎。

## 取舍后果

- 代价:LemonKit 必须自己重建「跨时间事件历史」能力(已有 `background_scanner.rs` +
  `scan_state.json` 作为基础,需扩展成 incidents 历史)。podcast-portal 死循环、晨报 stale
  这类跨时间异常,要靠 LemonKit 自己的采集器 + 历史存储重新发现,而不是读现成日志。
- 收益:零外部耦合,OpenClaw 退役不影响 LemonKit;实时真值由 LemonKit 当场采,不会跟着
  外部快照过期(这正是 2026-06-07 发现的核心痛点:报告说磁盘剩 3.2G,实测 19G)。
