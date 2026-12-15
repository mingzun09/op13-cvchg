#!/usr/bin/env python3
"""Generate Kbuild Module.symvers from Android GKI abi.stg (OnePlus 15 android16-6.12)."""
import re
import sys
from pathlib import Path


def parse_abi_stg(stg_text: str) -> list[tuple[int, str]]:
    """Extract (crc, symbol_name) for all defined elf_symbol blocks in abi.stg."""
    results: list[tuple[int, str]] = []
    in_sym = False
    name = None
    is_defined = False
    crc = None

    name_re = re.compile(r'^\s*name:\s*"([^"]+)"\s*$')
    crc_re = re.compile(r'^\s*crc:\s*(0x[0-9a-fA-F]+|\d+)\s*$')

    for line in stg_text.splitlines():
        s = line.strip()
        if s == "elf_symbol {":
            in_sym = True
            name = None
            is_defined = False
            crc = None
            continue
        if not in_sym:
            continue
        if s == "}":
            if is_defined and name is not None and crc is not None and crc != 0:
                results.append((crc, name))
            in_sym = False
            continue
        if s == "is_defined: true":
            is_defined = True
            continue
        m = name_re.match(line)
        if m and name is None:
            name = m.group(1)
            continue
        m = crc_re.match(line)
        if m:
            crc = int(m.group(1), 0)

    return results


def main() -> int:
    if len(sys.argv) != 3:
        sys.stderr.write(f"Usage: {sys.argv[0]} <path/to/abi.stg> <out/Module.symvers>\n")
        return 2
    stg_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2])
    syms = parse_abi_stg(stg_path.read_text(encoding="utf-8"))
    if len(syms) < 1000:
        sys.stderr.write(f"error: parsed too few symbols ({len(syms)}) from {stg_path}\n")
        return 1

    # Verify critical cvchg.c symbols exist
    by_name = {n: c for c, n in syms}
    required = [
        "module_layout",
        "_printk",
        "register_kprobe",
        "unregister_kprobe",
        "param_ops_bool",
        "param_ops_int",
        "param_set_bool",
        "param_get_bool",
        "kstrtoint",
        "alt_cb_patch_nops",
        "memset",
    ]
    missing = [r for r in required if r not in by_name]
    if missing:
        sys.stderr.write(f"error: missing required GKI symbols in {stg_path}: {missing}\n")
        return 1

    lines = [f"{crc:#010x}\t{name}\tvmlinux\tEXPORT_SYMBOL\t\n" for crc, name in syms]
    out_path.write_text("".join(lines), encoding="utf-8", newline="\n")
    print(f"generated {out_path} ({len(syms)} GKI symbols)")
    for r in required:
        print(f"  {by_name[r]:#010x}  {r}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
