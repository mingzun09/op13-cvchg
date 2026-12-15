# `cvchg` — 一加 15（OnePlus 15 / SM8850）多协议恒压充电控制模块（Rust Edition）

适用设备：**OnePlus 15（`PLK110` / `CPH2745` / `CPH2747`，SM8850 / Linux 6.12）**  
兼容环境：**KernelSU / KernelSU-Next / SukiSU / APatch / Magisk**  
当前版本：**`v2.0.0`**（`versionCode=100`，纯静态 Rust `aarch64-unknown-linux-musl` 核心 `bin/cvchg`）

---

## 核心功能

- **多协议接管**：运行期接管 **UFCS（`15`，最高 120W / 10900 mA）** 与 **PPS（`8`，最高 55W / 5000 mA）**；**SVOOC（`14`）** 与 **PD（`6`）** 自动旁路交还原厂。
- **速度型 PI 智能温控**：30 秒滑动窗预测温升 + $I^2 R$ 电流缩放 + 非对称死区锁流 + Anti-Windup；达 `ENGAGE_MAX_TEMP`（默认 `50.0°C`）完整释放交还原厂，降温至 `ENGAGE_RESUME_TEMP`（默认 `48.0°C`）自动恢复。
- **多级电芯安全保护**：
  - `WARN_ZONE` → `STOP_ZONE` → `VOLT_MAX` → `HARD_RED` → `FAILSAFE=4575 mV` 过压锁存（强制 `CHG_DISABLE=1` 至回落 `< 4200 mV` 或物理拔线）；
  - 单芯电压量纲护栏（仅接受 `2500..=5200 mV`，杜绝异常总压/微伏读数误锁存）；
  - `panic = "unwind"` + `Drop` 自动清理，异常退出时自动清零全部非 FAILSAFE 强制节点、内核钩子与壳温注入。
- **零轮询插电监听**：Rust 原生 `NETLINK_KOBJECT_UEVENT`（`SO_RCVBUFFORCE`/`SO_RCVBUF`），未插电时近零功耗。
- **系统旁路充电（PLC）与壳温注入**：检测 ColorOS 旁路充电时自动让渡交还原厂（支持可选 `BYPASS_FORCE_BUCK=1` 0W 强制 5V Buck）；支持可选 `shell_back` 壳温注入（默认关闭，退出/高温/拔线自动清 `0` 还原）。
- **无 `cvchg.ko` 自动兼容**：默认不内置旧 Linux 6.6 `.ko`；无 `cvchg.ko` 时用户态完整运行，且 PPS 自动钳制在 `<= 4465 mV` 避开一加 15 第三方 4475 mV 末档掉 5V。放入针对一加 15 Linux 6.12 编译的 `bin/cvchg.ko` 后自动启用全部 4 项内核钩子。
- **MIUIX 四语言 WebUI**：内置 **简体中文 / 繁體中文 / English / 日本語** 实时切换，提供实时遥测、45 项参数增量保存、160 点历史充电曲线交互分析（梯形积分 Ah/Wh + 估算 FCC）及节点/日志诊断。

---

## CLI 命令参考

所有后台守护与 WebUI 接口统一收敛至 `/data/adb/modules/cvchg/bin/cvchg`：

```sh
bin/cvchg --version          # 查看版本信息
bin/cvchg --help             # 显示帮助
bin/cvchg service            # 运行后台守护进程（由 service.sh 拉起）
bin/cvchg service-daemon     # 二次派生脱离会话启动后台守护（由 WebUI 重启调用）
bin/cvchg wait [0|1]         # 零轮询 Netlink 等待插电/拔电（默认 1）
bin/cvchg run                # 运行单次充电会话控制器
bin/cvchg post-fs-data       # 开机早期清理残留节点、钩子与锁
bin/cvchg uninstall          # 停服、清钩子、还原壳温并释放全部节点
bin/cvchg webui <cmd> [...]  # WebUI 后端子命令（status / nodes / diag / set_conf / reset_conf / ...）
```

---

## 实机排障命令

若遇到 WebUI 无法连接或服务异常，在 Root Shell 中执行以下命令查看原因：

```sh
/data/adb/modules/cvchg/bin/cvchg --version
/data/adb/modules/cvchg/bin/cvchg webui status | head -n 25
ps -ef | grep -i cvchg
tail -n 40 /data/adb/modules/cvchg/logs/cvchg.log
```

---

## 安全注意事项

1. 默认高电压阈值（`SETPOINT=4560 mV`、`PPS_SETPOINT=4550 mV`、`HARD_RED=4570 mV`、`FAILSAFE=4575 mV`）已按一加 15 双电芯 4600 mV 过压保护红线留出安全余量，请勿盲目调高。
2. 更改 `UFCS_ENABLE` / `VOOC_ENABLE` / `PPS_ENABLE` 协议开关后，需**物理重新拔插充电线**使快充协议重新握手。
3. 在 WebUI 点击「停用控充并释放全部节点」或卸载模块后，所有 votable 强控投票、壳温仿真与内核钩子会自动归零还原至原厂策略。
