// SPDX-License-Identifier: GPL-2.0-only
// cvchg — OnePlus 15 (SM8850) multi-protocol constant-voltage charging controller (Rust).

mod config;
mod control;
mod netlink;
mod power;
mod service;
mod sys;
mod webui;

use std::process::ExitCode;

use crate::control::run_controller;
use crate::netlink::wait_for_charger;
use crate::service::{run_post_fs_data, run_service, run_service_daemon, run_uninstall};
use crate::sys::{SysEnv, MODULE_VERSION};
use crate::webui::dispatch_webui;

fn usage_text() -> String {
    format!(
        "cvchg {} — OnePlus 15 multi-protocol constant-voltage charging controller\n\
         Usage:\n  \
           cvchg run              Run constant-voltage & thermal controller\n  \
           cvchg wait [0|1]       Zero-polling netlink USB plug listener (default 1)\n  \
           cvchg service          Boot daemon (insmod + wait + run + failsafe guard)\n  \
           cvchg service-daemon   Spawn detached background service daemon (reparented)\n  \
           cvchg post-fs-data     Early boot stale state cleanup\n  \
           cvchg uninstall        Stop service, restore nodes/hooks, rmmod\n  \
           cvchg webui <cmd> ...  WebUI backend CLI (status/nodes/diag/set_conf/...)\n  \
           cvchg --version        Print version\n  \
           cvchg --help           Show this help\n",
        MODULE_VERSION
    )
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let sub = args.get(1).map(|s| s.as_str()).unwrap_or("");
    let env = SysEnv::from_env();

    let rc = match sub {
        "run" => run_controller(env),
        "wait" => {
            let target = args.get(2).map(|s| s.as_str()) != Some("0");
            wait_for_charger(&env.usb_online_file, target)
        }
        "service" => run_service(env),
        "service-daemon" => run_service_daemon(env),
        "post-fs-data" => run_post_fs_data(env),
        "uninstall" => run_uninstall(env),
        "webui" => {
            let (code, output) = dispatch_webui(&env, &args[2..]);
            print!("{}", output);
            code
        }
        "--version" | "-V" | "version" => {
            println!("cvchg {} (Rust / OnePlus 15 SM8850)", MODULE_VERSION);
            0
        }
        "--help" | "-h" | "help" => {
            print!("{}", usage_text());
            0
        }
        _ => {
            eprint!("{}", usage_text());
            2
        }
    };

    ExitCode::from((rc & 0xff) as u8)
}

#[cfg(test)]
mod tests {
    use crate::config::{conf_update_keys, conf_write_default, Config};
    use crate::control::{
        compute_eff_thresholds, compute_eff_thresholds_with_ladder, compute_pps_envelope,
        GaugeTracker, PidState, ThermalState,
    };
    use crate::netlink::uevent_is_power_supply;
    use crate::power::{cap_for_proto_with_imax, cap_from_power};
    use crate::sys::{
        classify_module_argv, has_other_service_in_tree, is_valid_cell_vbat_mv, normalize_dir,
        read_battery_log, SysEnv, VOT_NODES,
    };
    use crate::webui::{dispatch_webui, validate_csv_name};
    use std::collections::HashMap;
    use std::fs;
    use std::path::PathBuf;

