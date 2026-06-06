# 三模式共享数据用 SQLite(WAL),淘汰 scan_state.json

---
Status: accepted
---

`ui` / `--collect` / `--mcp` 三个独立进程通过一个 SQLite 库共享治理数据:
`~/Library/Application Support/LemonKit/governance.db`,WAL 模式。淘汰现有单 JSON 快照
`scan_state.json`。

## 背景

三模式是独立进程(collect 被 launchd 拉起、ui 用户开、mcp 被 Hermes 拉起),必须看到同一份
数据,否则 UI 和 MCP 返回给 Hermes 的告警对不上——正是要消除的「告警不一致」。现有 Rust 用
`scan_state.json` 整体覆盖写(`std::fs::write`)+ 只存当前快照:多进程并发写会互相覆盖,且无历史,
算不出「连续失败 49 次」「24h 趋势」「缓存再生率」。

## 决定

SQLite 单文件库,WAL 模式。表设计:`signals`(append 历史)、`alerts`(当前告警 + 状态)、
派生当前状态用视图/查询。

## 取舍后果

- WAL 天生「一写多读并发」:collect 写,ui/mcp 并发读不打架。
- 历史 append,跨时间指标(连续失败次数、24h 趋势、缓存再生率)都是一条 SQL。
- SQLite 是 macOS 系统自带库,Swift 直连(或 GRDB.swift),零外部服务、零常驻进程,符合省内存。
- 单文件,备份/删除/`sqlite3` 手查都简单。
- 代价:需定 schema 和保留策略(历史多久清一次,避免 .db 无限增长)。
- 否决了常驻 daemon 持内存状态走 IPC 方案——那违背 ADR-0003 短命进程原则,又开始吃内存。
