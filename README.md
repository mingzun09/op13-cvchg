# `cvchg` — 一加 15（OnePlus 15 / SM8850）多协议恒压充电控制模块（Rust Edition）

> 零外部依赖纯静态 Rust 原生控制器 · 适配一加 15（`PLK110` / `CPH2745` / `CPH2747`，SM8850 / Linux 6.12）· MIUIX 四语言 WebUI

[![License: GPL-2.0-only](https://img.shields.io/badge/License-GPL--2.0--only-blue.svg)](LICENSE)
![Platform](https://img.shields.io/badge/Device-OnePlus%2015%20(SM8850)-red)
![Rust](https://img.shields.io/badge/Core-Pure%20Rust%20(0%20deps%2C%20musl%20static)-orange)
![WebUI](https://img.shields.io/badge/WebUI-zh--CN%20%7C%20zh--TW%20%7C%20en%20%7C%20ja-green)

本项目移植并重构自 [`mingzun09/op13-cvchg`](https://github.com/mingzun09/op13-cvchg)，当前版本 **`v2.0.1`**（`versionCode=101`），支持 `updateJson` 在线检查更新，适用于 **KernelSU / KernelSU-Next / SukiSU / APatch / Magisk**。

**不刷分区、不改 `dtbo`、不修改原厂 `oplus_chg_v2.ko` 镜像**：全部控制完全发生在运行期且可逆——通过 **Rust 原生 `/proc/oplus-votable` 恒压与闭环温控控制器**（及可选的 Linux 6.12 运行期内核辅助模块 `cvchg.ko`），接管 **UFCS（`15`，最高 120W / 10900 mA）** 与 **PPS（`8`，最高 55W / 5000 mA）**，而 **SVOOC（`14`）与 PD（`6`）自动旁路交还原厂**。停用、卸载、系统旁路充电（PLC）或触发高温退回（`>= 50.0°C`）时无残留交还原厂（电芯过压红线 `FAILSAFE=4575 mV` 锁存除外）。

> 模块侧使用指南与快速排障见：[产物/cvchg/README.md](产物/cvchg/README.md)

---

## 核心特性

- **零外部 Crate 纯静态 Rust 核心（`bin/cvchg`）**：
  - 将原版 `cvchg.sh`、`lib/common.sh`、`bin/webui.sh`、`charger_wait.c` 与服务生命周期脚本全部收敛为单一 `aarch64-unknown-linux-musl` 纯静态二进制（无 `PT_INTERP` 依赖，64 KB `PT_LOAD` 段对齐，原生兼容 Android 16 4 KB / 16 KB 页）。
  - 零轮询插电唤醒：原生 `AF_NETLINK`（`NETLINK_KOBJECT_UEVENT`，`SOCK_CLOEXEC` + `SO_RCVBUFFORCE`/`SO_RCVBUF` 256 KB，校验内核源 `nl_pid == 0`），未插电时近乎零 CPU 占用。
- **一加 15（SM8850 / Linux 6.12）深度对齐**：
  - 依据官方开源内核仓库 [`OnePlusOSS`](https://github.com/OnePlusOSS) 核对 `oplus-chg-24831.dtsi`（国行 `PLK110`）、`oplus-chg-24863.dtsi`（海外 `CPH2745` / `CPH2747`）与 `oplus_chg_v2` 驱动：2S 双电芯 `7300 mAh`、过压红线 `4600 mV`、UFCS `120W (10900 mA)`、PPS `55W (5000 mA)`。
  - 一加 15 第三方 PPS/UFCS 末档曲线为 `4475 mV`：当未加载 Linux 6.12 `cvchg.ko`（或 `ladder_hook` 关闭/失效）时，控制器自动将生效 `PPS_SETPOINT` 钳制至 `<= 4465 mV`，防止触碰末档反复掉 5V。
- **速度型 PI 闭环温控与多重安全防线**：
  - 30 秒滑动窗温升预测 + 匹配 $I^2 R$ 的电流缩放 + 非对称死区锁流 + Anti-Windup，控温丝滑不反复震荡。
  - 五级电压保护：`WARN_ZONE` → `STOP_ZONE` → `VOLT_MAX`（急降）→ `HARD_RED`（硬红线）→ `FAILSAFE=4575 mV`（过压锁存 `CHG_DISABLE=1`）。
  - **单芯电压量纲护栏**：强校验 `vbat_mv ∈ [2500, 5200] mV`，过滤异常 2S 总压或微伏读数，杜绝误触发 `FAILSAFE`。
  - **Panic 安全释放**：启用 `panic = "unwind"` + `Drop` 析构 + `catch_unwind`，任何异常退出均自动清零 votable 强控投票、内核钩子与 `shell_back` 壳温仿真。
  - **可靠守护进程管理**：`service-daemon` 二次派生 + 原生 `setsid()` 脱离调用会话、`SIGHUP`/`SIGPIPE` 免疫、原生 POSIX `kill(2)`、基于 `PPID` 祖先/子孙树与僵尸态过滤的单实例互斥，彻底杜绝包装 Shell 启动自杀与 `restart_service` 被连杀。
- **MIUIX 三页多语言 WebUI（i18n）**：
  - 内置 **简体中文（`zh-CN`）**、**繁體中文（`zh-TW`）**、**English（`en`）**、**日本語（`ja`）** 四语字典（441 项键值 100% 对齐），自动匹配系统语言并支持顶栏一键切换持久化。
  - 全兼容 KernelSU / KSU-Next / SukiSU / APatch / MMRL 三参数/两参数/单参数 `ksu.exec` 桥接，读取异常时直接展示退出码与 stderr 摘要。
  - 提供实时 2S 功率遥测、45 项参数增量保存、历史充电曲线交互分析（160 点极值+事件保真降采样、梯形积分 Ah/Wh、估算 FCC）与节点/日志诊断。

---

## 仓库目录结构

```text
.
├── Cargo.toml                  Rust 项目清单（0 外部 crate，LTO + strip + panic=unwind）
├── .cargo/config.toml          aarch64-unknown-linux-musl 纯静态交叉编译配置（64KB 段对齐，兼容 4KB/16KB 页）
├── build.py                    全自动打包与门禁校验脚本（生成 产物/cvchg-op15-v2.0.0.zip 与 .sha256）
├── rust/                       Rust 核心源码
│   ├── main.rs                 CLI 分发（run / wait / service / service-daemon / post-fs-data / uninstall / webui）与单元测试
│   ├── sys.rs                  Sysfs / procfs / votable / MMI / battery_log / PLC / shell_back / 进程树与原生 kill 抽象
│   ├── config.rs               45 项配置解析、安全范围与约束校验、保留注释原子写回
│   ├── power.rs                11V 功率-电流查表与一加 15 UFCS 120W / PPS 55W 动态封顶策略
│   ├── netlink.rs              零轮询 AF_NETLINK (NETLINK_KOBJECT_UEVENT) 监听
│   ├── control.rs              恒压 PID、PPS 包络、速度型 PI 温控、过压锁存与 Panic 安全清理状态机
│   ├── webui.rs                WebUI 全部 13 项后端子命令、CSV 降采样与梯形积分引擎
│   └── service.rs              守护进程、service-daemon 脱离启动、开机早期清理、卸载恢复与日志轮转
├── tools/
│   └── build_arm64.sh          aarch64-unknown-linux-musl 纯静态编译与 ELF 校验脚本
├── src/
│   ├── cvchg.c                 已适配一加 15（Linux 6.12 / DYNAMIC_CONFIG_CHARGER）的可选内核辅助模块源码
│   └── build.sh                可选内核模块 cvchg.ko 编译脚本（需一加 15 Linux 6.12 内核构建树 KT）
└── 产物/
    └── cvchg/                  KernelSU / Magisk 模块根目录
        ├── module.prop         模块元信息（v2.0.0 / versionCode=100）
        ├── customize.sh        安装权限设置；覆盖升级自动保留 cvchg.conf 与 logs/
        ├── service.sh          轻量入口（规范化 MODDIR 与 PATH -> bin/cvchg service）
        ├── post-fs-data.sh     开机早期清理残留节点与锁 -> bin/cvchg post-fs-data
        ├── uninstall.sh        卸载停服、清钩子、还原壳温与释放节点 -> bin/cvchg uninstall
        ├── cvchg.conf          默认配置文件（45 项，一加 15 基线）
        ├── README.md           模块侧使用说明与实机排障手册
        ├── bin/
        │   ├── cvchg           预编译 Rust 纯静态 aarch64 二进制（0755）
        │   └── webui.sh        兼容包装脚本 -> bin/cvchg webui
        └── webroot/            MIUIX 风格三页多语言 WebUI（index.html / style.css / i18n.js / app.js）
```

---

## 快速安装

1. 从仓库下载或本地构建生成 `产物/cvchg-op15-v2.0.0.zip`。
2. 在 **KernelSU / KernelSU-Next / SukiSU / APatch / Magisk** 管理器中刷入 zip 并重启设备（覆盖升级会自动保留既有 `cvchg.conf` 与 `logs/`）。
3. 打开模块 WebUI 查看实时充电遥测、调整温控/协议开关，点击右上角语言按钮可在 **简体中文 / 繁體中文 / English / 日本語** 间实时切换。

---

## 从源码构建与打包

### 1. 运行单元测试并编译 `aarch64` 纯静态二进制（Linux / WSL）

依赖：`rustup` + `aarch64-unknown-linux-musl` target + `aarch64-linux-gnu-gcc`。

```bash
cargo test
bash tools/build_arm64.sh
```

脚本会自动编译 release 二进制、校验 `Machine: AArch64` 且无 `PT_INTERP` 动态链接器段，并输出至 `产物/cvchg/bin/cvchg`。

### 2. 打包刷机包（Windows PowerShell / Linux）

```powershell
python build.py
```

`build.py` 会自动执行打包门禁：
- 统一模块内所有脚本与文本为 LF 换行；
- 校验 `产物/cvchg/bin/cvchg` 为无 `PT_INTERP` 的静态 ELF64 AArch64 二进制；
- 使用 `node -c` 校验 `webroot/i18n.js` 与 `webroot/app.js` 语法；
- 以标准 Unix 权限（可执行文件 `0755`，其余 `0644`）生成 `产物/cvchg-op15-v2.0.0.zip` 与 `.sha256`。

### 3. 编译一加 15 Linux 6.12 内核辅助模块 `cvchg.ko`（已集成至 GitHub Actions 自动发布）

> **说明**：从 `v2.0.1` 起，GitHub Releases 刷机包已由 GitHub Actions 基于官方开源仓库 `OnePlusOSS/android_kernel_common_oneplus_sm8850`（`gki_defconfig` + `CONFIG_CFI_CLANG=y` + `gki/aarch64/abi.stg` 官方冻结 KMI-6 CRC）自动编译并内置 `bin/cvchg.ko`，刷入重启即可直接启用 `warm_hook` / `full_hook` / `ladder_hook` / `pdo_hook` 全部 4 项内核钩子。

如需本地自行编译：

```bash
git clone --depth=1 --branch oneplus/sm8850_b_16.0.0_oneplus_15 \
  https://github.com/OnePlusOSS/android_kernel_common_oneplus_sm8850.git /tmp/op15_kernel
make -C /tmp/op15_kernel ARCH=arm64 LLVM=1 gki_defconfig
/tmp/op15_kernel/scripts/config --file /tmp/op15_kernel/.config \
  --disable CONFIG_RUST --disable CONFIG_ANDROID_BINDER_IPC_RUST \
  --disable CONFIG_ASHMEM_RUST --disable CONFIG_RUST_INLINE_HELPERS
make -C /tmp/op15_kernel ARCH=arm64 LLVM=1 olddefconfig
make -C /tmp/op15_kernel ARCH=arm64 LLVM=1 -j$(nproc) modules_prepare
python3 tools/gen_op15_symvers.py /tmp/op15_kernel/gki/aarch64/abi.stg /tmp/op15_kernel/Module.symvers
KT=/tmp/op15_kernel bash src/build.sh
```

---

## 实机快速诊断（30 秒排查）

若刷入后遇到服务未运行或 WebUI 读取异常，在一加 15 Root Shell（ADB `su` 或 Termux `su`）中依次执行：

```sh
# 1. 验证二进制可执行与退出码
/data/adb/modules/cvchg/bin/cvchg --version
/data/adb/modules/cvchg/bin/cvchg --help; echo "HELP_EXIT=$?"
/data/adb/modules/cvchg/bin/cvchg webui status | head -n 25; echo "WEBUI_EXIT=$?"

# 2. 检查守护进程存活与实时日志
ps -ef | grep -i cvchg
tail -n 40 /data/adb/modules/cvchg/logs/cvchg.log

# 3. 核查内核是否拦截（SELinux / 信号）
dmesg | grep -iE 'cvchg|sigsegv|sigsys|avc:.*cvchg' | tail -n 20
```

---

## 版本记录

### `v2.0.0` (OnePlus 15 Rust Edition)
- **架构重写**：零外部依赖纯静态 Rust 二进制 `bin/cvchg`（`aarch64-unknown-linux-musl`）全面取代旧版 Shell 主控、公共库、WebUI 脚本与独立 `charger_wait`。
- **一加 15 适配**：对齐 `OnePlusOSS` SM8850 设备树与 `oplus_chg_v2` 驱动（UFCS 120W / PPS 55W / 4475 mV 末档保护），同步适配 `src/cvchg.c` 至 Linux 6.12 与动态配置偏移。
- **WebUI 多语言**：新增 `zh-CN` / `zh-TW` / `en` / `ja` 四语实时切换，兼容三参数/两参数/单参数 `ksu.exec` 桥接，新增动态机型、UFCS PDO 状态与错误详情提示。
- **稳定性与安全加固**：修复祖先进程互斥自杀、僵尸进程误判、`MODDIR` 尾斜杠失配与 `restart_service` 会话脱离；启用 `panic = "unwind"` + `Drop` 自动释放投票；加入单芯电压量纲护栏与原生 POSIX `kill(2)`。

---

## 致谢与许可证

- 上游原项目：[`mingzun09/op13-cvchg`](https://github.com/mingzun09/op13-cvchg)
- 一加官方开源内核参考：[`OnePlusOSS/android_kernel_modules_and_devicetree_oneplus_sm8850`](https://github.com/OnePlusOSS/android_kernel_modules_and_devicetree_oneplus_sm8850)、[`OnePlusOSS/android_kernel_common_oneplus_sm8850`](https://github.com/OnePlusOSS/android_kernel_common_oneplus_sm8850)
- 本项目采用 **GPL-2.0-only** 许可证发布，详见 [LICENSE](LICENSE)。
