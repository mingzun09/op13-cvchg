# 更新日志（Changelog）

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
