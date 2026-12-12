#!/system/bin/sh
SKIPUNZIP=0
_ver=$(awk -F= '$1=="version"{print $2; exit}' "$MODPATH/module.prop" 2>/dev/null | tr -d '\r ')
[ -n "$_ver" ] || _ver="cvchg"
_model=$(getprop ro.product.model 2>/dev/null | tr -d '\r')
[ -n "$_model" ] || _model="OnePlus 15"
ui_print "- 恒压充电模块 ${_ver} Rust Edition (${_model} / SM8850)"
ui_print "- 支持 UFCS(120W) / PPS(55W) 恒压控流、闭环温控、PLC 旁路让渡与多语言 WebUI"

_modpath_norm=${MODPATH%/}
if [ -n "$_modpath_norm" ] && [ "$_modpath_norm" != "/data/adb/modules/cvchg" ]; then
    if [ -f /data/adb/modules/cvchg/cvchg.conf ]; then
        ui_print "- 保留已有配置: cvchg.conf"
        cp -af /data/adb/modules/cvchg/cvchg.conf "$MODPATH/cvchg.conf"
    fi
    if [ -d /data/adb/modules/cvchg/logs ]; then
        ui_print "- 保留历史日志与充电记录: logs/"
        mkdir -p "$MODPATH/logs"
        cp -af /data/adb/modules/cvchg/logs/. "$MODPATH/logs/" 2>/dev/null
        rm -rf "$MODPATH/logs/.cvchg.lock" \
               "$MODPATH/logs/.service.lock" \
               "$MODPATH/logs/.conf.lock" \
               "$MODPATH/logs"/.*.lock.stale.* 2>/dev/null
        rm -f "$MODPATH/logs/.ht_hold" \
              "$MODPATH/logs/.thermal" \
              "$MODPATH/logs/.state" \
              "$MODPATH/logs/.shell_inject" \
              "$MODPATH/logs/.thermal.tmp."* \
              "$MODPATH/logs/.state.tmp."* 2>/dev/null
    fi
fi

set_perm_recursive "$MODPATH/bin" 0 0 0755 0755
[ -f "$MODPATH/bin/cvchg.ko" ] && set_perm "$MODPATH/bin/cvchg.ko" 0 0 0644
[ -d "$MODPATH/webroot" ] && set_perm_recursive "$MODPATH/webroot" 0 0 0755 0644
set_perm "$MODPATH/service.sh" 0 0 0755
set_perm "$MODPATH/post-fs-data.sh" 0 0 0755
[ -f "$MODPATH/uninstall.sh" ] && set_perm "$MODPATH/uninstall.sh" 0 0 0755
set_perm "$MODPATH/cvchg.conf" 0 0 0644
