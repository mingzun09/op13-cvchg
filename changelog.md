# 更新日志（Changelog）

## v2.0.2 (versionCode 102)
- **紧急修复一加 15（Linux 6.12 / android16-6.12 GKI）`bin/cvchg.ko` 加载触发内核崩溃问题**：
  - 修复 KCFI ABI 缺失：CI 构建内核模块时显式开启 `CONFIG_CFI_ICALL_NORMALIZE_INTEGERS=y`（`-fsanitize-cfi-icall-experimental-normalize-integers`）与 `CONFIG_EXTENDED_MODVERSIONS=y`，完全对齐真机严格 KCFI 策略；
  - 修复 `struct module` 24 字节偏移错位：CI 安装 `dwarves`（`pahole`）以保留 `CONFIG_DEBUG_INFO_BTF_MODULES=y`，并通过硬性门禁校验 `this_module_size=0x640`、`init_module@0x0188`、`cleanup_module@0x05f8`（与官方 `gki/aarch64/abi.stg` 逐字节一致）；
  - 修复 `vote` 同名符号碰撞：`src/cvchg.c` 全部 8 个 kprobe 符号显式限定 `oplus_chg_v2:` 前缀，彻底避免误挂 `sched_walt:vote`。
- **新增 `insmod` 崩溃防循环熔断机制**：
  - 守护进程加载 `cvchg.ko` 前落盘并 `fsync` 哨兵文件 `logs/.ko_insmod_pending`（绑定 `cvchg.ko` 大小/时间戳与内核 `osrelease`）；若未来系统 OTA 变更内核 ABI 导致加载异常，下次开机自动降级为用户态恒压温控模式，避免循环重启。

## v2.0.1 (versionCode 101)
- **内置一加 15（Linux 6.12 / android16-6.12 GKI）预编译内核辅助模块 `bin/cvchg.ko`**：
  - 基于一加官方开源仓库 `OnePlusOSS/android_kernel_common_oneplus_sm8850`（`gki_defconfig` + `CONFIG_CFI_CLANG=y` + 官方冻结 `gki/aarch64/abi.stg` KMI-6 CRC）编译；
  - 刷入重启后自动启用全部 4 项运行期可逆内核钩子：`warm_hook`（UFCS/PPS WARM 温区 44.0→50.0°C）、`full_hook`（满充票拦截）、`ladder_hook`（阶梯末档改写，支持 `CONFIG_OPLUS_DYNAMIC_CONFIG_CHARGER=y` 偏移）与 `pdo_hook`（UFCS ADSP PDO 超时自愈）。
- **新增模块在线更新检查（`updateJson`）**：
  - `module.prop` 已接入 `updateJson`，支持 KernelSU / KernelSU-Next / SukiSU / APatch / Magisk 管理器内一键检查与更新。
- **GitHub Actions 全自动云端编译流水线**：
  - 每次发版在云端自动同时编译静态 Rust `bin/cvchg` 与 Linux 6.12 `bin/cvchg.ko` 并校验 ELF / `__versions` CRC / i18n 一致性。

## v2.0.0 (versionCode 100)
- 使用零外部依赖纯静态 Rust 二进制（`aarch64-unknown-linux-musl`）重写核心控制器、零轮询 Netlink 监听与 WebUI 后端 CLI。
- 适配一加 15（`PLK110` / `CPH2745` / `CPH2747`，SM8850，120W UFCS / 55W PPS）。
- WebUI 新增简体中文 / 繁體中文 / English / 日本語 四语切换，加固守护进程脱离会话启动与异常 Panic 自动释放投票机制。
