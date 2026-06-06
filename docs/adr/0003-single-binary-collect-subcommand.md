# 采集器与 UI 同一二进制,用 --collect 短命子命令分离

---
Status: accepted
---

后台采集和 UI 是同一个二进制。`lemonkit --collect` 进 headless 采集模式(不开窗口,
采完写历史就退出),无参数则启动 UI。LaunchAgent 用 StartInterval/StartCalendarInterval
定时拉起 `--collect`,而非 KeepAlive 常驻。

## 背景

ADR-0002 决定用 LaunchAgent 后台采集。实现上,采集进程与 UI 进程可以是两个独立二进制,
也可以同一个。`Cargo.toml` 已是 `lemonkit`(bin)+ `lemonkit_lib`(lib)结构,采集逻辑天然可共享。

## 决定

选同一二进制 + 子命令,不做两个独立二进制。

## 取舍后果

- 收益:一套代码一套构建,采集逻辑与 UI 共享 `lemonkit_lib`,打包零额外负担。
- **省内存关键**:`--collect` 是短命进程,被 launchd 按时拉起、采完即退,不长驻吃 RAM。
  比 KeepAlive daemon 更契合「本机负载已高、尽量少占内存」的约束。
- 代价:`main.rs` 要加参数分发(`--collect` vs UI);采集与 UI 通过共享的历史文件
  (`~/Library/Application Support/LemonKit/`)通信,而非进程内共享内存。
- 放弃了 A 方案「活动监视器里能看见独立 collector 进程」的可观测性,但短命进程本就难抓,
  且 launchd 日志足够 debug。