    fn make_temp_env(name: &str) -> (PathBuf, SysEnv) {
        let base = std::env::temp_dir().join(format!(
            "cvchg_test_{}_{}",
            name,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        let mod_dir = base.join("mod");
        let log_dir = mod_dir.join("logs");
        let vot_dir = base.join("vot");
        let batt_dir = base.join("batt");
        let common_dir = base.join("common");
        let param_dir = base.join("params");
        let thermal_dir = base.join("thermal");
        let export_dir = base.join("export");
        fs::create_dir_all(&log_dir).unwrap();
        fs::create_dir_all(&batt_dir).unwrap();
        fs::create_dir_all(&common_dir).unwrap();
        fs::create_dir_all(&param_dir).unwrap();
        fs::create_dir_all(thermal_dir.join("thermal_zone42")).unwrap();
        fs::create_dir_all(&export_dir).unwrap();

        for &v in VOT_NODES.iter().chain(["PLC_FORCE_BUCK", "WIRED_CHARGING_DISABLE"].iter()) {
            let vd = vot_dir.join(v);
            fs::create_dir_all(&vd).unwrap();
            fs::write(vd.join("force_active"), "0\n").unwrap();
            fs::write(vd.join("force_val"), "0\n").unwrap();
            fs::write(vd.join("status"), format!("{}: effective=0\n", v)).unwrap();
        }
        fs::write(
            vot_dir.join("UFCS_CURR/status"),
            "UFCS_CURR: ADAPTER_IMAX_VOTER: en=1, v=10900\nUFCS_CURR: effective=10900\n",
        )
        .unwrap();
        fs::write(batt_dir.join("mmi_charging_enable"), "1\n").unwrap();
        fs::write(
            batt_dir.join("battery_log_head"),
            ",batt_temp,shell_temp,vbat_mv,vbat_min_mv,ibat_ma,batt_soc,ui_soc,wired_online,charge_type,notify_code,wired_ibus_ma,wired_vbus_mv,smooth_soc,led_on,fv_mv,fcc_ma,wired_icl_ma,mmi_chg,batt_soh,batt_rm,batt_fcc\n",
        )
        .unwrap();
        fs::write(
            batt_dir.join("battery_log_content"),
            ",385,372,4420,4418,-6800,62,64,1,15,0,3400,10800,64,1,4560,7300,3000,1,99,4500,7250\n",
        )
        .unwrap();
        fs::write(common_dir.join("adapter_power"), "120000\n").unwrap();
        fs::write(common_dir.join("cpa_power"), "120000\n").unwrap();
        fs::write(common_dir.join("plc"), "status=2\n").unwrap();
        fs::write(common_dir.join("usb_online"), "1\n").unwrap();
        fs::write(thermal_dir.join("thermal_zone42/type"), "shell_back\n").unwrap();
        fs::write(thermal_dir.join("thermal_zone42/emul_temp"), "0\n").unwrap();
        fs::write(thermal_dir.join("thermal_zone42/temp"), "37200\n").unwrap();
        fs::write(base.join("modules"), "cvchg 16384 0 - Live 0x0\n").unwrap();
        fs::write(param_dir.join("full_hook"), "N\n").unwrap();
        fs::write(param_dir.join("ladder_hook"), "N\n").unwrap();
        fs::write(param_dir.join("warm_hook"), "0\n").unwrap();
        fs::write(param_dir.join("pdo_hook"), "N\n").unwrap();
        fs::write(param_dir.join("puc_stat"), "10 2 1 0 1 888 0 0\n").unwrap();
        fs::write(param_dir.join("full_stat"), "50 3 1\n").unwrap();
        fs::write(param_dir.join("warm_stat"), "1 1 1 440 1 0 0 0 20 2 0\n").unwrap();
        fs::write(param_dir.join("pdo_stat"), "1 456 24 21 312 1 0 0 0\n").unwrap();
        fs::write(mod_dir.join("module.prop"), "id=cvchg\nversion=v2.0.0\nversionCode=100\n")
            .unwrap();

        let env = SysEnv {
            conf_path: mod_dir.join("cvchg.conf"),
            mod_dir,
            log_dir,
            vot_dir,
            batt_dir: batt_dir.clone(),
            adp_file: common_dir.join("adapter_power"),
            cpa_file: common_dir.join("cpa_power"),
            mmi_file: batt_dir.join("mmi_charging_enable"),
            head_file: batt_dir.join("battery_log_head"),
            content_file: batt_dir.join("battery_log_content"),
            cvchg_param_dir: param_dir,
            usb_online_file: common_dir.join("usb_online"),
            plc_file: common_dir.join("plc"),
            thermal_root: thermal_dir,
            proc_modules: base.join("modules"),
            export_dir,
            dry_run: false,
        };
        assert!(conf_write_default(&env, false));
        (base, env)
    }

    #[test]
    fn test_op15_power_cap_120w_ufcs_and_55w_pps() {
        assert_eq!(cap_from_power(120_000), 10909);
        assert_eq!(cap_from_power(55_000), 5000);
        // OnePlus 15 120W UFCS: ADAPTER_IMAX_VOTER = 10900 clamps 10909 -> 10900
        let ufcs = cap_for_proto_with_imax(15, 120_000, 120_000, 13700, 5000, 10900).unwrap();
        assert_eq!(ufcs.cap_ma, 10900);
        // >100W head with stale 9100 DT cap: ignored so 120W/150W isn't artificially pinned at 9100
        let ufcs_150 = cap_for_proto_with_imax(15, 150_000, 150_000, 13700, 5000, 9100).unwrap();
        assert_eq!(ufcs_150.cap_ma, 13636);
        // 55W PPS capped by PPS_CAP_MAX=5000
        let pps = cap_for_proto_with_imax(8, 65_000, 55_000, 13700, 5000, 0).unwrap();
        assert_eq!(pps.cap_ma, 5000);
    }

    #[test]
    fn test_config_validation_and_comment_preserving_update() {
        let (base, env) = make_temp_env("cfg");
        let cfg = Config::parse_file(&env.conf_path);
        assert!(cfg.validate().is_ok());

        // All protocols disabled rejected
        let mut bad = cfg.clone();
        bad.ufcs_enable = 0;
        bad.vooc_enable = 0;
        bad.pps_enable = 0;
        assert_eq!(bad.validate().unwrap_err().code, "all_protocols_disabled");
        assert!(!bad.enforce_protocol_safety());
        assert_eq!(bad.pps_enable, 1);

        // PPS setpoint > 4490 without ladder hook rejected
        let mut bad2 = cfg.clone();
        bad2.ladder_hook_enable = 0;
        bad2.pps_setpoint = 4550;
        assert_eq!(bad2.validate().unwrap_err().code, "pps_sp_needs_ladder");

        // Update commented key uncomments in-place and preserves surrounding comments
        assert!(conf_update_keys(
            &env,
            &["THERMAL_TARGET=435".to_string(), "FULL_HOOK_ENABLE=1".to_string()],
            false
        ));
        let txt = fs::read_to_string(&env.conf_path).unwrap();
        assert!(txt.contains("THERMAL_TARGET=435\n"));
        assert!(txt.contains("FULL_HOOK_ENABLE=1\n"));
        assert!(txt.contains("# ---- 智能温控"));
        let reparsed = Config::parse_file(&env.conf_path);
        assert_eq!(reparsed.thermal_target, 435);
        assert_eq!(reparsed.full_hook_enable, 1);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_thermal_velocity_pi_control() {
        let mut th = ThermalState::default();
        // Cold start at 38.0C, target 45.0C, cap 10900
        let c1 = th.step(380, 10900, 910, 450, 10_000, false, false, true, 6000);
        assert_eq!(c1, 10900);
        // Simulate rising temperature over 25 seconds to 46.5C (+1.5C overheat)
        for step in 1..=5 {
            let ts = 10_000 + step * 5000;
            let temp = 380 + (step as i64) * 17; // 397..465
            th.step(temp, 10900, 910, 450, ts, false, false, true, 6000);
        }
        assert!(th.ceil < 10900, "thermal ceiling must derate on overheat");
        assert!(th.pred >= 465, "predicted temp must extrapolate upward only");
    }

    #[test]
    fn test_pid_and_pps_envelope_and_thresholds() {
        let cfg = Config::default();
        let eff_pps = compute_eff_thresholds(&cfg, 8);
        assert_eq!(eff_pps.setpoint, 4550);
        assert_eq!(eff_pps.ladder_mv, 4565);

        let eff_ufcs = compute_eff_thresholds(&cfg, 15);
        assert_eq!(eff_ufcs.setpoint, 4560);
        assert_eq!(eff_ufcs.ladder_mv, 4570);

        let mut g = GaugeTracker::default();
        g.update(4535, 3200, 1000);
        g.update(4548, 3200, 2000); // fresh, dv=+13 >= 10, 4548+13 >= 4550 -> pre-brake!
        let env_ma = compute_pps_envelope(&eff_pps, &g, 8, 4548, 3200, 80, false, true);
        assert_eq!(env_ma, 2950);

        let mut pid = PidState::default();
        let out = pid.step(
            &cfg, &eff_pps, &g, 8, 4548, 3200, 80, false, false, 5000, 5000, 1000, env_ma, 3500,
            3500,
        );
        assert!(out.target_current <= env_ma);
        assert!(out.should_write);
    }

    #[test]
    fn test_netlink_uevent_matcher_and_csv_validator() {
        let pkt = b"change@/devices/platform/usb\0ACTION=change\0SUBSYSTEM=power_supply\0POWER_SUPPLY_ONLINE=1\0";
        assert!(uevent_is_power_supply(pkt));
        let other = b"change@/devices/virtual/thermal\0SUBSYSTEM=thermal\0";
        assert!(!uevent_is_power_supply(other));

        assert!(validate_csv_name("cvchg-run-1700000000.csv"));
        assert!(validate_csv_name("cvchg-run-1700000000.csv.gz"));
        assert!(!validate_csv_name("../cvchg-run-1.csv"));
        assert!(!validate_csv_name("cvchg-run-abc.csv"));
    }

    #[test]
    fn test_webui_end_to_end_on_fake_op15_sysfs() {
        let (base, env) = make_temp_env("webui");
        let blog = read_battery_log(&env).unwrap();
        assert_eq!(blog.vbat_mv, 4420);
        assert_eq!(blog.ibat_ma, 6800);
        assert!(!blog.discharging);
        assert_eq!(blog.charge_type, 15);
        assert_eq!(blog.batt_fcc, 7250);

        // status
        let (rc, out) = dispatch_webui(&env, &["status".into()]);
        assert_eq!(rc, 0);
        assert!(out.contains("RESULT=ok\n"));
        assert!(out.contains("DYN_CAP=10900\n"));
        assert!(out.contains("PACK_MW=60112\n"));
        assert!(out.contains("PDO_STAT=1 456 24 21 312 1 0 0 0\n"));

        // set_conf
        let (rc, out) = dispatch_webui(
            &env,
            &["set_conf".into(), "THERMAL_TARGET=440".into(), "PPS_ENABLE=0".into()],
        );
        assert_eq!(rc, 0);
        assert!(out.contains("RESULT=ok\n"));
        assert!(out.contains("REPLUG_REQUIRED=1\n"));
        assert_eq!(
            fs::read_to_string(env.vot_dir.join("PPS_DISABLE/force_val"))
                .unwrap()
                .trim(),
            "1"
        );

        // Write a 200-row CSV and verify csv_read downsampling + Ah/Wh + delete
        let csv_name = "cvchg-run-1735000000.csv";
        let mut csv_buf = String::from("epoch,soc,vbat_mv,ibat_ma,temp01,vbus_mv,chgtype,target_ma,note\n");
        for i in 0..200 {
            let ts = 1735000000 + i * 5;
            let soc = 20 + (i * 60 / 200);
            let vbat = 4200 + i;
            let ibat = 8000 - i * 20;
            let note = if i == 100 { "CV_ONLY" } else { "adj=1 err=20 int=5" };
            csv_buf.push_str(&format!(
                "{}.000000000,{},{},{},{},10800,15,{},{}\n",
                ts,
                soc,
                vbat,
                ibat,
                380 + (i / 10),
                ibat,
                note
            ));
        }
        fs::write(env.log_dir.join(csv_name), &csv_buf).unwrap();

        let (rc, out) = dispatch_webui(&env, &["csv_read".into(), csv_name.into()]);
        assert_eq!(rc, 0);
        assert!(out.contains("ROWS=200\n"));
        assert!(out.contains("CV_ONLY_SOC=50\n"));
        let body = out.split("---BEGIN---\n").nth(1).unwrap();
        let downsampled_count = body.lines().count();
        assert_eq!(downsampled_count, 160);

        let (rc, out) = dispatch_webui(&env, &["csv_delete".into(), csv_name.into()]);
        assert_eq!(rc, 0);
        assert!(out.contains("RESULT=ok\n"));
        assert!(!env.log_dir.join(csv_name).exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_other_service_excludes_ancestors_and_descendants() {
        let mut ppid = HashMap::new();
        // Tree: 1 -> 100(ksud) -> 200(sh service.sh) -> 300(self: cvchg service)
        ppid.insert(100, 1);
        ppid.insert(200, 100);
        ppid.insert(300, 200);
        // Self parent/ancestor must never cause self to think another service is running
        assert!(!has_other_service_in_tree(300, &[200], &ppid));
        // Descendant of self must also be excluded
        ppid.insert(301, 300);
        assert!(!has_other_service_in_tree(300, &[200, 301], &ppid));
        // Separate sibling/unrelated service process (pid=400) MUST be detected
        ppid.insert(400, 1);
        assert!(has_other_service_in_tree(300, &[200, 400], &ppid));
    }

    #[test]
    fn test_classify_module_argv_and_trailing_slash() {
        assert_eq!(
            normalize_dir(PathBuf::from("/data/adb/modules/cvchg/")),
            PathBuf::from("/data/adb/modules/cvchg")
        );
        assert_eq!(normalize_dir(PathBuf::from("/")), PathBuf::from("/"));

        let md = "/data/adb/modules/cvchg/";
        assert_eq!(
            classify_module_argv(
                md,
                &[
                    "/data/adb/modules/cvchg/bin/cvchg".into(),
                    "service".into()
                ]
            ),
            Some("service")
        );
        assert_eq!(
            classify_module_argv(
                md,
                &["/data/adb/modules/cvchg/bin/cvchg".into(), "run".into()]
            ),
            Some("run")
        );
        assert_eq!(
            classify_module_argv(
                md,
                &["/data/adb/modules/cvchg/bin/cvchg".into(), "wait".into()]
            ),
            Some("wait")
        );
        // Must NOT misclassify service-daemon or webui status as running daemon
        assert_eq!(
            classify_module_argv(
                md,
                &[
                    "/data/adb/modules/cvchg/bin/cvchg".into(),
                    "service-daemon".into()
                ]
            ),
            None
        );
        assert_eq!(
            classify_module_argv(
                md,
                &[
                    "/data/adb/modules/cvchg/bin/cvchg".into(),
                    "webui".into(),
                    "status".into()
                ]
            ),
            None
        );
        // Wrapper sh service.sh is recognized, while `sh -c ...` is ignored
        assert_eq!(
            classify_module_argv(
                md,
                &["sh".into(), "/data/adb/modules/cvchg/service.sh".into()]
            ),
            Some("service")
        );
        assert_eq!(
            classify_module_argv(
                md,
                &[
                    "sh".into(),
                    "-c".into(),
                    "ps | grep /data/adb/modules/cvchg/service.sh".into()
                ]
            ),
            None
        );
    }

    #[test]
    fn test_vbat_sanity_guard_and_pps_no_ko_clamp() {
        assert!(is_valid_cell_vbat_mv(4420));
        assert!(!is_valid_cell_vbat_mv(8840));
        assert!(!is_valid_cell_vbat_mv(4420000));
        assert!(!is_valid_cell_vbat_mv(0));

        let cfg = Config::default(); // PPS_SETPOINT=4550
        let with_ko = compute_eff_thresholds_with_ladder(&cfg, 8, true);
        assert_eq!(with_ko.setpoint, 4550);
        let without_ko = compute_eff_thresholds_with_ladder(&cfg, 8, false);
        assert_eq!(without_ko.setpoint, 4465);
        // UFCS stays untouched at 4560mV
        let ufcs_without_ko = compute_eff_thresholds_with_ladder(&cfg, 15, false);
        assert_eq!(ufcs_without_ko.setpoint, 4560);
    }
}
