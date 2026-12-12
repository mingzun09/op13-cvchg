# `cvchg` — 一加 15（OnePlus 15 / SM8850）多协议恒压充电控制模块（Rust 版）

适用设备：**OnePlus 15（`PLK110` / `CPH2745` / `CPH2747`，SM8850 / Linux 6.12）**，兼容 KernelSU & Magisk。
版本：`v2.0.0`（`versionCode=100`），用户态核心由零依赖纯 Rust 静态二进制 `bin/cvchg` 驱动。

---

## 核心特性

- **协议接管策略**：接管 **UFCS（15，最高 120W / 10900mA）** 与 **PPS（8，最高 55W / 5000mA）**；**SVOOC（14）** 与 **PD（6）** 自动旁路交还原厂。
- **速度型 PI 智能闭环温控**：30 秒滑动窗温升速率预测 + 匹配 $I^2 R$ 的电流缩放 + 非对称死区锁流 + Anti-Windup；达 `ENGAGE_MAX_TEMP`（默认 `50.0°C`）完整退回原厂，降温至 `ENGAGE_RESUME_TEMP`（默认 `48.0°C`）自动恢复。
- **多级电芯安全防护**：慢升区 `WARN_ZONE` → 停升区 `STOP_ZONE` → 急降 `VOLT_MAX` → 硬红线 `HARD_RED` → 过压锁存 `FAILSAFE=4575 mV`（触发 `CHG_DISABLE=1` 直至回落 `< 4200 mV` 或物理拔线）。
- **零轮询插电唤醒**：Rust 原生 `NETLINK_KOBJECT_UEVENT` 阻塞等待，未插电时近零功耗。
- **系统旁路充电兼容**：检测 ColorOS 系统 PLC 旁路充电时自动释放节点并让渡；支持可选 `BYPASS_FORCE_BUCK=1` 强制 5V Buck 0W 旁路。
- **可选 `shell_back` 壳温注入**：默认关闭；仅对 `shell_back` 热区写入 `emul_temp`（`35.0–45.0°C`），退出/高温/拔线自动清 `0` 还原。
- **可选内核钩子（`bin/cvchg.ko`）**：
  - 未放入 Linux 6.12 编译的 `cvchg.ko` 时，用户态恒压控制、闭环温控、壳温注入与 WebUI 完整可用（无 `ladder_hook` 时 `PPS_SETPOINT` 自动钳制在 `<= 4465 mV` 以避开第三方 4475 mV 末档掉 5V）。
  - 放入适配一加 15 Linux 6.12 编译的 `bin/cvchg.ko` 后自动启用 `full_hook` / `ladder_hook` / `warm_hook` / `pdo_hook`。
- **多语言 MIUIX WebUI**：内置 **简体中文 / 繁體中文 / English / 日本語** 四语支持，可在顶栏实时切换，提供实时遥测、调参增量保存、历史充电曲线交互分析（160 点降采样 + 梯形积分 Ah/Wh + 估算 FCC）与节点/日志诊断。

---

## CLI 命令参考

所有后台与 WebUI 能力均统一收敛至 `/data/adb/modules/cvchg/bin/cvchg`：

```sh
bin/cvchg --version          # 查看版本
bin/cvchg service            # 后台守护进程（由 service.sh 调用）
bin/cvchg wait               # 零轮询等待插电（Netlink）
bin/cvchg run                # 单次充电会话控制
bin/cvchg post-fs-data       # 开机早期清理残留节点与锁
bin/cvchg uninstall          # 停服、清钩子、释放全部节点
bin/cvchg webui <cmd> [...]  # WebUI 后端命令（status / nodes / diag / set_conf / reset_conf / ...）
```

---

## 安全提醒

1. 默认高电压参数（`SETPOINT=4555 mV`、`PPS_SETPOINT=4550 mV`、`HARD_RED=4570 mV`、`FAILSAFE=4575 mV`）已按一加 15 双电芯 4600 mV 过压保护红线留出安全余量，非必要请勿调高。
2. 调整 `UFCS_ENABLE` / `VOOC_ENABLE` / `PPS_ENABLE` 协议开关后，需**物理重新拔插充电线**使握手重新生效。
3. 在模块内点击「停用控充并释放全部节点」或卸载模块时，所有 votable 节点、壳温仿真与内核钩子会自动归零还原至原厂状态。
