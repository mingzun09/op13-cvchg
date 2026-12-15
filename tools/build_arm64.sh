#!/bin/bash
# ============================================================================
# 编译 aarch64 静态二进制（Rust 版 cvchg 统一入口）
#   bash tools/build_arm64.sh
# 依赖：rustup + target aarch64-unknown-linux-musl + gcc-aarch64-linux-gnu
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:/usr/local/bin:/usr/bin:/bin${PATH:+:$PATH}"
TARGET="${TARGET:-aarch64-unknown-linux-musl}"

cargo build --release --target "$TARGET"
BIN="target/${TARGET}/release/cvchg"
readelf -h "$BIN" | grep -q 'Machine:.*AArch64'
if readelf -l "$BIN" | grep -q INTERP; then
  echo 'error: dynamically linked executable is not supported' >&2
  exit 1
fi
mkdir -p 产物/cvchg/bin
cp -f "$BIN" 产物/cvchg/bin/cvchg
chmod 0755 产物/cvchg/bin/cvchg
echo "built 产物/cvchg/bin/cvchg ($(stat -c %s 产物/cvchg/bin/cvchg) bytes)"
