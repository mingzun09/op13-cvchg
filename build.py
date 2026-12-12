#!/usr/bin/env python3
"""打包 OnePlus 15 Rust 版 cvchg 模块为可刷入 zip（LF 归一化 + Unix 权限 + ELF64 校验）。"""
import hashlib
import os
import stat
import struct
import subprocess
import sys
import time
import zipfile
from pathlib import Path

PROJECT = Path(__file__).resolve().parent
MOD_ROOT = PROJECT / "产物" / "cvchg"
OUT_DIR = PROJECT / "产物"

TEXT_EXT = {
    ".sh", ".prop", ".ini", ".conf", ".cfg", ".js", ".css", ".html", ".htm",
    ".md", ".txt", ".json", ".yml", ".yaml", ".xml", ".toml",
}
BOM = b"\xef\xbb\xbf"


def is_text(arc: str) -> bool:
    return os.path.splitext(arc)[1].lower() in TEXT_EXT


def read_version() -> tuple[str, str]:
    v, c = "v2.0.0", "100"
    for line in (MOD_ROOT / "module.prop").read_text(encoding="utf-8").splitlines():
        if line.startswith("version="):
            v = line.split("=", 1)[1].strip()
        elif line.startswith("versionCode="):
            c = line.split("=", 1)[1].strip()
    return v, c


def collect_files() -> list[tuple[str, Path]]:
    files: list[tuple[str, Path]] = []
    for path in MOD_ROOT.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(MOD_ROOT).as_posix()
        parts = rel.split("/")
        if parts[0] == "logs":
            continue
        name = path.name
        if name.startswith(".") or name.endswith(("~", ".bak", ".orig", ".swp")):
            continue
        files.append((rel, path))
    files.sort(key=lambda x: (x[0] != "module.prop", x[0]))
    return files


def load_normalized(arc: str, path: Path) -> tuple[bytes, bool]:
    data = path.read_bytes()
    if not is_text(arc):
        return data, False
    changed = False
    if data.startswith(BOM):
        data = data[len(BOM):]
        changed = True
    if b"\r\n" in data:
        data = data.replace(b"\r\n", b"\n")
        changed = True
    if b"\r" in data:
        data = data.replace(b"\r", b"\n")
        changed = True
    return data, changed


def validate_member(arc: str, data: bytes) -> None:
    if arc == "bin/cvchg":
        if len(data) < 64 or data[:6] != b"\x7fELF\x02\x01" or struct.unpack_from("<H", data, 18)[0] != 183:
            raise SystemExit("! bin/cvchg must be a little-endian ELF64 AArch64 executable")
        phoff = struct.unpack_from("<Q", data, 32)[0]
        phsize, phcount = struct.unpack_from("<HH", data, 54)
        if phsize < 4 or phoff + phsize * phcount > len(data):
            raise SystemExit("! invalid ELF program header table in bin/cvchg")
        if any(struct.unpack_from("<I", data, phoff + i * phsize)[0] == 3 for i in range(phcount)):
            raise SystemExit("! dynamic ELF interpreter (PT_INTERP) is not supported for bin/cvchg")
    if arc == "module.prop":
        text = data.decode("utf-8", "replace")
        for k in ("id=", "version=", "versionCode="):
            if not any(l.startswith(k) for l in text.splitlines()):
                raise SystemExit(f"! module.prop 缺少 {k}")
    if arc.endswith(".sh") and not data.startswith(b"#!/system/bin/sh"):
        raise SystemExit(f"! {arc} 首行必须是 #!/system/bin/sh")
    if is_text(arc) and b"\r" in data:
        raise SystemExit(f"! {arc} 归一化后仍含 CR，拒绝打包")


def check_js_syntax() -> None:
    for js in ("webroot/i18n.js", "webroot/app.js"):
        p = MOD_ROOT / js
        if p.is_file():
            try:
                res = subprocess.run(["node", "-c", str(p)], capture_output=True, text=True)
                if res.returncode != 0:
                    raise SystemExit(f"! JS 语法校验失败 ({js}):\n{res.stderr}")
            except FileNotFoundError:
                print("  warn  node 未安装，跳过 JS 语法检查")
                return


def main() -> int:
    ver, code = read_version()
    files = collect_files()
    arc_set = {a for a, _ in files}
    required = {
        "module.prop",
        "customize.sh",
        "service.sh",
        "post-fs-data.sh",
        "uninstall.sh",
        "cvchg.conf",
        "bin/cvchg",
        "bin/webui.sh",
        "webroot/index.html",
        "webroot/i18n.js",
        "webroot/app.js",
        "webroot/style.css",
    }
    missing = required - arc_set
    if missing:
        raise SystemExit(f"! 缺少必需文件: {sorted(missing)}")

    check_js_syntax()

    out_zip = OUT_DIR / f"cvchg-op15-{ver}.zip"
    if out_zip.exists():
        out_zip.unlink()

    now = time.localtime()[:6]
    fixed: list[str] = []
    raw_total = 0

    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for arc, path in files:
            data, changed = load_normalized(arc, path)
            validate_member(arc, data)
            if changed:
                fixed.append(arc)
            zi = zipfile.ZipInfo(arc, date_time=now)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.create_system = 3  # Unix permissions honored by KernelSU/Magisk unzip
            is_exec = arc.endswith(".sh") or (arc.startswith("bin/") and not arc.endswith(".ko"))
            mode = 0o755 if is_exec else 0o644
            zi.external_attr = (stat.S_IFREG | mode) << 16
            zf.writestr(zi, data)
            raw_total += len(data)

    digest = hashlib.sha256(out_zip.read_bytes()).hexdigest()
    (OUT_DIR / f"{out_zip.name}.sha256").write_text(f"{digest}  {out_zip.name}\n", encoding="ascii")

    # Self-check
    with zipfile.ZipFile(out_zip) as zf:
        if zf.testzip() is not None:
            raise SystemExit("! ZIP 自检损坏")
        bad = [i.filename for i in zf.infolist() if is_text(i.filename) and b"\r" in zf.read(i.filename)]
        if bad:
            raise SystemExit(f"! ZIP 文本仍含 CR: {bad}")
        modes = {i.filename: (i.external_attr >> 16) & 0o777 for i in zf.infolist()}

    print(f"built {out_zip}")
    print(f"  version={ver} versionCode={code} files={len(files)} raw={raw_total/1024:.1f} KiB zip={out_zip.stat().st_size/1024:.1f} KiB")
    print(f"  sha256={digest}")
    print(f"  bin/cvchg mode={oct(modes.get('bin/cvchg', 0))}  cvchg.ko={'present' if 'bin/cvchg.ko' in arc_set else 'not bundled (compile against OP15 Linux 6.12 KT)'}")
    if fixed:
        print(f"  normalized CRLF/BOM -> LF ({len(fixed)} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
