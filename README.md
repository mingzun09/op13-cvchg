# 一加 15（OnePlus 15 / SM8850）多协议恒压充电控制模块 `cvchg` (Rust Edition)

本项目移植自 [`mingzun09/op13-cvchg`](https://github.com/mingzun09/op13-cvchg)，已全面重写为**零外部依赖的纯 Rust 静态原生二进制**（`cvchg`），并基于一加官方开源内核源码（[`OnePlusOSS`](https://github.com/OnePlusOSS) `android_kernel_modules_and_devicetree_oneplus_sm8850` / `android_kernel_common_oneplus_sm8850`，Linux 6.12）完成 **OnePlus 15（`PLK110` / `CPH2745` / `CPH2747`，SM8850 / canoe）** 适配与 **WebUI 多语言（i18n）支持**。

当前版本：`v2.0.0`（`versionCode=100`）。

不刷分区、不改 `dtbo`、不修改原厂 `oplus_chg_v2.ko` 镜像：通过 **Rust 用户态 `/proc/oplus-votable` 恒压与闭环温控控制器 + 可选运行期可逆内核辅助模块 `cvchg.ko`**，在运行期接管 **UFCS（`15`，最高 120W / 10900mA）与 PPS（`8`，最高 55W / 5000mA）**；**SVOOC（`14`）与 PD（`6`）旁路交还原厂**。停用、卸载、开启系统旁路充电（PLC）或触发 `>= 50.0°C` 高温退回时无残留交还原厂（电芯过压红线 `FAILSAFE=4575 mV` 锁存除外）。

> 模块使用与配置说明见：[产物/cvchg/README.md](产物/cvchg/README.md)

---

## 核心改动与一加 15 适配要点

1. **纯 Rust 统一原生二进制（`rust/` → `产物/cvchg/bin/cvchg`）**：
   - 将原版 `cvchg.sh`（主控）、`lib/common.sh`（配置/节点/安全库）、`bin/webui.sh`（WebUI CLI）、`charger_wait.c`（Netlink 监听）、`service.sh` / `post-fs-data.sh` / `uninstall.sh` 主体逻辑全部重写为单一零依赖纯静态 `aarch64-unknown-linux-musl` 二进制（约 709 KB）。
   - **零轮询插电等待**：原生 `AF_NETLINK`（`NETLINK_KOBJECT_UEVENT`）事件监听，`SO_RCVBUF=256KB`，校验内核来源 `nl_pid == 0` 与 `SUBSYSTEM=power_supply`，未插电时几乎零 CPU 占用。
   - **完整控制算法**：速度型 PI 闭环温控（30s 滑动窗 + $I^2 R$ 缩放 + 非对称死区 + Anti-Windup）、PPS 跟流包络与慢刷重触发、UFCS 50mA 量化与按需 Timer Reset、`HARD_RED` / `EMERG` / `FAILSAFE` 过压锁存、高温迟滞退回、系统 PLC 旁路让渡与 0W Force Buck、`shell_back` 壳温注入、CSV 采集与 gzip 归档、160 点极值+事件保真降采样及梯形积分 Ah/Wh + 估算 FCC。
2. **一加 15（SM8850 / Linux 6.12）内核与设备树实测对齐**：
   - 参考 `OnePlusOSS` 官方仓库 `oplus-chg-24831.dtsi`（国行 `PLK110`）与 `oplus-chg-24863.dtsi`（海外 `CPH2745` / `CPH2747`）：双电芯（2S `7300 mAh`），`vbatt-ov-thr-mv = 4600 mV`，`UFCS 120W`（`10900 mA`），`PPS 55W`（`5000 mA`），第三方 PPS/UFCS 末档曲线为 `4475 mV`（未启用 `ladder_hook` 时自动将 `PPS_SETPOINT` 兜底至 `4465 mV`）。
   - 验证 `/proc/oplus-votable`、`battery_log_head`/`battery_log_content`、`mmi_charging_enable`、`adapter_power`/`cpa_power`、`plc` 与 `shell_back` 热区节点在一加 15 `oplus_chg_v2` 中完全一致。
   - 同步适配 [src/cvchg.c](src/cvchg.c) 以支持 Linux 6.12 与一加 15 开启 `CONFIG_OPLUS_DYNAMIC_CONFIG_CHARGER=y` 后的结构体偏移变化：
     - `cv_resolve_puc()` 自动探测 `desc + {0x40, 0x38, 0x48, 0x30}` 并放宽指纹扫描范围至 `0x180..0x800`；
     - `puc_pre()` 将 `target_vbus` 上限校验放宽至 `22000 mV`（覆盖 120W 20V 档位）；
     - `warm_scan_monitor_work()` 放宽偏移差检查至 `0x18..0x80`；
     - `pdo_scan_adsp_ufcs_pdo_set()` 支持 768 条指令窗口及 1–2 个 `mov w0, #-1` 返回点（精确命中 `msleep(20)` 后的超时返回）。
3. **WebUI 多语言适配（i18n）**：
   - 内置 **4 种语言**：简体中文（`zh-CN`）、繁體中文（`zh-TW`）、English（`en`）、日本語（`ja`），首次访问按系统语言自动匹配，支持顶栏一键弹出底部菜单实时切换并持久化至 `localStorage`。
   - 新增动态设备型号显示（`DEVICE_MODEL`）与 UFCS PDO 自愈状态（`pdoState`）诊断卡片，前端直接通过 `bin/cvchg webui` 通信，响应更快。

---

## 目录结构

```text
.
├── Cargo.toml                  Rust 项目清单（0 外部 crate，release 静态 + LTO + strip）
├── .cargo/config.toml          aarch64-unknown-linux-gnu 静态交叉编译配置
├── build.py                    全自动打包与门禁校验脚本（生成 产物/cvchg-op15-v2.0.0.zip）
├── rust/                       Rust 核心源码
│   ├── main.rs                 CLI 分发（run / wait / service / post-fs-data / uninstall / webui）与单元测试
│   ├── sys.rs                  Sysfs / procfs / votable / MMI / battery_log / PLC / 壳温 / 钩子 / 锁抽象
│   ├── config.rs               45 项配置解析、安全范围校验、原子保留注释更新
│   ├── power.rs                11V 功率-电流查表与一加 15 UFCS 120W / PPS 55W 封顶策略
│   ├── netlink.rs              零轮询 AF_NETLINK (NETLINK_KOBJECT_UEVENT) 监听
│   ├── control.rs              恒压与速度型 PI 闭环温控主状态机
│   ├── webui.rs                WebUI 全部 13 项后端子命令与 CSV 降采样/积分引擎
│   └── service.rs              守护进程、开机早期清理、卸载恢复与日志轮转
├── tools/
│   └── build_arm64.sh          aarch64 静态二进制编译与 ELF 校验脚本
├── src/
│   ├── cvchg.c                 已适配一加 15（Linux 6.12）的可选内核辅助模块源码
│   └── build.sh                可选内核模块 cvchg.ko 编译脚本（需传入一加 15 Linux 6.12 内核构建树 KT）
└── 产物/
    └── cvchg/                  KernelSU / Magisk 模块根目录
        ├── module.prop         模块元信息（v2.0.0 / versionCode=100）
        ├── customize.sh        安装权限设置；覆盖升级保留 cvchg.conf 与 logs/
        ├── service.sh          薄包装脚本 -> bin/cvchg service
        ├── post-fs-data.sh     薄包装脚本 -> bin/cvchg post-fs-data
        ├── uninstall.sh        薄包装脚本 -> bin/cvchg uninstall
        ├── cvchg.conf          默认配置文件（45 项，一加 15 基线）
        ├── README.md           模块侧使用文档
        ├── bin/
        │   ├── cvchg           预编译 Rust 静态 aarch64 二进制（0755）
        │   └── webui.sh        兼容包装脚本 -> bin/cvchg webui
        └── webroot/            MIUIX 风格三页多语言 WebUI（index.html / style.css / i18n.js / app.js）
```

---

## 构建与打包

### 1. 编译 Rust `aarch64` 静态二进制与单元测试（Linux / WSL）

```bash
cargo test
bash tools/build_arm64.sh
```

编译产物自动输出到 `产物/cvchg/bin/cvchg`（静态 ELF64 AArch64，无 `PT_INTERP` 动态链接器依赖）。

### 2. 打包 KernelSU / Magisk 刷机包

```powershell
python build.py
```

`build.py` 会自动执行打包门禁校验：
- 将模块内所有脚本与文本统一为 LF 换行；
- 校验 `产物/cvchg/bin/cvchg` 为静态 ELF64 AArch64 可执行文件；
- 使用 `node -c` 校验 `webroot/i18n.js` 与 `webroot/app.js` 语法；
- 以正确的 Unix 权限（可执行文件 `0755`，其余 `0644`）生成 `产物/cvchg-op15-v2.0.0.zip` 与 `.sha256` 校验文件。

### 3. （可选）编译一加 15 Linux 6.12 内核辅助模块 `cvchg.ko`

> **说明**：原版一加 13 的 `cvchg.ko` 基于 Linux 6.6 编译，因 vermagic / `struct module` ABI 不兼容无法加载到一加 15 的 Linux 6.12 内核，因此本版默认不包含旧 `.ko`。**不加载 `cvchg.ko` 时，Rust 用户态恒压控制、闭环温控、壳温注入、旁路让渡、Netlink 守护与多语言 WebUI 均可完整独立运行**；若需要 `full_hook` / `ladder_hook` / `warm_hook` / `pdo_hook` 全部内核钩子，请在具备一加 15 Linux 6.12 已构建内核树（含 `Module.symvers`）的 Linux 环境中编译：

```bash
KT=/path/to/android_kernel_common_oneplus_sm8850/out ./src/build.sh
```

编译生成的 `产物/cvchg/bin/cvchg.ko` 放回模块目录后重新执行 `python build.py` 即可自动打入刷机包，模块启动时会自动加载并激活全部 4 个内核钩子。

---

## 快速安装

1. 在 KernelSU / Magisk 管理器中刷入 `产物/cvchg-op15-v2.0.0.zip` 并重启设备。
2. 覆盖升级会自动保留既有 `cvchg.conf` 与 `logs/`。
3. 在 KernelSU WebUI 中打开模块页面，可点击右上角语言按钮在 **简体中文 / 繁體中文 / English / 日本語** 之间自由切换。

---

## 致谢

- 上游原项目：[`mingzun09/op13-cvchg`](https://github.com/mingzun09/op13-cvchg)
- 一加官方开源内核参考：[`OnePlusOSS/android_kernel_modules_and_devicetree_oneplus_sm8850`](https://github.com/OnePlusOSS/android_kernel_modules_and_devicetree_oneplus_sm8850) 与 [`OnePlusOSS/android_kernel_common_oneplus_sm8850`](https://github.com/OnePlusOSS/android_kernel_common_oneplus_sm8850)
