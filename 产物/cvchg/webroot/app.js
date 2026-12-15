/* cvchg MIUIX WebUI frontend controller (OnePlus 15 Rust + i18n) */
(function () {
  "use strict";

  var DEFAULT_MODULE_DIR = "/data/adb/modules/cvchg";
  var POLL_MS = 2500;
  var OP_TIMEOUT_MS = 25000;
  var CSV_NAME_RE = /^cvchg-run-[0-9]{1,20}\.csv(\.gz)?$/;

  var I18N = window.CVCHG_I18N || {
    SUPPORTED: ["zh-CN"],
    LABELS: { "zh-CN": "简体中文" },
    t: function (k) { return k; },
    getLang: function () { return "zh-CN"; },
    setLang: function () { return false; },
    applyDOM: function () {},
    onChange: function () {}
  };
  function t(key, vars) { return I18N.t(key, vars); }

  function $(id) { return document.getElementById(id); }

  function onEl(id, ev, fn, opts) {
    var el = typeof id === "string" ? $(id) : id;
    if (!el) { console.warn("[bind] missing #" + id + " for " + ev); return null; }
    el.addEventListener(ev, fn, opts);
    return el;
  }

  function protoNameOf(code) {
    var s = String(code === undefined || code === null ? "" : code);
    var key = "proto." + s;
    var val = t(key);
    return val !== key ? val : (s ? ("type=" + s) : "—");
  }

  var PHASE_CLS = {
    engaged: "ok", cv_only: "ok", terminated: "ok", done_full: "ok",
    waiting_plug: "", boot_delay: "warn", hard_red: "warn", emerg: "warn",
    bus_drop: "warn", drop_latched: "warn", high_temp: "warn", bypass: "warn",
    unsupported: "offline", no_cap: "offline", failsafe: "danger",
    stopped: "offline", idle: "offline"
  };

  function phaseInfo(phase) {
    var k = "phase." + phase;
    var txt = t(k);
    return {
      text: txt !== k ? txt : (phase || t("phase.unknown")),
      cls: PHASE_CLS.hasOwnProperty(phase) ? PHASE_CLS[phase] : "offline"
    };
  }

  var CSV_SERIES_META = [
    { key: "power",   unit: "W",  color: "var(--mx-primary)", dec: 1 },
    { key: "current", unit: "mA", color: "var(--mx-curr)",    dec: 0 },
    { key: "temp",    unit: "°C", color: "var(--mx-amber)",   dec: 1 },
    { key: "soc",     unit: "%",  color: "var(--mx-soc)",     dec: 0 },
    { key: "vbat",    unit: "V",  color: "var(--mx-green)",   dec: 3 }
  ];

  // Tab 2 form fields: [confKey, inputId, labelKeyOrText, scale, defaultVal, isHv]
  var FORM_FIELDS = [
    ["THERMAL_TARGET",          "inThermalTarget",    "tune.thermalTarget", 10, 450,   false],
    ["DERATE_FLOOR_MA",         "inThermalFloor",     "tune.thermalFloor",  1,  910,   false],
    ["SHELL_TEMP_INJECT_VAL",   "inShellInjectVal",   "tune.shellVal",      10, 360,   false],
    ["ENGAGE_MAX_TEMP",         "inEngageMaxTemp",    "tune.htMax",         10, 500,   false],
    ["ENGAGE_RESUME_TEMP",      "inEngageResumeTemp", "tune.htResume",      10, 480,   false],
    ["CAP_MAX",                 "inCapMax",           "CAP_MAX",            1,  13700, false],
    ["PPS_CAP_MAX",             "inPpsCapMax",        "PPS_CAP_MAX",        1,  5000,  false],
    ["SOC_CV_ONLY",             "inSocCv",            "SOC_CV_ONLY",        1,  85,    false],
    ["VBAT_CV_ONLY",            "inVbatCv",           "VBAT_CV_ONLY",       1,  4560,  false],
    ["MAX_REENGAGE",            "inMaxReengage",      "MAX_REENGAGE",       1,  3,     false],
    ["TIMER_RESET_INTERVAL",    "inTrInterval",       "TIMER_RESET_INTERVAL", 1, 180,  false],
    ["TIMER_RESET_SOC",         "inTrSoc",            "TIMER_RESET_SOC",    1,  80,    false],
    ["TIMER_RESET_MAX",         "inTrMax",            "TIMER_RESET_MAX",    1,  8,     false],
    ["TIMER_RESET_PULSE_MS",    "inTrPulse",          "TIMER_RESET_PULSE_MS", 1, 2000, false],
    ["TIMER_RESET_VBAT_MARGIN", "inTrMargin",         "TIMER_RESET_VBAT_MARGIN", 1, 50, false],
    ["KP",                      "inKp",               "KP",                 1,  2,     false],
    ["KI",                      "inKi",               "KI",                 1,  1,     false],
    ["KD",                      "inKd",               "KD",                 1,  6,     false],
    ["TERM_CURR",               "inTermCurr",         "TERM_CURR",          1,  1100,  false],
    ["TERM_SOC",                "inTermSoc",          "TERM_SOC",           1,  100,   false],
    ["FULL_HOOK_MAX_TEMP",      "inFullHookTemp",     "FULL_HOOK_MAX_TEMP", 10, 500,   false],
    ["LADDER_MV_MARGIN",        "inLadderMargin",     "LADDER_MV_MARGIN",   1,  15,    false],
    ["RAMP_COARSE_MA",          "inRampCoarse",       "RAMP_COARSE_MA",     1,  500,   false],
    ["RAMP_COARSE_BELOW_PCT",   "inRampPct",          "RAMP_COARSE_BELOW_PCT", 1, 85,  false],
    ["TERM_COUNT",              "inTermCount",        "TERM_COUNT",         1,  3,     false],
    ["GAUGE_RATE",              "inGaugeRate",        "GAUGE_RATE",         1,  1000,  false],
    ["VOTABLE_DIV",             "inVotableDiv",       "VOTABLE_DIV",        1,  1,     false],
    ["SETPOINT",                "inSetpoint",         "SETPOINT",           1,  4560,  true],
    ["PPS_SETPOINT",            "inPpsSetpoint",      "PPS_SETPOINT",       1,  4550,  true],
    ["FV_TARGET",               "inFvTarget",         "FV_TARGET",          1,  4560,  true],
    ["WARN_ZONE",               "inWarnZone",         "WARN_ZONE",          1,  4500,  true],
    ["STOP_ZONE",               "inStopZone",         "STOP_ZONE",          1,  4530,  true],
    ["VOLT_MAX",                "inVoltMax",          "VOLT_MAX",           1,  4565,  true],
    ["HARD_RED",                "inHardRed",          "HARD_RED",           1,  4570,  true],
    ["FAILSAFE",                "inFailsafe",         "FAILSAFE",           1,  4575,  true],
    ["FAILSAFE_HOLD_TICKS",     "inFsHold",           "FAILSAFE_HOLD_TICKS", 1, 3,     true],
    ["FAILSAFE_RECOVER_MV",     "inFsRecover",        "FAILSAFE_RECOVER_MV", 1, 4200,  true]
  ];

  var NOTE_EVENT_KEYS = [
    "BUS_DROP", "HARD_RED", "EMERG", "FAILSAFE_HOLD", "FAILSAFE_RECOVER", "FAILSAFE",
    "CV_ONLY", "TIMER_START", "TIMER_DONE", "TIMER_RESET", "PROTO_LOST",
    "LADDER_DEAD", "LADDER_NOHOOK", "DONE_FULL_RESUME", "REENGAGE", "RE-ENGAGE",
    "HIGH_TEMP_RELEASE", "HIGH_TEMP_HOLD", "HIGH_TEMP_RESUME",
    "TERMINATE", "ENGAGE", "PLC_BYPASS", "PLC_RESUME"
  ];

  var state = {
    tab: "overview",
    status: null,
    formBaseline: null,
    dirty: false,
    hvUnlocked: false,
    logFilter: "all",
    rawLogs: "",
    csvLoaded: false,
    csvLoading: false,
    csvPoints: [],
    csvDetail: null,
    csvSeries: { power: true, current: true, temp: true, soc: false, vbat: false },
    csvScrubIdx: null,
    busy: false
  };

  var csvDetailPlot = null;
  var scrubX = 0, scrubPending = false;
  var csvScrubbing = false;
  var csvScrubEls = null;
  var csvReadoutEls = null;
  var csvSheetBusy = false;
  var csvSheetTimer = null;
  var langSheetBusy = false;
  var langSheetTimer = null;

  var moduleDir = resolveModuleDir();
  var cbSeq = 0;
  var toastTimer = null;
  var polling = false;
  var statusGen = 0;
  var mutationGen = 0;
  var csvLoadGen = 0;
  var mutationQueue = Promise.resolve();
  var modalCallback = null;
  var lastNoticeKey = null;
  var lastCsvListKey = null;
  var lastNodeLines = null;
  var lastDiagLines = null;

  function dSvgRect(svg) { try { return svg.getBoundingClientRect(); } catch (e) { return { left: 0, width: 0 }; } }

  function hasKsu() {
    return !!(window.ksu && typeof window.ksu.exec === "function");
  }

  function isSafeDir(dir) {
    return typeof dir === "string" && dir.length > 0 && dir.length <= 200 &&
      dir.charAt(0) === "/" && dir.indexOf("..") < 0 && /^\/[A-Za-z0-9_.\/-]+$/.test(dir);
  }

  function isValidCsvName(name) {
    return typeof name === "string" && CSV_NAME_RE.test(name);
  }

  function resolveModuleDir() {
    var dir = "";
    try {
      if (window.ksu && typeof window.ksu.moduleInfo === "function") {
        var info = window.ksu.moduleInfo();
        if (info && typeof info === "object") {
          dir = info.moduleDir || info.dir || info.path || "";
        } else if (typeof info === "string") {
          var m = info.match(/"moduleDir"\s*:\s*"([^"]+)"/);
          if (m) dir = m[1];
        }
      }
    } catch (e) { dir = ""; }
    dir = String(dir || "").replace(/\/+$/, "");
    return isSafeDir(dir) ? dir : DEFAULT_MODULE_DIR;
  }

  function execAsync(cmd, timeoutMs) {
    timeoutMs = timeoutMs || OP_TIMEOUT_MS;
    return new Promise(function (resolve) {
      if (!hasKsu()) {
        resolve({ code: -1, out: "", err: "no_ksu" });
        return;
      }
      var name = "__cvchg_cb_" + (++cbSeq) + "_" + Date.now();
      var done = false;
      var timer = setTimeout(function () { finish(-2, "", "timeout"); }, timeoutMs);

      function finish(code, out, err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[name]; } catch (e) { window[name] = undefined; }
        var numCode = (code === null || code === undefined || code === "") ? -1 : Number(code);
        if (!isFinite(numCode)) numCode = -1;
        resolve({
          code: numCode,
          out: out == null ? "" : String(out),
          err: err == null ? "" : String(err)
        });
      }

      window[name] = function (a, b, c) {
        if (a && typeof a === "object") finish(a.errno, a.stdout, a.stderr);
        else finish(a, b, c);
      };

      function handlePromiseOrValue(ret) {
        if (ret && typeof ret.then === "function") {
          ret.then(function (r) {
            if (r && typeof r === "object") finish(r.errno, r.stdout, r.stderr);
            else finish(0, r == null ? "" : String(r), "");
          })["catch"](function (e) { finish(-1, "", String(e)); });
          return true;
        }
        return false;
      }

      try {
        var r3 = window.ksu.exec(cmd, "{}", name);
        handlePromiseOrValue(r3);
      } catch (e3) {
        try {
          var r2 = window.ksu.exec(cmd, name);
          handlePromiseOrValue(r2);
        } catch (e2) {
          try {
            var r1 = window.ksu.exec(cmd);
            if (!handlePromiseOrValue(r1)) {
              finish(0, String(r1 == null ? "" : r1), "");
            }
          } catch (e1) {
            finish(-1, "", String((e1 && e1.message) || e1));
          }
        }
      }
    });
  }

  // Invoke native Rust CLI directly (falls back cleanly if only webui.sh is invoked externally)
  function sh(args) {
    return "MODDIR=" + moduleDir + " " + moduleDir + "/bin/cvchg webui " + args;
  }

  function enqueueMutation(fn) {
    var next = mutationQueue.then(fn, fn).then(undefined, function (err) {
      console.error("[mutation]", err);
    });
    mutationQueue = next;
    return next;
  }

  function parseKV(text) {
    var out = {};
    var bodySplit = String(text || "").split(/\r?\n---BEGIN---(?:\r?\n|$)/);
    var head = bodySplit[0];
    var lines = head.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var eq = line.indexOf("=");
      if (eq <= 0) continue;
      var k = line.slice(0, eq).trim();
      if (!/^[A-Z][A-Z0-9_]*$/.test(k)) continue;
      out[k] = line.slice(eq + 1).trim();
    }
    if (bodySplit.length > 1) out._BODY = bodySplit.slice(1).join("\n---BEGIN---\n");
    return out;
  }

  function isCmdOk(res, kv) {
    return !!(res && res.code === 0 && kv && kv.RESULT === "ok");
  }

  function num(v, fallback) {
    if (v === "" || v === null || v === undefined) return fallback !== undefined ? fallback : 0;
    var n = Number(v);
    return isFinite(n) ? n : (fallback !== undefined ? fallback : 0);
  }

  function valOr(v, fallback) {
    return (v !== undefined && v !== null && v !== "") ? v : fallback;
  }

  function fieldLabel(keyOrLiteral) {
    if (keyOrLiteral.indexOf(".") > 0) return t(keyOrLiteral);
    return keyOrLiteral;
  }

  function readNumInput(id, labelKey, scale) {
    var el = $(id);
    if (!el) return null;
    var label = fieldLabel(labelKey);
    var raw = String(el.value || "").trim();
    if (!raw) {
      toast(t("toast.numEmpty", { label: label }));
      return null;
    }
    var n = Number(raw);
    if (!isFinite(n)) {
      toast(t("toast.numInvalid", { label: label }));
      return null;
    }
    var mn = el.min !== "" ? Number(el.min) : NaN;
    var mx = el.max !== "" ? Number(el.max) : NaN;
    if (isFinite(mn) && n < mn) {
      toast(t("toast.numMin", { label: label, min: el.min }));
      try { el.focus(); } catch (e) {}
      return null;
    }
    if (isFinite(mx) && n > mx) {
      toast(t("toast.numMax", { label: label, max: el.max }));
      try { el.focus(); } catch (e) {}
      return null;
    }
    var val = Math.round(n * (scale || 1));
    if (!isFinite(val) || val < 0 || val > 1e9) {
      toast(t("toast.numRange", { label: label }));
      return null;
    }
    return val;
  }

  function setBusy(on) {
    state.busy = !!on;
    var bar = $("busyBar");
    if (bar) bar.hidden = !on;
  }

  function toast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2800);
  }

  function syncScrollLock() {
    var bd = $("csvModalBackdrop");
    var mb = $("modalBackdrop");
    var shLayer = $("csvSheet");
    var lgLayer = $("langSheet");
    var anyOpen = (bd && !bd.hidden) || (mb && !mb.hidden) || (shLayer && !shLayer.hidden) || (lgLayer && !lgLayer.hidden);
    document.documentElement.classList.toggle("modal-open", !!anyOpen);
    document.body.classList.toggle("modal-open", !!anyOpen);
  }

  document.addEventListener("touchmove", function (e) {
    var bd = $("csvModalBackdrop");
    var mb = $("modalBackdrop");
    var shLayer = $("csvSheet");
    var lgLayer = $("langSheet");
    var open = (bd && !bd.hidden) || (mb && !mb.hidden) || (shLayer && !shLayer.hidden) || (lgLayer && !lgLayer.hidden);
    if (!open) return;
    var csvSheetEl = bd && !bd.hidden ? bd.querySelector(".csv-modal-sheet") : null;
    var dlgEl = mb && !mb.hidden ? mb.querySelector(".miuix-dialog") : null;
    var pickSheetEl = shLayer && !shLayer.hidden ? shLayer.querySelector(".mx-sheet") : null;
    var langSheetEl = lgLayer && !lgLayer.hidden ? lgLayer.querySelector(".mx-sheet") : null;
    var target = e.target;
    var inside = (csvSheetEl && csvSheetEl.contains(target)) ||
      (dlgEl && dlgEl.contains(target)) ||
      (pickSheetEl && pickSheetEl.contains(target)) ||
      (langSheetEl && langSheetEl.contains(target));
    if (!inside && e.cancelable) e.preventDefault();
  }, { passive: false });

  function openModal(title, body, onConfirm) {
    $("modalTitle").textContent = title;
    $("modalBody").textContent = body;
    modalCallback = onConfirm || null;
    $("modalBackdrop").hidden = false;
    syncScrollLock();
  }

  function closeModal() {
    $("modalBackdrop").hidden = true;
    modalCallback = null;
    syncScrollLock();
  }

  function setSwitch(id, on) {
    var el = $(id);
    if (!el) return;
    el.classList.toggle("on", !!on);
    el.setAttribute("aria-checked", on ? "true" : "false");
  }

  function formatCmdError(res, kv, fallbackMsg) {
    var code = (kv && (kv.CODE || kv.ERR)) || (res && res.err) || "";
    var errKey = "err." + code;
    var translated = code ? t(errKey) : "";
    var base = (code && translated !== errKey)
      ? translated
      : (fallbackMsg + (code ? (": " + code) : (res && res.code !== 0 ? (" (exit=" + res.code + ")") : "")));
    if (kv && kv.DETAIL) return base + " (" + kv.DETAIL + ")";
    return base;
  }

  function syncFsRecoverMax(warnMv) {
    var fsEl = $("inFsRecover");
    if (!fsEl) return;
    var w = num(warnMv, 4500);
    if (w < 4200 || w > 4580) w = 4500;
    fsEl.max = String(w);
  }

  function updateProtoRowNodeState(pillId, enabled, disActive, disVal, isHt) {
    var el = $(pillId);
    if (!el) return;
    var forcedOff = (disActive === "1" && disVal === "1");
    el.className = "node-pill";
    if (forcedOff) {
      el.classList.add("warn");
      el.textContent = enabled ? t("pill.nodeForcedPending") : t("pill.nodeDisabled");
    } else if (!enabled && isHt) {
      el.classList.add("warn");
      el.textContent = t("pill.nodeHtDefer");
    } else if (!enabled) {
      el.classList.add("offline");
      el.textContent = t("pill.nodeEnabledPending");
    } else {
      el.classList.add("ok");
      el.textContent = t("pill.nodeAllowed");
    }
  }

  function updateHookNodePill(pillId, cfgOn, kernelOn, hookLoaded, isHt) {
    var el = $(pillId);
    if (!el) return;
    el.className = "node-pill";
    if (!hookLoaded) {
      el.classList.add("offline");
      el.textContent = t("pill.koUnloaded");
    } else if (kernelOn) {
      if (cfgOn) {
        el.classList.add("ok");
        el.textContent = t("pill.koActive");
      } else {
        el.classList.add("warn");
        el.textContent = t("pill.koPendingOff");
      }
    } else if (cfgOn && isHt) {
      el.classList.add("warn");
      el.textContent = t("pill.koHtPaused");
    } else if (cfgOn) {
      el.classList.add("offline");
      el.textContent = t("pill.koPendingOn");
    } else {
      el.classList.add("offline");
      el.textContent = t("pill.disabled");
    }
  }

  function addNotice(kind, text) {
    var host = $("notices");
    if (!host) return;
    var box = document.createElement("div");
    box.className = "notice " + kind;
    var ico = document.createElement("div");
    ico.className = "notice-ico";
    var sp = document.createElement("span");
    sp.textContent = kind === "ok" ? "✓" : (kind === "danger" ? "!" : "i");
    ico.appendChild(sp);
    var msg = document.createElement("div");
    msg.textContent = text;
    box.appendChild(ico);
    box.appendChild(msg);
    host.appendChild(box);
  }

  function parseFullStat(d) {
    var p = String((d && d.FULL_STAT) || "").trim().split(/\s+/);
    return {
      seen: p.length >= 1 ? num(p[0], 0) : 0,
      blocked: p.length >= 2 ? num(p[1], 0) : 0,
      kprobeOk: p.length >= 3 ? p[2] !== "0" : true
    };
  }
  function fullBlocked(d) { return String(parseFullStat(d).blocked); }

  function parseWarmStat(d) {
    var p = String((d && d.WARM_STAT) || "").trim().split(/\s+/);
    if (p.length < 11) {
      return { valid: false, uOk: false, uCap: false, uAct: false, uOrig: 0, pOk: false, pCap: false, pAct: false, pOrig: 0, calls: 0, patched: 0, skipped: 0 };
    }
    return {
      valid: true,
      uOk: p[0] === "1", uCap: p[1] === "1", uAct: p[2] === "1", uOrig: num(p[3], 0),
      pOk: p[4] === "1", pCap: p[5] === "1", pAct: p[6] === "1", pOrig: num(p[7], 0),
      calls: num(p[8], 0), patched: num(p[9], 0), skipped: num(p[10], 0)
    };
  }

  // pdo_stat = "ok err_off ready_rn ready_imm online_off has_exit hits recovered skipped"
  function parsePdoStat(d) {
    var p = String((d && d.PDO_STAT) || "").trim().split(/\s+/);
    if (p.length < 9) {
      return { valid: false, ok: false, hits: 0, recovered: 0, skipped: 0 };
    }
    return {
      valid: true,
      ok: p[0] === "1",
      hits: num(p[6], 0),
      recovered: num(p[7], 0),
      skipped: num(p[8], 0)
    };
  }

  function updateWarmNodePill(pillId, d, isHt) {
    var el = $(pillId);
    if (!el) return;
    el.className = "node-pill";
    if (!d || d.HOOK_LOADED !== "1") {
      el.classList.add("offline");
      el.textContent = t("pill.koUnloaded");
      return;
    }
    var ws = parseWarmStat(d);
    if (ws.valid && !ws.uOk && !ws.pOk) {
      el.classList.add("warn");
      el.textContent = t("pill.probeMissing");
    } else if (d.WARM_HOOK === "1") {
      el.classList.add("ok");
      el.textContent = (ws.uAct || ws.pAct) ? t("pill.warmRaised") : t("pill.warmWaiting");
    } else if (isHt) {
      el.classList.add("warn");
      el.textContent = t("pill.warmHtRestored");
    } else {
      el.classList.add("offline");
      el.textContent = t("pill.warmAuto");
    }
  }

  function renderKvTwoLine(el, mainText, subText) {
    if (!el) return;
    el.textContent = "";
    el.appendChild(document.createTextNode(mainText || "—"));
    if (subText) {
      var sub = document.createElement("small");
      sub.className = "kv-sub";
      sub.textContent = subText;
      el.appendChild(sub);
    }
  }

  function ladderStateText(d, compact) {
    if (!d || d.HOOK_LOADED !== "1") return compact ? t("state.unloaded") : t("pill.koUnloaded");
    var p = ((d.PUC_STAT) || "").split(/\s+/);
    if (p.length >= 8) {
      if (p[3] === "1") return compact ? t("state.poisonCompact") : t("state.poisonFull");
      if (p[2] === "0") return compact ? t("state.unregistered") : t("state.unregisteredAnchor");
    }
    if (d.LADDER_HOOK === "1") return compact ? t("state.activeCompact") : t("pill.koActive");
    if (d.CFG_LADDER_HOOK_ENABLE !== "0") return compact ? t("pill.koPendingOn") : t("state.cfgPending");
    return t("pill.disabled");
  }

  function renderNotices(d) {
    var hasK = hasKsu();
    var isHt = d.CTL_PHASE === "high_temp" || d.HT_HOLD === "1";
    var isBypass = d.CTL_PHASE === "bypass" || d.PLC_BYPASS === "1";
    var key = [
      I18N.getLang(),
      hasK ? 1 : 0,
      d.MOD_DISABLED || "",
      d.HOOK_LOADED || "",
      d.LADDER_HOOK || "",
      d.FULL_HOOK || "",
      d.WARM_HOOK || "",
      d.CFG_FULL_HOOK_ENABLE || "",
      d.CFG_LADDER_HOOK_ENABLE || "",
      d.CTL_PHASE || "",
      d.HT_HOLD || "",
      d.PLC_BYPASS || "",
      d.ZW_PID || "",
      d.CFG_UFCS_ENABLE || "",
      d.CFG_VOOC_ENABLE || "",
      d.CFG_PPS_ENABLE || "",
      d.WIRED_ONLINE || "",
      d.CHARGE_TYPE || "",
      d.CFG_THERMAL_TARGET || "",
      d.CFG_ENGAGE_MAX_TEMP || "",
      d.CFG_ENGAGE_RESUME_TEMP || "",
      d.CFG_FAILSAFE_RECOVER_MV || "",
      d._READ_ERR || ""
    ].join("|");
    if (key === lastNoticeKey) return;
    lastNoticeKey = key;

    var host = $("notices");
    host.textContent = "";
    if (!hasK) {
      addNotice("warn", t("notice.noKsu"));
      return;
    }
    if (d._READ_ERR) {
      addNotice("danger", t("notice.readFailDetail", { detail: d._READ_ERR }));
      return;
    }
    if (d.MOD_DISABLED === "1") {
      addNotice("warn", t("notice.modDisabled"));
    }
    var fastProtoOn = d.CFG_UFCS_ENABLE === "1" || d.CFG_PPS_ENABLE === "1";
    if (!isHt && fastProtoOn) {
      if (d.HOOK_LOADED !== "1") {
        addNotice("warn", t("notice.koMissing"));
      } else if (d.CFG_FULL_HOOK_ENABLE !== "1") {
        addNotice("warn", t("notice.fullHookOff"));
      }
    }
    if (isHt) {
      var mxT = (num(d.CFG_ENGAGE_MAX_TEMP, 500) / 10).toFixed(1);
      var rsT = (num(d.CFG_ENGAGE_RESUME_TEMP, 480) / 10).toFixed(1);
      addNotice("warn", t("notice.highTemp", { max: mxT, res: rsT }));
    }
    if (isBypass) {
      addNotice("warn", t("notice.bypass"));
    }
    if (d.CTL_PHASE === "failsafe") {
      var recMv = num(d.CFG_FAILSAFE_RECOVER_MV, 4200);
      addNotice("danger", t("notice.failsafe", { mv: recMv }));
    }
    var protoConflict = d.WIRED_ONLINE === "1" && (
      (d.CHARGE_TYPE === "15" && d.CFG_UFCS_ENABLE === "0") ||
      (d.CHARGE_TYPE === "14" && d.CFG_VOOC_ENABLE === "0") ||
      (d.CHARGE_TYPE === "8"  && d.CFG_PPS_ENABLE === "0")
    );
    if (protoConflict) {
      var curProtoName = protoNameOf(d.CHARGE_TYPE);
      addNotice("warn", t(isHt ? "notice.protoConflictHt" : "notice.protoConflict", { proto: curProtoName }));
    }
  }

  function renderStatus(d) {
    if (!d) return;
    d.CFG_UFCS_ENABLE = d.CFG_UFCS_ENABLE === "0" ? "0" : "1";
    d.CFG_VOOC_ENABLE = d.CFG_VOOC_ENABLE === "0" ? "0" : "1";
    d.CFG_PPS_ENABLE  = d.CFG_PPS_ENABLE  === "0" ? "0" : "1";
    d.CFG_FULL_HOOK_ENABLE   = d.CFG_FULL_HOOK_ENABLE   === "1" ? "1" : "0";
    d.CFG_LADDER_HOOK_ENABLE = d.CFG_LADDER_HOOK_ENABLE === "0" ? "0" : "1";
    d.CFG_SHELL_TEMP_INJECT  = d.CFG_SHELL_TEMP_INJECT  === "1" ? "1" : "0";
    d.CFG_BYPASS_FORCE_BUCK  = d.CFG_BYPASS_FORCE_BUCK  === "1" ? "1" : "0";
    var isHt = d.CTL_PHASE === "high_temp" || d.HT_HOLD === "1";
    var isBypass = d.CTL_PHASE === "bypass" || d.PLC_BYPASS === "1";

    state.status = d;
    if ($("modelText") && d.DEVICE_MODEL) $("modelText").textContent = d.DEVICE_MODEL;
    $("verText").textContent = d.MOD_VERSION || "—";

    var ph = phaseInfo(d.CTL_PHASE);
    var pill = $("phasePill");
    pill.className = "status-pill " + (ph.cls || "");
    $("phaseText").textContent = ph.text;

    renderNotices(d);

    var rawIbat = num(d.IBAT_MA, 0);
    var packMw = num(d.PACK_MW, 0);
    var isDischarging = rawIbat > 0 && packMw > 0;
    var pwrW = (isDischarging && packMw >= 50 ? "-" : "") + (packMw / 1000).toFixed(1);
    $("heroPower").textContent = pwrW;
    $("heroKicker").textContent = d.WIRED_ONLINE === "1"
      ? (isDischarging ? t("hero.kickerDischarging") : t("hero.kicker"))
      : (isDischarging ? t("hero.kickerUnpluggedDischarging") : t("hero.kickerUnplugged"));

    var protoName = protoNameOf(d.CHARGE_TYPE);
    $("protoChip").textContent = t("hero.protoPrefix", { name: protoName });
    $("socChip").textContent = t("hero.socPrefix", { val: d.BATT_SOC || "—" });

    var hookLoaded0 = d.HOOK_LOADED === "1";
    if (!hookLoaded0) {
      $("hookChip").textContent = t("hero.hookUnloaded");
    } else if (isHt) {
      $("hookChip").textContent = t("hero.hookHt");
    } else if (isBypass) {
      $("hookChip").textContent = t("hero.hookBypass");
    } else {
      var activeHooks = [];
      if (d.WARM_HOOK === "1") activeHooks.push("WARM");
      if (d.LADDER_HOOK === "1") activeHooks.push(t("hero.hookLadder"));
      if (d.FULL_HOOK === "1") activeHooks.push(t("hero.hookFull", { n: fullBlocked(d) }));
      if (d.PDO_HOOK === "1") activeHooks.push(t("hero.hookPdo"));
      if (activeHooks.length === 1 && d.WARM_HOOK === "1") {
        $("hookChip").textContent = "WARM 50°C";
      } else if (activeHooks.length > 0) {
        $("hookChip").textContent = t("hero.hookPrefix", { val: activeHooks.join("·") });
      } else if (d.CFG_FULL_HOOK_ENABLE === "1" || d.CFG_LADDER_HOOK_ENABLE === "1") {
        $("hookChip").textContent = t("hero.hookPending");
      } else {
        $("hookChip").textContent = t("hero.hookAutoIdle");
      }
    }

    var uiSoc = Math.max(0, Math.min(100, num(d.UI_SOC, 0)));
    $("socRing").style.setProperty("--soc", String(uiSoc));
    $("socRingVal").textContent = d.UI_SOC || "—";

    $("vbatVal").textContent = d.VBAT_MV || "—";
    $("ibatVal").textContent = d.IBAT_MA || "—";
    var bt = (num(d.BATT_TEMP, 0) / 10).toFixed(1);
    var st = (num(d.SHELL_TEMP, 0) / 10).toFixed(1);
    $("tempVal").textContent = bt + " / " + st;
    var adpW = (num(d.ADAPTER_POWER, 0) / 1000).toFixed(1);
    $("vbusVal").textContent = d.VBUS_MV || "—";
    $("vbusUnit").textContent = "mV · " + adpW + "W";

    var hasDynCeil = d.DYN_CEILING && num(d.DYN_CEILING, 0) > 0;
    var effCeil = hasDynCeil ? d.DYN_CEILING : "—";
    $("capVal").textContent = (d.DYN_CAP || "0") + " / " + effCeil;
    var trText = (d.TIMER_COUNT || "0") + "/" + valOr(d.CFG_TIMER_RESET_MAX, 8);
    $("targetVal").textContent = d.LAST_TARGET_MA || "0";
    $("targetUnit").textContent = "mA · TR " + trText;

    $("curveCeilBadge").textContent = t("thermal.badge", { val: hasDynCeil ? (effCeil + " mA") : "—" });
    if ($("thermalTemp")) $("thermalTemp").textContent = bt;
    if ($("thermalTargetVal")) $("thermalTargetVal").textContent = (num(d.CFG_THERMAL_TARGET, 450) / 10).toFixed(1);
    if ($("thermalCeil")) $("thermalCeil").textContent = effCeil;
    var thermalActive = hasDynCeil || d.CTL_PHASE === "engaged" || d.CTL_PHASE === "cv_only" || d.CTL_PHASE === "hard_red" || d.CTL_PHASE === "emerg";
    var hasThermalPred = d.THERMAL_PRED !== undefined && d.THERMAL_PRED !== "" && isFinite(Number(d.THERMAL_PRED)) && (thermalActive || num(d.THERMAL_PRED, 0) !== 0);
    if ($("thermalPred")) $("thermalPred").textContent = hasThermalPred ? (num(d.THERMAL_PRED, 0) / 10).toFixed(1) : "—";

    // Tab 2 switches
    var ufcsOn = d.CFG_UFCS_ENABLE === "1";
    var voocOn = d.CFG_VOOC_ENABLE === "1";
    var ppsOn  = d.CFG_PPS_ENABLE === "1";
    setSwitch("ufcsSwitch", ufcsOn);
    setSwitch("voocSwitch", voocOn);
    setSwitch("ppsSwitch", ppsOn);
    setSwitch("timerResetSwitch", d.CFG_TIMER_RESET_ENABLE === "1");

    var shInjOn = d.CFG_SHELL_TEMP_INJECT === "1";
    var shNodeOk = d.SHELL_INJECT_NODE_OK !== "0";
    setSwitch("shellInjectSwitch", shInjOn);
    if ($("shellInjectSwitch")) $("shellInjectSwitch").disabled = !shNodeOk;
    if ($("shellInjectPill")) {
      var shEl = $("shellInjectPill");
      shEl.className = "node-pill";
      if (!shNodeOk) {
        shEl.classList.add("offline");
        shEl.textContent = t("pill.nodeUnavailable");
      } else if (d.SHELL_INJECT_ACTIVE === "1") {
        shEl.classList.add("ok");
        shEl.textContent = t("pill.injecting", { t: (num(d.CFG_SHELL_TEMP_INJECT_VAL, 360) / 10).toFixed(1) });
      } else if (shInjOn && isHt) {
        shEl.classList.add("warn");
        shEl.textContent = t("pill.htRestored");
      } else if (shInjOn && isBypass) {
        shEl.classList.add("warn");
        shEl.textContent = t("pill.bypassRestored");
      } else if (shInjOn) {
        shEl.classList.add("offline");
        shEl.textContent = t("pill.pendingPlug");
      } else {
        shEl.classList.add("offline");
        shEl.textContent = t("pill.disabled");
      }
    }

    var bbOn = d.CFG_BYPASS_FORCE_BUCK === "1";
    var bbNodeOk = d.PLC_FORCE_BUCK_NODE_OK !== "0";
    setSwitch("bypassBuckSwitch", bbOn);
    if ($("bypassBuckSwitch")) $("bypassBuckSwitch").disabled = !bbNodeOk;
    if ($("bypassBuckPill")) {
      var bbEl = $("bypassBuckPill");
      bbEl.className = "node-pill";
      if (!bbNodeOk) {
        bbEl.classList.add("offline");
        bbEl.textContent = t("pill.nodeUnavailable");
      } else if (d.PLC_FORCE_BUCK_ACTIVE === "1") {
        bbEl.classList.add("ok");
        bbEl.textContent = isBypass ? t("pill.buckActive") : t("pill.kernelReady");
      } else if (bbOn && isHt) {
        bbEl.classList.add("warn");
        bbEl.textContent = t("pill.htRestored");
      } else if (bbOn) {
        bbEl.classList.add("offline");
        bbEl.textContent = t("pill.pendingSvc");
      } else {
        bbEl.classList.add("offline");
        bbEl.textContent = t("pill.disabled");
      }
    }

    $("ufcsSwitch").disabled = false;
    $("voocSwitch").disabled = false;
    $("ppsSwitch").disabled = false;
    updateProtoRowNodeState("ufcsNodePill", ufcsOn, d.UFCS_DIS_ACTIVE, d.UFCS_DIS_VAL, isHt);
    updateProtoRowNodeState("voocNodePill", voocOn, d.VOOC_DIS_ACTIVE, d.VOOC_DIS_VAL, isHt);
    updateProtoRowNodeState("ppsNodePill",  ppsOn,  d.PPS_DIS_ACTIVE,  d.PPS_DIS_VAL,  isHt);

    var hookLoaded = d.HOOK_LOADED === "1";
    var cfgLadderOn = d.CFG_LADDER_HOOK_ENABLE === "1";
    var cfgFullOn   = d.CFG_FULL_HOOK_ENABLE === "1";
    setSwitch("ladderSwitch", cfgLadderOn);
    setSwitch("fullHookSwitch", cfgFullOn);
    $("ladderSwitch").disabled = !hookLoaded;
    $("fullHookSwitch").disabled = !hookLoaded;
    if ($("ladderResetBtn")) $("ladderResetBtn").disabled = !hookLoaded;
    updateHookNodePill("ladderNodePill", cfgLadderOn, d.LADDER_HOOK === "1", hookLoaded, isHt);
    updateHookNodePill("fullHookNodePill", cfgFullOn, d.FULL_HOOK === "1", hookLoaded, isHt);
    updateWarmNodePill("warmNodePill", d, isHt);
    if ($("ladderResetHint")) $("ladderResetHint").textContent = ladderStateText(d, false);

    // Tab 1 service summary
    var svcUp = num(d.SVC_PID, 0) > 0;
    var zwUp = num(d.ZW_PID, 0) > 0;
    var cwUp = num(d.CW_PID, 0) > 0;
    $("svcSummary").textContent =
      (svcUp ? t("svc.up") : t("svc.down")) + " · " +
      (zwUp ? t("svc.ctlActive") : (cwUp ? t("svc.ctlWait") : t("svc.ctlIdle")));

    var clearBtn = $("clearNodesBtn");
    var clearHint = $("clearNodesHint");
    if (clearBtn) {
      clearBtn.disabled = zwUp;
      clearBtn.title = zwUp ? t("svc.clearNodesHint") : "";
    }
    if (clearHint) clearHint.hidden = !zwUp;

    // Tab 3 diagnostics
    $("pidSvc").textContent = svcUp ? d.SVC_PID : t("diag.notRunning");
    $("pidZw").textContent = zwUp ? d.ZW_PID : t("diag.notRunning");
    $("pidCw").textContent = cwUp ? d.CW_PID : t("diag.idle");

    var soh = String(d.BATT_SOH || "").trim();
    var hasRm = d.BATT_RM !== undefined && d.BATT_RM !== "" && isFinite(Number(d.BATT_RM)) && Number(d.BATT_RM) >= 0;
    var rm = hasRm ? Math.round(Number(d.BATT_RM)) : -1;
    var fcc = num(d.BATT_FCC, 0);
    var capText = fcc > 0 ? (rm >= 0 ? (rm + " / " + fcc + " mAh") : (fcc + " mAh")) : "";
    if (soh && soh !== "0") {
      renderKvTwoLine($("battSoh"), soh + "%", capText);
    } else {
      renderKvTwoLine($("battSoh"), capText || "—", "");
    }

    var ws = parseWarmStat(d);
    if (!hookLoaded) {
      renderKvTwoLine($("warmState"), t("state.unloaded"), "");
    } else if (ws.valid && !ws.uOk && !ws.pOk) {
      renderKvTwoLine($("warmState"), t("pill.probeMissing"), t("state.seeDmesg"));
    } else if (d.WARM_HOOK === "1") {
      var wMain = (ws.uAct || ws.pAct) ? t("state.warmActive") : t("state.warmArmed");
      var wSub = "";
      if (ws.uAct && ws.pAct) {
        wSub = t("state.warmSubBoth", { n: ws.patched });
      } else if (ws.uAct) {
        wSub = t("state.warmSubOne", {
          proto: "UFCS",
          orig: ws.uOrig > 0 ? t("state.warmOrigInline", { t: (ws.uOrig / 10).toFixed(1) }) : "",
          n: ws.patched
        });
      } else if (ws.pAct) {
        wSub = t("state.warmSubOne", {
          proto: "PPS",
          orig: ws.pOrig > 0 ? t("state.warmOrigInline", { t: (ws.pOrig / 10).toFixed(1) }) : "",
          n: ws.patched
        });
      } else {
        wSub = t("state.readyProto", { proto: (ws.uOk && ws.pOk ? "UFCS/PPS" : (ws.uOk ? "UFCS" : "PPS")) });
      }
      renderKvTwoLine($("warmState"), wMain, wSub);
    } else {
      var wIdleMain = isHt ? t("state.warmHtStock") : t("state.warmIdleStock");
      var origT = ws.uOrig || ws.pOrig;
      var wIdleSub = origT > 0
        ? t("state.warmOrig", { t: (origT / 10).toFixed(1), n: ws.patched })
        : ((ws.uOk && ws.pOk ? t("state.readyProto", { proto: "UFCS/PPS" }) : (ws.uOk ? t("state.readyProto", { proto: "UFCS" }) : (ws.pOk ? t("state.readyProto", { proto: "PPS" }) : t("state.ready")))) + (ws.patched > 0 ? t("state.patchedN", { n: ws.patched }) : ""));
      renderKvTwoLine($("warmState"), wIdleMain, wIdleSub);
    }

    var fs = parseFullStat(d);
    if (!hookLoaded) {
      renderKvTwoLine($("fullHookState"), t("state.unloaded"), "");
    } else if (!fs.kprobeOk) {
      renderKvTwoLine($("fullHookState"), t("state.unregistered"), "");
    } else {
      var fMain = d.FULL_HOOK === "1" ? t("state.activeCompact") : (isHt ? t("pill.koHtPaused") : (cfgFullOn ? t("pill.koPendingOn") : t("pill.disabled")));
      renderKvTwoLine($("fullHookState"), fMain, t("state.blockedN", { n: fs.blocked }));
    }

    renderKvTwoLine(
      $("ladderState"),
      ladderStateText(d, true),
      hookLoaded ? t("state.ladderSub", { p: d.PUC_PATCHED || "0", s: d.PUC_SKIPPED || "0" }) : ""
    );

    if ($("pdoState")) {
      var pds = parsePdoStat(d);
      if (!hookLoaded) {
        renderKvTwoLine($("pdoState"), t("state.unloaded"), "");
      } else if (pds.valid && !pds.ok) {
        renderKvTwoLine($("pdoState"), t("state.unregistered"), t("state.seeDmesg"));
      } else {
        var pMain = d.PDO_HOOK === "1" ? t("state.activeCompact") : (isHt ? t("pill.koHtPaused") : t("pill.koPendingOn"));
        renderKvTwoLine($("pdoState"), pMain, t("state.pdoSub", { h: pds.hits, r: pds.recovered }));
      }
    }

    var dropCnt = num(d.DROP_COUNT, 0);
    var maxRe = num(d.CFG_MAX_REENGAGE, 3);
    var dropSub = d.CTL_PHASE === "drop_latched" ? t("state.dropLatched")
      : (d.CTL_PHASE === "bus_drop" ? t("state.dropReleasing")
      : (dropCnt > 0 ? t("state.dropTriggered") : (zwUp ? t("state.dropNormal") : t("state.standby"))));
    renderKvTwoLine($("dropState"), t("state.dropCount", { c: dropCnt, m: maxRe }), dropSub);

    if (state.tab === "overview" && !state.csvLoaded && !state.csvLoading) {
      triggerLoadDiag(true);
    }

    var activeEl = document.activeElement;
    var editingTuning = !!(activeEl && activeEl.tagName === "INPUT" && $("tab-tuning") && $("tab-tuning").contains(activeEl));
    if (!state.dirty && !editingTuning) {
      fillTuningForm(d);
    }
  }

  function formatFieldValue(intVal, scale) {
    return scale === 10 ? (intVal / 10).toFixed(1) : String(intVal);
  }

  function fillTuningForm(d) {
    var baseline = {};
    for (var i = 0; i < FORM_FIELDS.length; i++) {
      var f = FORM_FIELDS[i];
      var confKey = f[0], inputId = f[1], scale = f[3], defVal = f[4];
      var intVal = Math.round(num(d["CFG_" + confKey], defVal));
      baseline[confKey] = intVal;
      var el = $(inputId);
      if (el) el.value = formatFieldValue(intVal, scale);
    }
    state.formBaseline = baseline;
    syncFsRecoverMax(baseline.WARN_ZONE);
    setDirty(false);
  }

  function restoreAllFieldsFromBaseline() {
    var base = state.formBaseline;
    if (!base) return;
    for (var i = 0; i < FORM_FIELDS.length; i++) {
      var f = FORM_FIELDS[i];
      var el = $(f[1]);
      if (el && base[f[0]] !== undefined) {
        el.value = formatFieldValue(base[f[0]], f[3]);
      }
    }
    syncFsRecoverMax(base.WARN_ZONE);
  }

  function syncBaselineFromPairs(pairs) {
    if (!pairs || !pairs.length) return;
    var kvMap = {};
    for (var i = 0; i < pairs.length; i++) {
      var eq = pairs[i].indexOf("=");
      if (eq > 0) kvMap[pairs[i].slice(0, eq)] = pairs[i].slice(eq + 1);
    }
    if (state.status) {
      for (var k in kvMap) {
        if (kvMap.hasOwnProperty(k)) state.status["CFG_" + k] = kvMap[k];
      }
    }
    if (!state.formBaseline) return;
    for (var j = 0; j < FORM_FIELDS.length; j++) {
      var f = FORM_FIELDS[j];
      var confKey = f[0];
      if (kvMap.hasOwnProperty(confKey)) {
        state.formBaseline[confKey] = Math.round(num(kvMap[confKey], f[4]));
      }
    }
    if (kvMap.hasOwnProperty("WARN_ZONE")) {
      syncFsRecoverMax(state.formBaseline.WARN_ZONE);
    }
  }

  function restoreHvFieldsFromBaseline() {
    var base = state.formBaseline;
    if (!base) return;
    for (var i = 0; i < FORM_FIELDS.length; i++) {
      var f = FORM_FIELDS[i];
      if (!f[5]) continue;
      var el = $(f[1]);
      if (el && base[f[0]] !== undefined) {
        el.value = formatFieldValue(base[f[0]], f[3]);
      }
    }
    syncFsRecoverMax(base.WARN_ZONE);
  }

  function isFormDirty() {
    var base = state.formBaseline;
    if (!base) return false;
    for (var i = 0; i < FORM_FIELDS.length; i++) {
      var f = FORM_FIELDS[i];
      if (f[5] && !state.hvUnlocked) continue;
      var el = $(f[1]);
      if (!el) continue;
      var raw = String(el.value || "").trim();
      if (!raw) return true;
      var n = Number(raw);
      if (!isFinite(n)) return true;
      var curInt = Math.round(n * f[3]);
      if (curInt !== base[f[0]]) return true;
    }
    return false;
  }

  function setDirty(on) {
    state.dirty = !!on;
    $("saveBar").classList.toggle("dirty", !!on);
    $("dirtyText").textContent = on ? t("save.dirty") : t("save.synced");
    $("discardBtn").disabled = !on;
    $("saveConfBtn").disabled = !on;
  }

  async function loadStatus(force) {
    if (csvScrubbing) return;
    if (polling && !force) return;
    polling = true;
    var myStatusGen = ++statusGen;
    var startMutGen = mutationGen;
    try {
      var res = await execAsync(sh("status"));
      if (myStatusGen !== statusGen || startMutGen !== mutationGen) return;
      var kv = parseKV(res.out);
      if (isCmdOk(res, kv)) {
        renderStatus(kv);
      } else {
        $("phasePill").className = "status-pill offline";
        $("phaseText").textContent = hasKsu() ? t("phase.readFail") : t("phase.preview");
        var errInfo = [];
        if (res && res.code !== 0) errInfo.push("code=" + res.code);
        var rawErr = String((res && res.err) || (kv && (kv.ERR || kv.CODE)) || "").trim();
        if (rawErr) errInfo.push(rawErr.slice(0, 120));
        renderNotices({ _READ_ERR: errInfo.join(" ") || "exec_failed" });
      }
    } finally {
      if (myStatusGen === statusGen) polling = false;
    }
  }

  async function applyConfPairs(pairs, opts) {
    opts = opts || {};
    if (!opts.quiet) setBusy(true);
    mutationGen++;
    try {
      var quotedPairs = [];
      for (var pi = 0; pi < pairs.length; pi++) {
        if (!/^[A-Z][A-Z0-9_]*=[0-9]+$/.test(pairs[pi])) {
          toast(t("toast.invalidPair", { p: pairs[pi] }));
          if (opts.onRollback) opts.onRollback();
          return false;
        }
        quotedPairs.push("'" + pairs[pi] + "'");
      }
      var res = await execAsync(sh("set_conf " + quotedPairs.join(" ")));
      var kv = parseKV(res.out);
      if (isCmdOk(res, kv)) {
        syncBaselineFromPairs(pairs);
        if (kv.DEFERRED_HIGH_TEMP === "1") {
          toast(t("toast.savedDeferredHt"));
        } else if (kv.REPLUG_REQUIRED === "1") {
          toast(t("toast.savedReplug"));
        } else {
          toast(t("toast.savedOk"));
        }
        if (!opts.keepDirty) setDirty(isFormDirty());
        await loadStatus(true);
        return true;
      } else {
        toast(formatCmdError(res, kv, t("toast.saveFail")));
        if (opts.onRollback) opts.onRollback();
        if (opts.revertOnFail) await loadStatus(true);
        return false;
      }
    } finally {
      if (!opts.quiet) setBusy(false);
    }
  }

  function renderNodesFromLines(lines) {
    lastNodeLines = lines;
    var host = $("nodesList");
    var mmiVal = null;
    var favs = [];
    var effMap = {};
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line.indexOf("MMI=") === 0) {
        mmiVal = line.slice(4);
      } else if (line.indexOf("FAV=") === 0) {
        var p = line.slice(4).split("|");
        favs.push({ name: p[0], fa: p[1], fv: p[2] });
      } else if (line.indexOf("EFF=") === 0) {
        var ep = line.slice(4).split("|");
        effMap[ep[0]] = ep[1] || "NA";
      }
    }
    host.textContent = "";
    function appendNodeRow(name, isForced, metaPrefix, metaBold, metaSuffix) {
      var row = document.createElement("div");
      row.className = "node-item" + (isForced ? " forced" : "");
      var nEl = document.createElement("span");
      nEl.className = "node-name";
      nEl.textContent = name;
      var mEl = document.createElement("span");
      mEl.className = "node-meta";
      mEl.appendChild(document.createTextNode(metaPrefix));
      var bEl = document.createElement("b");
      bEl.textContent = metaBold;
      mEl.appendChild(bEl);
      if (metaSuffix) mEl.appendChild(document.createTextNode(metaSuffix));
      row.appendChild(nEl);
      row.appendChild(mEl);
      host.appendChild(row);
    }
    if (mmiVal !== null) {
      appendNodeRow("mmi_charging_enable", mmiVal === "0", t("diag.mmiCurrent"), mmiVal, "");
    }
    for (var j = 0; j < favs.length; j++) {
      var n = favs[j];
      var eff = effMap[n.name] || "NA";
      appendNodeRow(n.name, n.fa === "1", "force=", n.fa + ":" + n.fv, " · eff=" + eff);
    }
    var subEl = $("nodesSubtitle");
    if (subEl && favs.length > 0) {
      subEl.textContent = t("diag.nodesSub", { n: favs.length });
    }
    if (!host.childNodes.length) {
      var empty = document.createElement("div");
      empty.className = "empty-tip";
      empty.textContent = t("diag.nodesEmpty");
      host.appendChild(empty);
    }
  }

  function resetCsvUiEmpty(msg) {
    csvLoadGen++;
    state.csvDetail = null;
    state.csvPoints = [];
    var statsHost = $("csvStats");
    if (statsHost) {
      statsHost.textContent = "";
      var placeholders = [
        t("csv.statPoints", { v: "—" }),
        t("csv.statPeakWEmpty"),
        t("csv.statPeakTEmpty"),
        t("csv.statResetEmpty")
      ];
      for (var i = 0; i < placeholders.length; i++) {
        var sp = document.createElement("span");
        sp.textContent = placeholders[i];
        statsHost.appendChild(sp);
      }
    }
    if ($("csvSvg")) {
      var textEl = document.createElementNS("http://www.w3.org/2000/svg", "text");
      textEl.setAttribute("x", "170");
      textEl.setAttribute("y", "78");
      textEl.setAttribute("text-anchor", "middle");
      textEl.setAttribute("fill", "var(--mx-text-muted)");
      textEl.setAttribute("font-size", "12");
      textEl.textContent = msg || t("csv.empty");
      $("csvSvg").textContent = "";
      $("csvSvg").appendChild(textEl);
    }
  }

  function updateCsvActionButtons(hasCsv) {
    if ($("exportCsvBtn")) $("exportCsvBtn").disabled = !hasCsv;
    if ($("deleteCsvBtn")) $("deleteCsvBtn").disabled = !hasCsv;
  }

  function renderCsvSelectFromLinesRaw(csvLines, key) {
    var sel = $("csvSelect");
    var prevVal = sel.value;
    if (key === lastCsvListKey && sel.options.length > 0) {
      updateCsvActionButtons(!!prevVal);
      return prevVal;
    }
    lastCsvListKey = key;

    sel.textContent = "";
    for (var j = 0; j < csvLines.length; j++) {
      var parts = csvLines[j].slice(4).split("|");
      var opt = document.createElement("option");
      opt.value = parts[0];
      opt.textContent = parts[0] + " (" + t("csv.rowsFmt", { rows: parts[1] || 0 }) + ")";
      sel.appendChild(opt);
    }
    if (csvLines.length > 0) {
      if (prevVal) {
        for (var k = 0; k < sel.options.length; k++) {
          if (sel.options[k].value === prevVal) { sel.value = prevVal; break; }
        }
      }
      updateCsvActionButtons(true);
      return sel.value;
    }
    var emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = t("csv.emptySelect");
    sel.appendChild(emptyOpt);
    updateCsvActionButtons(false);
    resetCsvUiEmpty();
    return "";
  }

  function syncCsvSheet(csvLines, current) {
    var list = [], i;
    for (i = 0; i < csvLines.length; i++) list.push(csvLines[i].slice(4).split("|"));
    var box = $("csvOptions");
    if (box) {
      box.textContent = "";
      for (i = 0; i < list.length; i++) {
        var nm = list[i][0], rows = list[i][1] || 0;
        var rowWrap = document.createElement("div");
        rowWrap.className = "mx-opt-row";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mx-opt";
        btn.setAttribute("role", "option");
        btn.setAttribute("data-v", nm);
        btn.setAttribute("aria-selected", nm === current ? "true" : "false");
        btn.innerHTML = '<span class="mx-opt__check"><svg viewBox="0 0 26 26" aria-hidden="true">' +
          '<path d="M5.061 13.464 L10.725 18.943 L20.429 7.429" fill="none" stroke="currentColor" ' +
          'stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg></span>' +
          '<span class="mx-opt__text"><span class="mx-opt__title"></span><span class="mx-opt__summary"></span></span>';
        btn.querySelector(".mx-opt__title").textContent = nm;
        btn.querySelector(".mx-opt__summary").textContent = t("csv.rowsFmt", { rows: rows });
        btn.addEventListener("click", function () {
          var v = this.getAttribute("data-v");
          var sel = $("csvSelect");
          if (sel) sel.value = v;
          markCsvSelected();
          closeCsvSheet();
          loadCsvData(v);
        });
        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "mx-opt__del";
        delBtn.setAttribute("data-del", nm);
        delBtn.setAttribute("aria-label", t("csv.delete") + " " + nm);
        delBtn.setAttribute("title", t("csv.modalDeleteAria"));
        delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<polyline points="3 6 5 6 21 6"></polyline>' +
          '<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>' +
          '<path d="M10 11v6"></path><path d="M14 11v6"></path>' +
          '<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>';
        delBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          requestDeleteCsv(this.getAttribute("data-del"));
        });
        rowWrap.appendChild(btn);
        rowWrap.appendChild(delBtn);
        box.appendChild(rowWrap);
      }
    }
    var lbl = $("csvSelectValue");
    if (lbl) lbl.textContent = current || "—";
    var sm = $("csvSelectSummary");
    if (sm) {
      var cur = null;
      for (i = 0; i < list.length; i++) if (list[i][0] === current) cur = list[i];
      sm.textContent = cur ? t("csv.rowsSummary", { rows: cur[1] || 0, total: list.length }) : t("csv.empty");
    }
    return current || "";
  }

  function markCsvSelected() {
    var sel = $("csvSelect");
    var cur = sel ? sel.value : "";
    var box = $("csvOptions");
    if (!box) return;
    var opts = box.querySelectorAll(".mx-opt");
    for (var i = 0; i < opts.length; i++) {
      opts[i].setAttribute("aria-selected", opts[i].getAttribute("data-v") === cur ? "true" : "false");
    }
    if ($("csvSelectValue")) $("csvSelectValue").textContent = cur || "—";
  }

  function openCsvSheet() {
    if (csvSheetBusy) return;
    var layer = $("csvSheet");
    if (!layer || !$("csvOptions").children.length) { toast(t("csv.empty")); return; }
    var sheet = layer.querySelector(".mx-sheet");
    if (csvSheetTimer) { clearTimeout(csvSheetTimer); csvSheetTimer = null; }
    layer.classList.remove("is-open");
    sheet.classList.remove("is-in", "is-out");
    markCsvSelected();
    layer.hidden = false;
    $("csvSelectTrigger").setAttribute("aria-expanded", "true");
    syncScrollLock();
    var started = false;
    function startAnim() {
      if (started) return;
      started = true;
      layer.classList.add("is-open");
      sheet.classList.add("is-in");
      var cur = $("csvOptions").querySelector('[aria-selected="true"]');
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "center" });
    }
    requestAnimationFrame(function () { requestAnimationFrame(startAnim); });
    csvSheetTimer = setTimeout(startAnim, 32);
  }

  function closeCsvSheet() {
    var layer = $("csvSheet");
    if (!layer || layer.hidden || csvSheetBusy) return;
    csvSheetBusy = true;
    if (csvSheetTimer) { clearTimeout(csvSheetTimer); csvSheetTimer = null; }
    var sheet = layer.querySelector(".mx-sheet");
    sheet.classList.remove("is-in");
    sheet.classList.add("is-out");
    layer.classList.remove("is-open");
    setTimeout(function () {
      layer.hidden = true;
      sheet.classList.remove("is-out");
      if ($("csvSelectTrigger")) $("csvSelectTrigger").setAttribute("aria-expanded", "false");
      csvSheetBusy = false;
      syncScrollLock();
    }, 270);
  }

  // Language switcher bottom sheet
  function buildLangOptions() {
    var box = $("langOptions");
    if (!box) return;
    box.textContent = "";
    var cur = I18N.getLang();
    for (var i = 0; i < I18N.SUPPORTED.length; i++) {
      var code = I18N.SUPPORTED[i];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mx-opt";
      btn.setAttribute("role", "option");
      btn.setAttribute("data-lang", code);
      btn.setAttribute("aria-selected", code === cur ? "true" : "false");
      btn.innerHTML = '<span class="mx-opt__check"><svg viewBox="0 0 26 26" aria-hidden="true">' +
        '<path d="M5.061 13.464 L10.725 18.943 L20.429 7.429" fill="none" stroke="currentColor" ' +
        'stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg></span>' +
        '<span class="mx-opt__text"><span class="mx-opt__title"></span><span class="mx-opt__summary"></span></span>';
      btn.querySelector(".mx-opt__title").textContent = I18N.LABELS[code] || code;
      btn.querySelector(".mx-opt__summary").textContent = code;
      btn.addEventListener("click", function () {
        var next = this.getAttribute("data-lang");
        I18N.setLang(next);
        closeLangSheet();
        toast(t("toast.langSwitched", { name: I18N.LABELS[next] || next }));
      });
      box.appendChild(btn);
    }
  }

  function openLangSheet() {
    if (langSheetBusy) return;
    var layer = $("langSheet");
    if (!layer) return;
    buildLangOptions();
    var sheet = layer.querySelector(".mx-sheet");
    if (langSheetTimer) { clearTimeout(langSheetTimer); langSheetTimer = null; }
    layer.classList.remove("is-open");
    sheet.classList.remove("is-in", "is-out");
    layer.hidden = false;
    if ($("langBtn")) $("langBtn").setAttribute("aria-expanded", "true");
    syncScrollLock();
    var started = false;
    function startAnim() {
      if (started) return;
      started = true;
      layer.classList.add("is-open");
      sheet.classList.add("is-in");
    }
    requestAnimationFrame(function () { requestAnimationFrame(startAnim); });
    langSheetTimer = setTimeout(startAnim, 32);
  }

  function closeLangSheet() {
    var layer = $("langSheet");
    if (!layer || layer.hidden || langSheetBusy) return;
    langSheetBusy = true;
    if (langSheetTimer) { clearTimeout(langSheetTimer); langSheetTimer = null; }
    var sheet = layer.querySelector(".mx-sheet");
    sheet.classList.remove("is-in");
    sheet.classList.add("is-out");
    layer.classList.remove("is-open");
    setTimeout(function () {
      layer.hidden = true;
      sheet.classList.remove("is-out");
      if ($("langBtn")) $("langBtn").setAttribute("aria-expanded", "false");
      langSheetBusy = false;
      syncScrollLock();
    }, 270);
  }

  function renderCsvSelectFromLines(lines, forceRedraw) {
    lastDiagLines = lines;
    var csvLines = [];
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf("CSV=") === 0) csvLines.push(lines[i]);
    }
    var key = I18N.getLang() + "\n" + csvLines.join("\n");
    var sel = $("csvSelect");
    var unchanged = (!forceRedraw && key === lastCsvListKey && sel && sel.options.length > 0);
    var v = renderCsvSelectFromLinesRaw(csvLines, key);
    if (!unchanged) {
      syncCsvSheet(csvLines, v);
    } else {
      markCsvSelected();
    }
    return v;
  }

  async function loadDiag(includeCsvChart) {
    var res = await execAsync(sh("diag"));
    var kv = parseKV(res.out);
    if (!isCmdOk(res, kv)) {
      if (hasKsu()) toast(formatCmdError(res, kv, t("toast.diagFail")));
      return false;
    }
    var raw = String(res.out || "");
    var split = raw.split(/\r?\n---BEGIN---(?:\r?\n|$)/);
    var headLines = split[0].split(/\r?\n/);
    renderNodesFromLines(headLines);
    var firstCsv = renderCsvSelectFromLines(headLines, false);
    state.rawLogs = split.length > 1 ? split.slice(1).join("\n---BEGIN---\n") : "";
    renderLogs();
    if (includeCsvChart && firstCsv) {
      await loadCsvData(firstCsv);
    }
    return true;
  }

  function triggerLoadDiag(includeCsvChart) {
    if (state.csvLoading) return;
    state.csvLoading = true;
    loadDiag(includeCsvChart).then(function (ok) {
      if (ok && includeCsvChart) state.csvLoaded = true;
      state.csvLoading = false;
    }, function () {
      state.csvLoading = false;
    });
  }

  async function loadNodes() {
    var res = await execAsync(sh("nodes"));
    var kv = parseKV(res.out);
    if (!isCmdOk(res, kv)) {
      if (hasKsu()) toast(formatCmdError(res, kv, t("toast.nodesFail")));
      return false;
    }
    renderNodesFromLines(String(res.out || "").split(/\r?\n/));
    return true;
  }

  async function loadLogs() {
    var res = await execAsync(sh("logs 120"));
    var kv = parseKV(res.out);
    if (!isCmdOk(res, kv)) {
      if (hasKsu()) toast(formatCmdError(res, kv, t("toast.logsFail")));
      return false;
    }
    state.rawLogs = kv._BODY || "";
    renderLogs();
    return true;
  }

  function renderLogs() {
    var raw = String(state.rawLogs || "").trim();
    if (!raw || raw === "(no logs)" || raw === "(暂无日志)") {
      $("logPre").textContent = t("diag.noLogs");
      return;
    }
    var lines = raw.split(/\r?\n/);
    var f = state.logFilter;
    var filtered = [];
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (!l) continue;
      if (f === "events") {
        if (/ENGAGE|RE-ENGAGE|CAP |CV_ONLY|CV_UNLATCH|HIGH_TEMP_RELEASE|HIGH_TEMP_HOLD|HIGH_TEMP_BOOT_HOLD|HIGH_TEMP_RESUME|TIMER_RESET|TERMINATE|DONE_FULL_RESUME|WARM_HOOK|FULL_HOOK|LADDER_HOOK|LADDER_MV|PDO_HOOK|PLC_BYPASS|BUS_DROP|DROP_RESET|DROP_DECAY|FAILSAFE|HARD_RED|EMERG|PROTO_SWITCH|PROTO_LOST|UFCS_ENABLE|VOOC_ENABLE|PPS_ENABLE|ALL_PROTOCOLS_DISABLED|STOP_AND_CLEAR|start /.test(l)) filtered.push(l);
      } else if (f === "warn") {
        if (/FAILSAFE|HARD_RED|EMERG|BUS_DROP|DROP_GATE|drop limit|HIGH_TEMP_RELEASE|HIGH_TEMP_HOLD|HIGH_TEMP_BOOT_HOLD|LADDER_HOOK_DEAD|ALL_PROTOCOLS_DISABLED|STOP_AND_CLEAR|FAIL|ERROR|MISSING|REPLUG|RELEASE_ALL|CLEANUP|PROTO_LOST/.test(l)) filtered.push(l);
      } else {
        filtered.push(l);
      }
    }
    $("logPre").textContent = filtered.length ? filtered.join("\n") : t("diag.noFilteredLogs");
  }

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function fmtClock(tsSec, withDate) {
    var tv = Number(tsSec);
    if (!isFinite(tv) || tv <= 0) return "—";
    if (tv < 1000000000) return fmtDuration(Math.round(tv));
    var d = new Date(tv * 1000);
    if (isNaN(d.getTime())) return "—";
    var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
    return withDate ? (pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + hm) : hm;
  }

  function fmtDuration(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    if (h > 0) return h + "h " + pad2(m) + "m";
    if (m > 0) return m + "m " + pad2(r) + "s";
    return r + "s";
  }

  function parseCsvPoints(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i].split(",");
      var s0 = String(c[0] || "").trim(), s1 = String(c[1] || "").trim(), s2 = String(c[2] || "").trim();
      if (!/^[0-9]+(\.[0-9]+)?$/.test(s0) || !/^[0-9]+$/.test(s1) || !/^[0-9]+$/.test(s2)) continue;
      if (Number(s2) <= 0) continue;
      var vb = num(c[2], 0);
      var ib = Math.abs(num(c[3], 0));
      out.push({
        ts: num(c[0], 0),
        soc: num(c[1], 0),
        vbat: vb,
        ibat: ib,
        temp: num(c[4], 0) / 10,
        vbus: num(c[5], 0),
        chgtype: String(c[6] || "").trim(),
        target: num(c[7], 0),
        note: c.length > 8 ? c.slice(8).join(",").trim() : "",
        power: (2 * vb * ib) / 1000000
      });
    }
    return out;
  }

  function getSeriesVal(pt, key) {
    if (key === "power") return pt.power;
    if (key === "current") return pt.ibat;
    if (key === "temp") return pt.temp;
    if (key === "soc") return pt.soc;
    return pt.vbat / 1000;
  }

  function createKvCell(label, valueText, subText) {
    var cell = document.createElement("div");
    cell.className = "kv-cell";
    var sp = document.createElement("span");
    sp.textContent = label;
    var b = document.createElement("b");
    b.textContent = valueText;
    cell.appendChild(sp);
    cell.appendChild(b);
    if (subText) {
      var sm = document.createElement("small");
      sm.textContent = subText;
      cell.appendChild(sm);
    }
    return cell;
  }

  function renderCsvDetailKpis(kv, points) {
    var grid = $("csvDetailGrid");
    if (!grid) return;
    grid.textContent = "";
    var proto = protoNameOf(kv.PROTO);
    var durS = num(kv.DURATION_S, 0);
    var startSoc = num(kv.START_SOC, points.length ? points[0].soc : 0);
    var endSoc = num(kv.END_SOC, points.length ? points[points.length - 1].soc : 0);
    var dSoc = endSoc - startSoc;
    var ah = num(kv.CHARGE_AH, 0).toFixed(3);
    var wh = num(kv.CHARGE_WH, 0).toFixed(2);
    var minV = (num(kv.MIN_VBAT_MV, 0) / 1000).toFixed(3);
    var maxV = (num(kv.MAX_VBAT_MV, 0) / 1000).toFixed(3);
    var peakVbus = (num(kv.PEAK_VBUS_MV, 0) / 1000).toFixed(1);
    var fccRaw = kv.EST_FCC_AH || "NA";
    var fccVal = fccRaw !== "NA" ? ("~" + fccRaw + " Ah") : t("csv.kpiFccNa");
    var cvSocRaw = kv.CV_ONLY_SOC || "NA";
    var cvText = cvSocRaw !== "NA" ? t("csv.kpiCvHit", { soc: cvSocRaw }) : t("csv.kpiCvNone");
    var badRows = num(kv.BAD_ROWS, 0);

    grid.appendChild(createKvCell(t("csv.kpiDurProto"), fmtDuration(durS) + " · " + proto, t("csv.kpiSamples", { n: valOr(kv.ROWS, points.length) })));
    grid.appendChild(createKvCell(t("csv.kpiSoc"), startSoc + "% → " + endSoc + "%", t("csv.kpiNetSoc", { v: (dSoc >= 0 ? "+" : "") + dSoc })));
    grid.appendChild(createKvCell(t("csv.kpiCap"), ah + " Ah", t("csv.kpiWhSub", { wh: wh })));
    grid.appendChild(createKvCell(t("csv.kpiPeak"), valOr(kv.PEAK_W, "0.0") + " W · " + valOr(kv.PEAK_MA, "0") + " mA", t("csv.kpiMinSub", { w: valOr(kv.MIN_W, "0.0"), ma: valOr(kv.MIN_MA, "0") })));
    grid.appendChild(createKvCell(t("csv.kpiRange"), valOr(kv.MIN_T, "0.0") + "~" + valOr(kv.PEAK_T, "0.0") + " °C", minV + "~" + maxV + "V · VBUS≤" + peakVbus + "V"));
    grid.appendChild(createKvCell(
      t("csv.kpiFccTitle"),
      fccVal,
      t("csv.kpiEventsSub", { prot: valOr(kv.PROTECT_HITS, 0), tr: valOr(kv.TIMER_DONE, 0), cv: cvText }) + (badRows > 0 ? t("csv.kpiBadRows", { bad: badRows }) : "")
    ));
  }

  function niceCeil(v, steps) {
    for (var i = 0; i < steps.length; i++) { if (v <= steps[i]) return steps[i]; }
    var m = steps[steps.length - 1];
    return Math.ceil(v / m) * m;
  }

  function buildScrubOverlay(svg) {
    var g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("id", "csvScrubGroup");
    var line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("stroke", "var(--mx-text-muted)");
    line.setAttribute("stroke-width", "1.2");
    line.setAttribute("stroke-dasharray", "3 2");
    line.style.display = "none";
    g.appendChild(line);
    var dots = {};
    for (var i = 0; i < CSV_SERIES_META.length; i++) {
      var k = CSV_SERIES_META[i].key;
      var cir = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      cir.setAttribute("r", "3.6");
      cir.setAttribute("fill", CSV_SERIES_META[i].color);
      cir.setAttribute("stroke", "var(--mx-surface)");
      cir.setAttribute("stroke-width", "1.5");
      cir.style.display = "none";
      g.appendChild(cir);
      dots[k] = cir;
    }
    svg.appendChild(g);
    csvScrubEls = { g: g, line: line, dots: dots };
  }

  function syncSeriesChipsUi() {
    var bar = $("csvSeriesBar");
    if (!bar) return;
    var btns = bar.querySelectorAll(".series-chip");
    for (var i = 0; i < btns.length; i++) {
      var k = btns[i].getAttribute("data-series");
      btns[i].classList.toggle("active", !!state.csvSeries[k]);
    }
  }

  function buildReadoutDom() {
    var box = $("csvDetailReadout");
    if (!box) return;
    box.textContent = "";
    var top = document.createElement("div");
    top.className = "readout-top";
    var timeEl = document.createElement("span");
    var noteEl = document.createElement("span");
    noteEl.className = "readout-note";
    noteEl.hidden = true;
    top.appendChild(timeEl);
    top.appendChild(noteEl);
    var metrics = document.createElement("div");
    metrics.className = "readout-metrics";
    var vals = {};
    var spec = [
      ["power", t("csv.roPower")],
      ["ibat", t("csv.roCurr")],
      ["vbat", t("csv.roVbat")],
      ["temp", t("csv.roTemp")],
      ["vbus", t("csv.roVbus")],
      ["target", t("csv.roTarget")]
    ];
    for (var i = 0; i < spec.length; i++) {
      var wrap = document.createElement("span");
      var em = document.createElement("span");
      em.className = "ro-k";
      em.textContent = spec[i][1] + " ";
      var b = document.createElement("b");
      wrap.appendChild(em);
      wrap.appendChild(b);
      metrics.appendChild(wrap);
      vals[spec[i][0]] = b;
    }
    box.appendChild(top);
    box.appendChild(metrics);
    csvReadoutEls = { box: box, timeEl: timeEl, noteEl: noteEl, vals: vals };
  }

  function tempBucketDomain(points) {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < points.length; i++) {
      var v = points[i].temp;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!isFinite(lo) || !isFinite(hi)) return { lo: 20, hi: 60 };
    var a2 = Math.floor(lo / 20) * 20, b2 = Math.ceil(hi / 20) * 20;
    if (b2 - a2 < 20) b2 = a2 + 20;
    return { lo: a2, hi: b2 };
  }

  function renderCsvDetailChart() {
    var svg = $("csvDetailSvg");
    if (!svg) return;
    var detail = state.csvDetail;
    var points = detail ? detail.points : [];
    var kv = detail ? detail.kv : {};
    if (!points.length) {
      csvDetailPlot = null;
      csvScrubEls = null;
      svg.innerHTML = '<text x="180" y="102" text-anchor="middle" fill="var(--mx-text-muted)" font-size="12"></text>';
      svg.firstChild.textContent = t("csv.noPoints");
      updateCsvScrubVisual();
      return;
    }
    var active = [];
    for (var si = 0; si < CSV_SERIES_META.length; si++) {
      if (state.csvSeries[CSV_SERIES_META[si].key]) active.push(CSV_SERIES_META[si]);
    }
    if (!active.length) active.push(CSV_SERIES_META[0]);

    var W = 360, H = 198, padL = 21, padR = 10, padT = 27, padB = 20;
    var plotW = W - padL - padR, plotH = H - padT - padB;

    var maxP = 0, maxI = 0;
    for (var k = 0; k < points.length; k++) {
      if (points[k].power > maxP) maxP = points[k].power;
      if (points[k].ibat > maxI) maxI = points[k].ibat;
    }
    maxP = Math.max(maxP, num(kv.PEAK_W, 0));
    var axP = niceCeil(maxP * 1.06, [20, 30, 40, 60, 80, 100, 120, 140, 160, 200]);
    var domains = {
      temp: tempBucketDomain(points),
      soc: { lo: 0, hi: 100 },
      vbat: { lo: 2.8, hi: 5.0 },
      current: { lo: 0, hi: niceCeil(Math.max(1000, maxI * 1.05), [2000, 4000, 6000, 8000, 10000, 12000, 14000]) }
    };

    var t0 = points[0].ts, t1 = points[points.length - 1].ts;
    var useTs = points.length > 1 && t1 > t0 && t0 > 0;
    var px = [], ysArr = {};
    for (var aj = 0; aj < active.length; aj++) ysArr[active[aj].key] = [];
    for (var p2 = 0; p2 < points.length; p2++) {
      var pt = points[p2];
      var rx = points.length === 1 ? 0.5 : (useTs ? ((pt.ts - t0) / (t1 - t0)) : (p2 / (points.length - 1)));
      rx = Math.max(0, Math.min(1, rx));
      var x = padL + rx * plotW;
      px.push(x);
      for (var aj2 = 0; aj2 < active.length; aj2++) {
        var mm = active[aj2], val, ry;
        if (mm.key === "power") { val = pt.power; ry = val / axP; }
        else { var dm = domains[mm.key] || { lo: 0, hi: 1 }; val = getSeriesVal(pt, mm.key); ry = (val - dm.lo) / (dm.hi - dm.lo || 1); }
        ry = Math.max(0, Math.min(1, ry));
        var yy2 = (mm.key === "power") ? (H - padB - ry * plotH) : (padT + (1 - ry) * plotH * 0.92);
        ysArr[mm.key].push(yy2);
      }
    }
    csvDetailPlot = { W: W, H: H, padL: padL, padR: padR, padT: padT, padB: padB, active: active, px: px, ys: ysArr, rect: null };

    var html = [];
    for (var g2 = 0; g2 <= 4; g2++) {
      var gy = padT + (g2 / 4) * plotH;
      html.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--mx-border)" stroke-width="1"/>');
    }
    if (state.csvSeries.power) {
      for (var gl = 0; gl <= 4; gl++) {
        var lv = axP * (4 - gl) / 4;
        html.push('<text x="' + (padL - 4) + '" y="' + (padT + (gl / 4) * plotH + 3).toFixed(1) + '" text-anchor="end" fill="var(--mx-text-muted)" font-size="9">' + Math.round(lv) + '</text>');
      }
      html.push('<text x="2" y="9" text-anchor="start" fill="var(--mx-text-muted)" font-size="9" font-weight="600">' + t("csv.seriesPower") + '</text>');
    }

    for (var ci = 0; ci < active.length; ci++) {
      var m2 = active[ci];
      var buf = [];
      for (var ii = 0; ii < points.length; ii++) {
        buf.push(px[ii].toFixed(1) + "," + ysArr[m2.key][ii].toFixed(1));
      }
      html.push('<polyline fill="none" stroke="' + m2.color + '" stroke-width="' + (m2.key === "power" ? 1.6 : 1.1) + '" stroke-linejoin="round" stroke-linecap="round" points="' + buf.join(" ") + '"/>');
    }

    var placed = [];
    for (var ti = 0; ti < active.length; ti++) {
      var mm2 = active[ti];
      var hiIdx = -1, loIdx = -1, hiV = -Infinity, loV = Infinity;
      for (var qi = 0; qi < points.length; qi++) {
        var qv = getSeriesVal(points[qi], mm2.key);
        if (qv > hiV) { hiV = qv; hiIdx = qi; }
        if (qv < loV) { loV = qv; loIdx = qi; }
      }
      var tagAt = function (idx2, isMax) {
        if (idx2 < 0 || ysArr[mm2.key][idx2] === undefined) return;
        var yy = ysArr[mm2.key][idx2];
        var v = getSeriesVal(points[idx2], mm2.key);
        var txt = mm2.key === "power" ? v.toFixed(1) + "W"
          : mm2.key === "current" ? Math.round(v) + "mA"
          : mm2.key === "temp" ? v.toFixed(1) + "°C"
          : mm2.key === "soc" ? Math.round(v) + "%"
          : v.toFixed(3) + "V";
        html.push('<circle cx="' + px[idx2].toFixed(1) + '" cy="' + yy.toFixed(1) + '" r="2.4" fill="' + mm2.color + '"/>');
        var tx = Math.max(padL + 20, Math.min(W - padR - 18, px[idx2]));
        var topL = padT + 4, botL = H - padB + 2;
        var ty = isMax ? (yy - 5) : (yy + 9);
        for (var attempt = 0; attempt < 4; attempt++) {
          var clash = false;
          for (var qq = 0; qq < placed.length; qq++) {
            if (Math.abs(placed[qq].y - ty) < 8 && Math.abs(placed[qq].x - tx) < 46) { clash = true; break; }
          }
          if (!clash) break;
          ty += isMax ? -9 : 9;
        }
        if (ty > botL) ty = yy - 5;
        if (ty < topL) ty = yy + 9;
        ty = Math.max(topL, Math.min(botL, ty));
        placed.push({ x: tx, y: ty });
        html.push('<text x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="middle" fill="' + mm2.color + '" font-size="8" font-weight="700">' + txt + '</text>');
      };
      tagAt(hiIdx, true);
      if (loIdx !== hiIdx) tagAt(loIdx, false);
    }

    var xShort = (t1 - t0) < 120;
    var fmtX = function (ts) { var s = fmtClock(ts, false); return xShort ? s : s.slice(0, 5); };
    html.push('<text x="' + padL + '" y="' + (H - 5) + '" text-anchor="start" fill="var(--mx-text-muted)" font-size="9.5">' + fmtX(t0) + '</text>');
    if (points.length > 2) {
      var midTs = useTs ? (t0 + (t1 - t0) * 0.5) : points[Math.floor(points.length / 2)].ts;
      html.push('<text x="' + (padL + plotW / 2).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" fill="var(--mx-text-muted)" font-size="9.5">' + fmtX(midTs) + '</text>');
    }
    html.push('<text x="' + (W - padR) + '" y="' + (H - 5) + '" text-anchor="end" fill="var(--mx-text-muted)" font-size="9.5">' + fmtX(t1) + '</text>');

    if ($("csvAxisNote")) {
      var parts = [];
      if (state.csvSeries.power) parts.push(t("csv.axisPower", { v: axP }));
      if (state.csvSeries.current) parts.push(t("csv.axisCurr", { v: Math.round(domains.current.hi) }));
      if (state.csvSeries.temp) parts.push(t("csv.axisTemp", { lo: domains.temp.lo, hi: domains.temp.hi }));
      if (state.csvSeries.soc) parts.push(t("csv.axisSoc"));
      if (state.csvSeries.vbat) parts.push(t("csv.axisVbat"));
      $("csvAxisNote").textContent = t("csv.axisNotePrefix") + parts.join(" · ");
    }

    svg.innerHTML = html.join("");
    buildScrubOverlay(svg);
  }

  function updateCsvScrubVisual() {
    var els = csvScrubEls;
    if (!els) { renderCsvDetailReadout(); return; }
    var plot = csvDetailPlot;
    var idx = state.csvScrubIdx;
    if (!plot || idx === null || idx < 0 || idx >= plot.px.length) {
      els.line.style.display = "none";
      for (var dk in els.dots) if (els.dots.hasOwnProperty(dk)) els.dots[dk].style.display = "none";
      renderCsvDetailReadout();
      return;
    }
    var xv = plot.px[idx];
    els.line.setAttribute("x1", xv.toFixed(1));
    els.line.setAttribute("x2", xv.toFixed(1));
    els.line.setAttribute("y1", plot.padT);
    els.line.setAttribute("y2", plot.H - plot.padB);
    els.line.style.display = "";
    var act = {};
    for (var i = 0; i < plot.active.length; i++) act[plot.active[i].key] = 1;
    for (var k2 in els.dots) {
      if (!els.dots.hasOwnProperty(k2)) continue;
      if (act[k2] && plot.ys[k2] && plot.ys[k2][idx] !== undefined) {
        els.dots[k2].setAttribute("cx", xv.toFixed(1));
        els.dots[k2].setAttribute("cy", plot.ys[k2][idx].toFixed(1));
        els.dots[k2].style.display = "";
      } else {
        els.dots[k2].style.display = "none";
      }
    }
    renderCsvDetailReadout();
  }

  function friendlyNote(note) {
    var raw = String(note || "").trim();
    if (!raw) return "";
    var out = [];
    for (var i = 0; i < NOTE_EVENT_KEYS.length; i++) {
      var k = NOTE_EVENT_KEYS[i];
      if (raw === k || (raw.indexOf(k) === 0 && /[\s:(]/.test(raw.charAt(k.length)))) {
        out.push(t("note." + k));
        break;
      }
    }
    var mAdj = /adj=(-?\d+)/.exec(raw);
    var mErr = /err=(-?\d+)/.exec(raw);
    if (mAdj) out.push(t("csv.noteAdj", { v: (Number(mAdj[1]) > 0 ? "+" : "") + mAdj[1] }));
    if (mErr) out.push(t("csv.noteErr", { v: mErr[1] }));
    if (out.length) return out.join(" · ");
    return raw;
  }

  function renderCsvDetailReadout() {
    if (!csvReadoutEls) buildReadoutDom();
    var R = csvReadoutEls;
    if (!R) return;
    var detail = state.csvDetail;
    var idx = state.csvScrubIdx;
    if (!detail || !detail.points.length || idx === null || idx < 0 || idx >= detail.points.length) {
      R.box.classList.remove("active");
      R.timeEl.textContent = t("csv.readoutPrompt");
      R.noteEl.hidden = true;
      for (var z in R.vals) if (R.vals.hasOwnProperty(z)) R.vals[z].textContent = "—";
      return;
    }
    var pt = detail.points[idx];
    R.box.classList.add("active");
    R.timeEl.textContent = fmtClock(pt.ts, false) + " · SOC " + pt.soc + "% · " + protoNameOf(pt.chgtype);
    var nf = friendlyNote(pt.note);
    R.noteEl.textContent = nf;
    R.noteEl.hidden = !nf;
    R.vals.power.textContent = pt.power.toFixed(1);
    R.vals.ibat.textContent = pt.ibat;
    R.vals.vbat.textContent = (pt.vbat / 1000).toFixed(3);
    R.vals.temp.textContent = pt.temp.toFixed(1);
    R.vals.vbus.textContent = (pt.vbus / 1000).toFixed(2);
    R.vals.target.textContent = pt.target;
  }

  function renderCsvStatsSummary(kv) {
    var protoLabel = protoNameOf(kv.PROTO);
    var statsHost = $("csvStats");
    if (!statsHost) return;
    statsHost.textContent = "";
    var statItems = [
      t("csv.statPoints", { v: kv.ROWS || 0 }),
      t("csv.statPeakW", { v: kv.PEAK_W || 0 }),
      t("csv.statPeakT", { v: kv.PEAK_T || 0 }),
      protoLabel + " · TR " + (kv.TIMER_DONE || 0)
    ];
    for (var sIdx = 0; sIdx < statItems.length; sIdx++) {
      var sp = document.createElement("span");
      sp.textContent = statItems[sIdx];
      statsHost.appendChild(sp);
    }
  }

  function openCsvModal() {
    var detail = state.csvDetail;
    if (!detail) {
      toast(t("toast.noCsvAnalyze"));
      return;
    }
    var kv = detail.kv || {};
    var proto = protoNameOf(kv.PROTO);
    var sClock = fmtClock(kv.START_TS, true);
    var eClock = fmtClock(kv.END_TS, false);
    $("csvModalKicker").textContent = t("csv.modalKickerProto", { proto: proto });
    $("csvModalTitle").textContent = (sClock !== "—" ? (sClock + " ~ " + eClock) : detail.file);
    $("csvModalSub").textContent = t("csv.modalSub", { rows: valOr(kv.ROWS, detail.points.length), dur: fmtDuration(num(kv.DURATION_S, 0)), file: detail.file });
    state.csvScrubIdx = null;
    syncSeriesChipsUi();
    renderCsvDetailKpis(kv, detail.points);
    try { renderCsvDetailChart(); } catch (e) { csvDetailPlot = null; }
    $("csvModalBackdrop").hidden = false;
    syncScrollLock();
  }

  function closeCsvModal() {
    var bd = $("csvModalBackdrop");
    if (bd) bd.hidden = true;
    csvScrubbing = false;
    scrubPending = false;
    if (csvDetailPlot) csvDetailPlot.rect = null;
    syncScrollLock();
  }

  function scrubCsvAtClientX(clientX) {
    if (!csvDetailPlot || !csvDetailPlot.px || !csvDetailPlot.px.length) return;
    var svg = $("csvDetailSvg");
    if (!svg) return;
    var rect = csvDetailPlot.rect;
    if (!rect || !rect.width) { rect = dSvgRect(svg); csvDetailPlot.rect = rect; }
    if (!rect.width) return;
    var svgX = ((clientX - rect.left) / rect.width) * csvDetailPlot.W;
    var bestIdx = 0;
    var bestDist = Infinity;
    var pxs = csvDetailPlot.px;
    for (var i = 0; i < pxs.length; i++) {
      var d = Math.abs(pxs[i] - svgX);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    if (state.csvScrubIdx !== bestIdx) {
      state.csvScrubIdx = bestIdx;
      updateCsvScrubVisual();
    }
  }

  async function loadCsvData(filename) {
    if (!filename) return false;
    if (!isValidCsvName(filename)) {
      toast(t("err.invalid_filename"));
      return false;
    }
    var myGen = ++csvLoadGen;
    var res = await execAsync(sh("csv_read '" + filename + "'"));
    if (myGen !== csvLoadGen) return false;
    var kv = parseKV(res.out);
    if (!isCmdOk(res, kv)) {
      resetCsvUiEmpty(t("csv.readFail"));
      toast(formatCmdError(res, kv, t("csv.readFail")));
      return false;
    }

    renderCsvStatsSummary(kv);

    var rows = String(kv._BODY || "").trim().split(/\r?\n/).filter(Boolean);
    var points = parseCsvPoints(rows);
    state.csvDetail = { file: filename, kv: kv, points: points };
    state.csvPoints = points;
    renderCsvChart(points);
    var modal = $("csvModalBackdrop");
    if (modal && !modal.hidden) {
      openCsvModal();
    }
    return true;
  }

  function requestDeleteCsv(filename) {
    if (state.busy) return;
    if (!filename || !isValidCsvName(filename)) {
      toast(t("toast.noCsvDelete"));
      return;
    }
    openModal(t("modal.delCsvTitle"), t("modal.delCsvBody", { file: filename }), function () {
      enqueueMutation(async function () {
        setBusy(true);
        try {
          var res = await execAsync(sh("csv_delete '" + filename + "'"));
          var kv = parseKV(res.out);
          if (!isCmdOk(res, kv)) {
            toast(formatCmdError(res, kv, t("toast.deleteCsvFail")));
            return;
          }
          var sel = $("csvSelect");
          var curSelected = (sel && sel.value) || (state.csvDetail ? state.csvDetail.file : "");
          var isCurrent = (filename === curSelected) || !!(state.csvDetail && state.csvDetail.file === filename);
          lastCsvListKey = null;
          if (isCurrent) {
            closeCsvModal();
            closeCsvSheet();
            if (sel) sel.value = "";
            resetCsvUiEmpty();
            updateCsvActionButtons(false);
            if ($("csvSelectValue")) $("csvSelectValue").textContent = "—";
            if ($("csvSelectSummary")) $("csvSelectSummary").textContent = t("csv.empty");
            await loadDiag(true);
          } else {
            var ok = await loadDiag(false);
            if (ok) {
              var nowSel = sel ? sel.value : "";
              if (!nowSel) {
                closeCsvModal();
                closeCsvSheet();
              } else if (nowSel !== curSelected) {
                await loadCsvData(nowSel);
              }
            }
          }
          toast(t("toast.deleteCsvOk", { file: filename }));
        } finally {
          setBusy(false);
        }
      });
    });
  }

  function renderCsvChart(points) {
    var svg = $("csvSvg");
    if (!points.length) {
      svg.innerHTML = '<text x="170" y="78" text-anchor="middle" fill="var(--mx-text-muted)" font-size="12"></text>';
      svg.firstChild.textContent = t("csv.noPoints");
      return;
    }
    var W = 340, H = 150, padL = 8, padR = 8, padT = 10, padB = 14;
    var pwrs = [], vbats = [], temps = [];
    for (var i = 0; i < points.length; i++) {
      pwrs.push(points[i].power);
      vbats.push(points[i].vbat / 1000);
      temps.push(points[i].temp);
    }
    var maxP = Math.max(10, Math.max.apply(null, pwrs) * 1.1);
    var minV = 3.2, maxV = 4.65;
    var minT = 20, maxT = 60;

    function mkLine(arr, lo, hi, color) {
      var pts = [];
      for (var j = 0; j < arr.length; j++) {
        var x = padL + (arr.length === 1 ? 0.5 : j / (arr.length - 1)) * (W - padL - padR);
        var ratio = (arr[j] - lo) / (hi - lo || 1);
        ratio = Math.max(0, Math.min(1, ratio));
        var y = H - padB - ratio * (H - padT - padB);
        pts.push(x.toFixed(1) + "," + y.toFixed(1));
      }
      return '<polyline points="' + pts.join(" ") + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    }

    svg.innerHTML =
      '<line x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '" stroke="var(--mx-divider)" stroke-width="1"/>' +
      mkLine(vbats, minV, maxV, "var(--mx-green)") +
      mkLine(temps, minT, maxT, "var(--mx-amber)") +
      mkLine(pwrs, 0, maxP, "var(--mx-primary)");
  }

  var TAB_NAMES = ["overview", "tuning", "diag"];
  var TAB_ORDER = { overview: 0, tuning: 1, diag: 2 };
  var curIdx = 0, baseX = 0, slideTimer = 0, slideListener = null;

  function clearSlideWait() {
    if (slideTimer) { clearTimeout(slideTimer); slideTimer = 0; }
    if (slideListener) {
      var track = $("mxTrack");
      if (track) track.removeEventListener("transitionend", slideListener);
      slideListener = null;
    }
  }

  function afterSlide(fn) {
    clearSlideWait();
    var track = $("mxTrack");
    var done = false;
    function run(e) {
      if (e && e.target !== track) return;
      if (done) return;
      done = true;
      clearSlideWait();
      fn();
    }
    slideListener = run;
    if (track) track.addEventListener("transitionend", run);
    slideTimer = setTimeout(function () { run(); }, 460);
  }

  function applyTab(i) {
    i = Math.max(0, Math.min(TAB_NAMES.length - 1, i));
    curIdx = i;
    var tab = TAB_NAMES[i];
    var track = $("mxTrack"), wrapEl = $("mxSwipe");
    if (track) {
      baseX = -(i * (wrapEl ? wrapEl.clientWidth : 0));
      track.style.transform = "translate3d(" + baseX + "px,0,0)";
    }
    var panels = document.querySelectorAll(".tab-panel");
    for (var k = 0; k < panels.length; k++) {
      var on = k === i;
      panels[k].classList.toggle("active", on);
      if (on) { panels[k].removeAttribute("aria-hidden"); panels[k].removeAttribute("inert"); }
      else { panels[k].setAttribute("aria-hidden", "true"); panels[k].setAttribute("inert", ""); }
    }
    var navs = document.querySelectorAll(".nav-item");
    for (var j = 0; j < navs.length; j++) {
      navs[j].classList.toggle("active", navs[j].getAttribute("data-tab") === tab);
    }
    state.tab = tab;
    clearSlideWait();
    if (tab === "overview") {
      if (state.csvLoaded) {
        afterSlide(function () { try { renderCsvChart(state.csvPoints || []); } catch (e) {} });
      } else {
        afterSlide(function () { triggerLoadDiag(true); });
      }
    } else if (tab === "diag") {
      afterSlide(function () {
        if (state.tab !== "diag") return;
        if (state.csvLoaded) {
          loadNodes();
          loadLogs();
        } else {
          triggerLoadDiag(true);
        }
      });
    }
  }

  function switchTab(tab) {
    if (TAB_ORDER[tab] === undefined || state.tab === tab) return;
    applyTab(TAB_ORDER[tab]);
  }

  function recalcBase() {
    var track = $("mxTrack"), wrapEl = $("mxSwipe");
    if (!track || !wrapEl) return;
    baseX = -(curIdx * wrapEl.clientWidth);
    track.style.transform = "translate3d(" + baseX + "px,0,0)";
  }
  window.addEventListener("resize", recalcBase);

  function bindSwipe() {
    var wrap = $("mxSwipe"), track = $("mxTrack");
    if (!wrap || !track) return;
    var N = TAB_NAMES.length, sx = 0, sy = 0, dx = 0, axis = null, dragging = false, raf2 = 0;
    function paint() { raf2 = 0; track.style.transform = "translate3d(" + (baseX + dx) + "px,0,0)"; }
    function sched() { if (!raf2) raf2 = requestAnimationFrame(paint); }
    wrap.addEventListener("touchstart", function (e) {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      dx = 0; axis = null; dragging = true;
      track.classList.add("is-dragging");
      baseX = -(curIdx * (wrap.clientWidth || 0));
      if (raf2) { cancelAnimationFrame(raf2); raf2 = 0; }
      track.style.transform = "translate3d(" + baseX + "px,0,0)";
    }, { passive: true });
    wrap.addEventListener("touchmove", function (e) {
      if (!dragging || e.touches.length !== 1) return;
      if (axis === "v") return;
      var mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
      if (axis === null) {
        var amx = Math.abs(mx), amy = Math.abs(my);
        if (amy > 6 && amy > amx) { axis = "v"; return; }
        if (amx <= 6 || amx <= amy) return;
        axis = "h";
      }
      if (e.cancelable) e.preventDefault();
      var d = mx;
      if ((curIdx === 0 && d > 0) || (curIdx === N - 1 && d < 0)) d /= 3;
      dx = d; sched();
    }, { passive: false });
    function end() {
      if (!dragging) return;
      dragging = false; axis = null;
      if (raf2) { cancelAnimationFrame(raf2); raf2 = 0; }
      track.classList.remove("is-dragging");
      var w = wrap.clientWidth || 0;
      var th = w ? Math.min(w * 0.22, 96) : 64;
      var next = curIdx;
      if (dx < -th && curIdx < N - 1) next = curIdx + 1;
      else if (dx > th && curIdx > 0) next = curIdx - 1;
      dx = 0;
      track.style.transform = "translate3d(" + baseX + "px,0,0)";
      if (next !== curIdx) applyTab(next);
    }
    wrap.addEventListener("touchend", end, { passive: true });
    wrap.addEventListener("touchcancel", end, { passive: true });
  }

  (function bindNavPress() {
    var items = document.querySelectorAll(".nav-item");
    for (var i = 0; i < items.length; i++) {
      (function (btn) {
        function on() { btn.classList.add("is-pressed"); }
        function off() { btn.classList.remove("is-pressed"); }
        btn.addEventListener("pointerdown", on, { passive: true });
        ["pointerup", "pointercancel", "pointerleave", "blur"].forEach(function (evName) {
          btn.addEventListener(evName, off, { passive: true });
        });
      })(items[i]);
    }
  })();

  function tryFullscreen() {
    try {
      if (document.fullscreenElement) return;
      var el = document.documentElement;
      if (!el.requestFullscreen) return;
      var pr = el.requestFullscreen({ navigationUI: "hide" });
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }

  function initTheme() {
    onEl("themeBtn", "click", function () {
      var cur = document.documentElement.getAttribute("data-theme") || "auto";
      var next = cur === "auto" ? "light" : (cur === "light" ? "dark" : "auto");
      if (next === "auto") {
        document.documentElement.removeAttribute("data-theme");
        toast(t("toast.themeAuto"));
      } else {
        document.documentElement.setAttribute("data-theme", next);
        toast(next === "dark" ? t("toast.themeDark") : t("toast.themeLight"));
      }
    });
  }

  function refreshAllLocalizedDynamicViews() {
    lastNoticeKey = null;
    csvReadoutEls = null;
    if (state.status) {
      renderStatus(state.status);
    } else {
      $("phaseText").textContent = hasKsu() ? t("top.connecting") : t("phase.preview");
      renderNotices({});
    }
    setDirty(state.dirty);
    if (lastNodeLines) renderNodesFromLines(lastNodeLines);
    if (lastDiagLines) renderCsvSelectFromLines(lastDiagLines, true);
    if (state.csvDetail) {
      renderCsvStatsSummary(state.csvDetail.kv || {});
      renderCsvChart(state.csvPoints || []);
      var modal = $("csvModalBackdrop");
      if (modal && !modal.hidden) openCsvModal();
    } else {
      resetCsvUiEmpty();
    }
    renderLogs();
  }

  function bindEvents() {
    (function bindDirtyDelegation() {
      var panel = $("tab-tuning");
      if (!panel) return;
      function syncDirty() { setDirty(isFormDirty()); }
      panel.addEventListener("input", syncDirty, true);
      panel.addEventListener("change", syncDirty, true);
    })();

    var navs = document.querySelectorAll(".nav-item");
    for (var i = 0; i < navs.length; i++) {
      navs[i].addEventListener("click", function () {
        switchTab(this.getAttribute("data-tab"));
      });
    }

    onEl("langBtn", "click", openLangSheet);
    onEl("langSheet", "click", function (e) {
      if (e.target.hasAttribute("data-close")) closeLangSheet();
    });

    onEl("refreshBtn", "click", function () {
      if (state.busy) return;
      loadStatus(true);
      if (state.tab === "diag") loadDiag(true);
      toast(t("toast.refreshed"));
    });

    function handleProtoSwitchClick(cfgKey, switchId) {
      enqueueMutation(async function () {
        if (!state.status) return;
        var curU = state.status.CFG_UFCS_ENABLE === "0" ? "0" : "1";
        var curV = state.status.CFG_VOOC_ENABLE === "0" ? "0" : "1";
        var curP = state.status.CFG_PPS_ENABLE === "0" ? "0" : "1";
        var prevVal = state.status[cfgKey] === "0" ? "0" : "1";
        var next = prevVal === "1" ? "0" : "1";

        var nextU = cfgKey === "CFG_UFCS_ENABLE" ? next : curU;
        var nextV = cfgKey === "CFG_VOOC_ENABLE" ? next : curV;
        var nextP = cfgKey === "CFG_PPS_ENABLE" ? next : curP;

        if (nextU === "0" && nextV === "0" && nextP === "0") {
          setSwitch(switchId, prevVal === "1");
          toast(t("err.all_protocols_disabled"));
          return;
        }

        setSwitch(switchId, next === "1");
        state.status[cfgKey] = next;
        var confKey = cfgKey.replace(/^CFG_/, "");
        await applyConfPairs([confKey + "=" + next], {
          quiet: true,
          revertOnFail: true,
          keepDirty: true,
          onRollback: function () {
            if (state.status) state.status[cfgKey] = prevVal;
            setSwitch(switchId, prevVal === "1");
          }
        });
      });
    }

    onEl("ufcsSwitch", "click", function () { handleProtoSwitchClick("CFG_UFCS_ENABLE", "ufcsSwitch"); });
    onEl("voocSwitch", "click", function () { handleProtoSwitchClick("CFG_VOOC_ENABLE", "voocSwitch"); });
    onEl("ppsSwitch", "click", function () { handleProtoSwitchClick("CFG_PPS_ENABLE", "ppsSwitch"); });

    onEl("timerResetSwitch", "click", function () {
      enqueueMutation(async function () {
        if (!state.status) return;
        var prevVal = state.status.CFG_TIMER_RESET_ENABLE === "1" ? "1" : "0";
        var next = prevVal === "1" ? "0" : "1";
        setSwitch("timerResetSwitch", next === "1");
        state.status.CFG_TIMER_RESET_ENABLE = next;
        await applyConfPairs(["TIMER_RESET_ENABLE=" + next], {
          quiet: true,
          revertOnFail: true,
          keepDirty: true,
          onRollback: function () {
            if (state.status) state.status.CFG_TIMER_RESET_ENABLE = prevVal;
            setSwitch("timerResetSwitch", prevVal === "1");
          }
        });
      });
    });

    onEl("shellInjectSwitch", "click", function () {
      enqueueMutation(async function () {
        if (!state.status || state.status.SHELL_INJECT_NODE_OK === "0") return;
        var prevVal = state.status.CFG_SHELL_TEMP_INJECT === "1" ? "1" : "0";
        var next = prevVal === "1" ? "0" : "1";
        setSwitch("shellInjectSwitch", next === "1");
        state.status.CFG_SHELL_TEMP_INJECT = next;
        await applyConfPairs(["SHELL_TEMP_INJECT=" + next], {
          quiet: true,
          revertOnFail: true,
          keepDirty: true,
          onRollback: function () {
            if (state.status) state.status.CFG_SHELL_TEMP_INJECT = prevVal;
            setSwitch("shellInjectSwitch", prevVal === "1");
          }
        });
      });
    });

    onEl("bypassBuckSwitch", "click", function () {
      enqueueMutation(async function () {
        if (!state.status || state.status.PLC_FORCE_BUCK_NODE_OK === "0") return;
        var prevVal = state.status.CFG_BYPASS_FORCE_BUCK === "1" ? "1" : "0";
        var next = prevVal === "1" ? "0" : "1";
        setSwitch("bypassBuckSwitch", next === "1");
        state.status.CFG_BYPASS_FORCE_BUCK = next;
        await applyConfPairs(["BYPASS_FORCE_BUCK=" + next], {
          quiet: true,
          revertOnFail: true,
          keepDirty: true,
          onRollback: function () {
            if (state.status) state.status.CFG_BYPASS_FORCE_BUCK = prevVal;
            setSwitch("bypassBuckSwitch", prevVal === "1");
          }
        });
      });
    });

    function enqueueHookToggle(switchId, cfgKey, confKey, extraPairs) {
      return enqueueMutation(async function () {
        if (!state.status || state.status.HOOK_LOADED !== "1") return;
        var prevVal = state.status[cfgKey] === "1" ? "1" : "0";
        var nextVal = prevVal === "1" ? "0" : "1";
        var pairs = [confKey + "=" + nextVal];
        if (extraPairs && extraPairs.length) pairs = pairs.concat(extraPairs);
        setSwitch(switchId, nextVal === "1");
        state.status[cfgKey] = nextVal;
        await applyConfPairs(pairs, {
          quiet: true,
          revertOnFail: true,
          keepDirty: true,
          onRollback: function () {
            if (state.status) state.status[cfgKey] = prevVal;
            setSwitch(switchId, prevVal === "1");
          }
        });
      });
    }

    onEl("ladderSwitch", "click", function () {
      if (!state.status || state.status.HOOK_LOADED !== "1") return;
      var curOn = state.status.CFG_LADDER_HOOK_ENABLE === "1";
      var curPpsSp = num(state.status.CFG_PPS_SETPOINT, 4550);
      if (curOn && curPpsSp > 4490) {
        openModal(
          t("modal.ladderOffTitle"),
          t("modal.ladderOffBody", { mv: curPpsSp }),
          function () {
            enqueueMutation(async function () {
              if (!state.status || state.status.HOOK_LOADED !== "1") return;
              var prevVal = state.status.CFG_LADDER_HOOK_ENABLE === "1" ? "1" : "0";
              if (prevVal === "0") return;
              setSwitch("ladderSwitch", false);
              state.status.CFG_LADDER_HOOK_ENABLE = "0";
              var ok = await applyConfPairs(["LADDER_HOOK_ENABLE=0", "PPS_SETPOINT=4465"], {
                quiet: true,
                revertOnFail: true,
                keepDirty: true,
                onRollback: function () {
                  if (state.status) state.status.CFG_LADDER_HOOK_ENABLE = prevVal;
                  setSwitch("ladderSwitch", prevVal === "1");
                }
              });
              if (ok) {
                if (state.formBaseline) state.formBaseline.PPS_SETPOINT = 4465;
                if (state.status) state.status.CFG_PPS_SETPOINT = "4465";
                if ($("inPpsSetpoint")) $("inPpsSetpoint").value = "4465";
                setDirty(isFormDirty());
              }
            });
          }
        );
        return;
      }
      enqueueHookToggle("ladderSwitch", "CFG_LADDER_HOOK_ENABLE", "LADDER_HOOK_ENABLE");
    });

    onEl("fullHookSwitch", "click", function () {
      enqueueHookToggle("fullHookSwitch", "CFG_FULL_HOOK_ENABLE", "FULL_HOOK_ENABLE");
    });

    onEl("ladderResetBtn", "click", function () {
      if (state.busy) return;
      enqueueMutation(async function () {
        setBusy(true);
        mutationGen++;
        try {
          var res = await execAsync(sh("set_hook reset 1"));
          var kv = parseKV(res.out);
          if (!isCmdOk(res, kv)) {
            toast(formatCmdError(res, kv, t("toast.ladderResetFail")));
            await loadStatus(true);
            return;
          }
          toast(t("toast.ladderResetOk"));
          await loadStatus(true);
        } finally { setBusy(false); }
      });
    });

    onEl("restartSvcBtn", "click", function () {
      if (state.busy) return;
      openModal(t("modal.restartTitle"), t("modal.restartBody"), function () {
        enqueueMutation(async function () {
          setBusy(true);
          mutationGen++;
          try {
            var res = await execAsync(sh("restart_service"));
            var kv = parseKV(res.out);
            if (!isCmdOk(res, kv)) {
              toast(formatCmdError(res, kv, t("toast.restartFail")));
              return;
            }
            toast(t("toast.restartOk"));
            setTimeout(function () { loadStatus(true); }, 1500);
          } finally { setBusy(false); }
        });
      });
    });

    onEl("stopClearBtn", "click", function () {
      if (state.busy) return;
      openModal(t("modal.stopTitle"), t("modal.stopBody"), function () {
        enqueueMutation(async function () {
          setBusy(true);
          mutationGen++;
          try {
            var res = await execAsync(sh("stop_and_clear"));
            var kv = parseKV(res.out);
            if (!isCmdOk(res, kv)) {
              toast(formatCmdError(res, kv, t("toast.stopFail")));
              await loadStatus(true);
              return;
            }
            toast(t("toast.stopOk"));
            await loadStatus(true);
          } finally { setBusy(false); }
        });
      });
    });

    onEl("clearNodesBtn", "click", function () {
      if (state.busy) return;
      if (state.status && num(state.status.ZW_PID, 0) > 0) {
        toast(t("svc.clearNodesHint"));
        return;
      }
      openModal(t("modal.clearTitle"), t("modal.clearBody"), function () {
        enqueueMutation(async function () {
          setBusy(true);
          mutationGen++;
          try {
            var res = await execAsync(sh("clear_forces"));
            var kv = parseKV(res.out);
            toast(isCmdOk(res, kv) ? t("toast.clearForcesOk") : formatCmdError(res, kv, t("toast.clearForcesFail")));
          } finally {
            setBusy(false);
            await loadStatus(true);
          }
        });
      });
    });

    onEl("resetConfBtn", "click", function () {
      if (state.busy) return;
      openModal(t("modal.resetTitle"), t("modal.resetBody"), function () {
        enqueueMutation(async function () {
          setBusy(true);
          mutationGen++;
          try {
            var res = await execAsync(sh("reset_conf"));
            var kv = parseKV(res.out);
            if (!isCmdOk(res, kv)) {
              toast(formatCmdError(res, kv, t("toast.resetConfFail")));
              await loadStatus(true);
              return;
            }
            setDirty(false);
            if (kv.DEFERRED_HIGH_TEMP === "1") {
              toast(t("toast.resetConfHt"));
            } else if (kv.REPLUG_REQUIRED === "1") {
              toast(t("toast.resetConfReplug"));
            } else {
              toast(t("toast.resetConfOk"));
            }
            await loadStatus(true);
          } finally { setBusy(false); }
        });
      });
    });

    onEl("inWarnZone", "input", function () {
      var w = Number(String(this.value || "").trim());
      if (isFinite(w) && w >= 4200 && w <= 4580) {
        syncFsRecoverMax(Math.round(w));
      }
    });

    onEl("discardBtn", "click", function () {
      restoreAllFieldsFromBaseline();
      setDirty(false);
      loadStatus(true);
      toast(t("toast.discarded"));
    });

    onEl("saveConfBtn", "click", function () {
      if (!state.status || state.busy) return;
      var base = state.formBaseline || {};
      var vals = {};
      var pairs = [];

      for (var sIdx = 0; sIdx < FORM_FIELDS.length; sIdx++) {
        var f = FORM_FIELDS[sIdx];
        var key = f[0], inputId = f[1], labelKey = f[2], scale = f[3], defVal = f[4], isHv = f[5];
        if (isHv && !state.hvUnlocked) {
          vals[key] = base[key] !== undefined ? base[key] : defVal;
          continue;
        }
        var val = readNumInput(inputId, labelKey, scale);
        if (val === null) return;
        vals[key] = val;
        if (base[key] === undefined || val !== base[key]) {
          pairs.push(key + "=" + val);
        }
      }

      if (vals.ENGAGE_RESUME_TEMP >= vals.ENGAGE_MAX_TEMP) { toast(t("val.resumeGeMax")); return; }
      if (vals.WARN_ZONE >= vals.STOP_ZONE) { toast(t("val.warnGeStop", { a: vals.WARN_ZONE, b: vals.STOP_ZONE })); return; }
      if (vals.STOP_ZONE >= vals.SETPOINT) { toast(t("val.stopGeSp", { a: vals.STOP_ZONE, b: vals.SETPOINT })); return; }
      if (vals.SETPOINT >= vals.HARD_RED) { toast(t("val.spGeRed", { a: vals.SETPOINT, b: vals.HARD_RED })); return; }
      if (vals.HARD_RED >= vals.FAILSAFE) { toast(t("val.redGeFs", { a: vals.HARD_RED, b: vals.FAILSAFE })); return; }
      if (vals.VOLT_MAX < vals.SETPOINT) { toast(t("val.vmaxLtSp", { a: vals.VOLT_MAX, b: vals.SETPOINT })); return; }
      if (vals.FV_TARGET < vals.SETPOINT) { toast(t("val.fvLtSp", { a: vals.FV_TARGET, b: vals.SETPOINT })); return; }
      if (vals.FAILSAFE_RECOVER_MV > vals.WARN_ZONE) { toast(t("val.recGtWarn", { a: vals.FAILSAFE_RECOVER_MV, b: vals.WARN_ZONE })); return; }
      if (state.status.CFG_LADDER_HOOK_ENABLE === "0" && vals.PPS_SETPOINT > 4490) {
        toast(t("val.ppsNeedsLadder", { a: vals.PPS_SETPOINT }));
        return;
      }

      if (pairs.length === 0) {
        setDirty(false);
        toast(t("toast.noChanges"));
        return;
      }

      enqueueMutation(function () { return applyConfPairs(pairs); });
    });

    onEl("unlockHvSwitch", "click", function () {
      if (state.hvUnlocked) {
        state.hvUnlocked = false;
        setSwitch("unlockHvSwitch", false);
        var hvInputs = $("hvFields").querySelectorAll("input");
        for (var i = 0; i < hvInputs.length; i++) hvInputs[i].disabled = true;
        restoreHvFieldsFromBaseline();
        var stillDirty = isFormDirty();
        setDirty(stillDirty);
        toast(stillDirty ? t("toast.hvLockedKeep") : t("toast.hvLocked"));
        return;
      }
      openModal(t("modal.hvUnlockTitle"), t("modal.hvUnlockBody"), function () {
        state.hvUnlocked = true;
        setSwitch("unlockHvSwitch", true);
        var hvInputs = $("hvFields").querySelectorAll("input");
        for (var i = 0; i < hvInputs.length; i++) hvInputs[i].disabled = false;
      });
    });

    onEl("csvSelect", "change", function () { loadCsvData(this.value); });
    onEl("csvSelectTrigger", "click", openCsvSheet);
    onEl("csvSelectTrigger", "keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCsvSheet(); }
    });
    onEl("csvSheet", "click", function (e) {
      if (e.target.hasAttribute("data-close")) closeCsvSheet();
    });

    onEl("csvChartTrigger", "click", openCsvModal);
    onEl("csvChartTrigger", "keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCsvModal(); }
    });
    onEl("csvModalClose", "click", closeCsvModal);
    onEl("csvModalDelete", "click", function () {
      var fn = state.csvDetail ? state.csvDetail.file : $("csvSelect").value;
      requestDeleteCsv(fn);
    });
    onEl("deleteCsvBtn", "click", function () {
      requestDeleteCsv($("csvSelect").value);
    });
    onEl("csvModalBackdrop", "click", function (e) {
      if (e.target === $("csvModalBackdrop")) closeCsvModal();
    });

    var seriesBtns = $("csvSeriesBar").querySelectorAll(".series-chip");
    for (var sbi = 0; sbi < seriesBtns.length; sbi++) {
      seriesBtns[sbi].addEventListener("click", function () {
        var sk = this.getAttribute("data-series");
        if (!sk) return;
        if (state.csvSeries[sk]) {
          var cnt = 0;
          for (var x = 0; x < CSV_SERIES_META.length; x++) {
            if (state.csvSeries[CSV_SERIES_META[x].key]) cnt++;
          }
          if (cnt <= 1) { toast(t("toast.keepOneSeries")); return; }
        }
        state.csvSeries[sk] = !state.csvSeries[sk];
        syncSeriesChipsUi();
        try { renderCsvDetailChart(); } catch (e2) { csvDetailPlot = null; }
        updateCsvScrubVisual();
      });
    }

    var dSvg = $("csvDetailSvg");
    function flushScrub() { scrubPending = false; scrubCsvAtClientX(scrubX); }
    dSvg.addEventListener("pointerdown", function (e) {
      csvScrubbing = true;
      if (csvDetailPlot) csvDetailPlot.rect = dSvgRect(dSvg);
      try { dSvg.setPointerCapture(e.pointerId); } catch (_err) {}
      scrubX = e.clientX;
      scrubPending = false;
      scrubCsvAtClientX(scrubX);
    });
    dSvg.addEventListener("pointermove", function (e) {
      if (!csvScrubbing) return;
      scrubX = e.clientX;
      if (scrubPending) return;
      scrubPending = true;
      requestAnimationFrame(flushScrub);
    });
    dSvg.addEventListener("pointerup", function () {
      csvScrubbing = false;
      if (scrubPending) flushScrub();
    });
    dSvg.addEventListener("pointercancel", function () { csvScrubbing = false; scrubPending = false; });
    onEl("csvDetailReadout", "click", function () {
      if (state.csvScrubIdx !== null) {
        state.csvScrubIdx = null;
        updateCsvScrubVisual();
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (!$("modalBackdrop").hidden) { closeModal(); return; }
        if ($("langSheet") && !$("langSheet").hidden) { closeLangSheet(); return; }
        if ($("csvSheet") && !$("csvSheet").hidden) { closeCsvSheet(); return; }
        if (!$("csvModalBackdrop").hidden) closeCsvModal();
      }
    });

    onEl("exportCsvBtn", "click", async function () {
      if (state.busy) return;
      var bn = $("csvSelect").value;
      if (!bn) { toast(t("toast.noCsvExport")); return; }
      if (!isValidCsvName(bn)) { toast(t("err.invalid_filename")); return; }
      setBusy(true);
      try {
        var res = await execAsync(sh("export csv '" + bn + "'"));
        var kv = parseKV(res.out);
        toast(isCmdOk(res, kv) ? t("toast.exportOk", { path: kv.PATH }) : formatCmdError(res, kv, t("toast.exportFail")));
      } finally { setBusy(false); }
    });

    onEl("reloadNodesBtn", "click", async function () {
      if (await loadNodes()) toast(t("toast.nodesRefreshed"));
    });

    onEl("reloadLogBtn", "click", async function () {
      if (await loadLogs()) toast(t("toast.logsRefreshed"));
    });

    onEl("exportLogBtn", "click", async function () {
      if (state.busy) return;
      setBusy(true);
      try {
        var res2 = await execAsync(sh("export log"));
        var kv2 = parseKV(res2.out);
        toast(isCmdOk(res2, kv2) ? t("toast.exportOk", { path: kv2.PATH }) : formatCmdError(res2, kv2, t("toast.exportFail")));
      } finally { setBusy(false); }
    });

    var fBtns = $("logFilters").querySelectorAll(".chip-btn");
    for (var fi = 0; fi < fBtns.length; fi++) {
      fBtns[fi].addEventListener("click", function () {
        for (var x = 0; x < fBtns.length; x++) fBtns[x].classList.remove("active");
        this.classList.add("active");
        state.logFilter = this.getAttribute("data-filter");
        renderLogs();
      });
    }

    onEl("modalCancel", "click", closeModal);
    onEl("modalBackdrop", "click", function (e) {
      if (e.target === $("modalBackdrop")) closeModal();
    });
    onEl("modalConfirm", "click", function () {
      var cb = modalCallback;
      closeModal();
      if (cb) {
        try { cb(); } catch (e) { console.error(e); }
      }
    });
  }

  document.addEventListener("pointerdown", function once() {
    document.removeEventListener("pointerdown", once);
    tryFullscreen();
  }, { passive: true });

  I18N.applyDOM(document);
  I18N.onChange(refreshAllLocalizedDynamicViews);
  initTheme();
  bindEvents();
  bindSwipe();
  resetCsvUiEmpty();
  loadStatus(true).catch(function () {});
  setInterval(function () {
    if (!document.hidden) loadStatus(false);
  }, POLL_MS);
})();
