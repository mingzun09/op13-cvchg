#!/system/bin/sh
# Boot daemon wrapper -> Rust binary `bin/cvchg service`
case "$0" in
    */*) _sdir=${0%/*} ;;
    *)   _sdir=. ;;
esac
MODDIR=$(cd "$_sdir" 2>/dev/null && pwd)
[ -n "$MODDIR" ] || MODDIR=/data/adb/modules/cvchg
export MODDIR
export LOG_DIR="$MODDIR/logs"
export CONF="$MODDIR/cvchg.conf"
exec "$MODDIR/bin/cvchg" service
