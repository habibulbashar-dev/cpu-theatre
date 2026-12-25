"""Runs random programs here and in the Unicorn emulator, and compares every register and byte.
Also disassembles every word with Capstone.   pip install unicorn capstone"""
import json, random, re, subprocess, sys
from pathlib import Path
from capstone import CS_ARCH_RISCV, CS_MODE_RISCV32, Cs
from unicorn import UC_ARCH_RISCV, UC_MODE_RISCV32, Uc
from unicorn.riscv_const import UC_RISCV_REG_PC, UC_RISCV_REG_X0

HERE, N, SEED = Path(__file__).parent, int(sys.argv[1]) if len(sys.argv) > 1 else 3000, 2026
R3 = "add sub sll slt sltu xor srl sra or and mul mulh mulhsu mulhu div divu rem remu".split()
I3 = "addi slti sltiu xori ori andi".split()
ODD = [0, 1, -1, 2, 31, 32, 2147483647, -2147483648, 0x55555555, -2147483647, 255, 65535]


def program(r):
    reg = lambda: f"x{r.choice([0, *range(5, 32)])}"
    big = lambda: r.choice(ODD) if r.random() < .5 else r.randint(-2**31, 2**31 - 1)
    out = [".data", "d: .space 256", ".text", "la x3, d", "addi x4, x3, 128"] + [f"li x{i}, {big()}" for i in range(5, 32)]
    n = r.randint(20, 60)
    for i in range(n):
        out.append(f"L{i}:")
        k = r.random()
        if k < .42: out.append(f"{r.choice(R3)} {reg()}, {reg()}, {reg()}")
        elif k < .58: out.append(f"{r.choice(I3)} {reg()}, {reg()}, {r.randint(-2048, 2047)}")
        elif k < .66: out.append(f"{r.choice(['slli', 'srli', 'srai'])} {reg()}, {reg()}, {r.randint(0, 31)}")
        elif k < .82:
            op = r.choice("lb lh lw lbu lhu sb sh sw".split()); s = {"b": 1, "h": 2, "w": 4}[op[1]]
            out.append(f"{op} {reg()}, {r.randrange(-128, 128, s)}(x4)")
        elif k < .92: out.append(f"{r.choice('beq bne blt bge bltu bgeu'.split())} {reg()}, {reg()}, L{r.randint(i + 1, n)}")
        elif k < .95: out.append(f"jal {reg()}, L{r.randint(i + 1, n)}")
        elif k < .97: out.append(f"{r.choice(['lui', 'auipc'])} {reg()}, {r.randint(0, 0xfffff)}")
        else: out += [f"auipc x5, 0", f"jalr {reg()}, 8(x5)"]
    return "\n".join(out + [f"L{n}: nop"])


rnd = random.Random(SEED); jobs = [program(rnd) for _ in range(N)]
got = json.loads(subprocess.run(["node", str(HERE / "run.js")], input=json.dumps(jobs), capture_output=True, text=True, check=True).stdout)
cs = Cs(CS_ARCH_RISCV, CS_MODE_RISCV32); steps = words = 0; seen = set()
ALIAS = {"nop", "li", "mv", "not", "neg", "seqz", "snez", "sltz", "sgtz", "beqz", "bnez", "bltz", "bgez", "blez", "bgtz", "j", "jr", "ret", "sext.w", "negw"}
for src, g in zip(jobs, got):
    assert "errors" not in g, (g, src)
    assert g["end"]["state"] == "done" and g["rewound"], (g["end"], g["rewound"])
    blob = b"".join(w.to_bytes(4, "little") for w in g["words"])
    for ins, text in zip(cs.disasm(blob, 0), g["text"]):
        op = text.split()[0]; seen.add(op); words += 1
        assert ins.mnemonic == op or ins.mnemonic in ALIAS, (ins.mnemonic, ins.op_str, text)
        if ins.mnemonic == op:
            nums = lambda s: [int(v, 0) for v in re.findall(r"(?<![a-z])-?(?:0x[0-9a-f]+|\d+)", s)]
            assert nums(ins.op_str)[-1:] == nums(text.split(" ", 1)[1])[-1:], (ins.op_str, text)
    u = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32); u.mem_map(0, 0x4000); u.mem_write(0, blob); u.reg_write(UC_RISCV_REG_X0 + 2, 0x4000)
    u.emu_start(0, len(blob), count=5000)
    want = [u.reg_read(UC_RISCV_REG_X0 + i) & 0xffffffff for i in range(32)]
    have = [v & 0xffffffff for v in g["end"]["x"]]
    assert want == have, [(i, hex(a), hex(b)) for i, (a, b) in enumerate(zip(want, have)) if a != b]
    assert u.reg_read(UC_RISCV_REG_PC) == g["end"]["pc"]
    assert bytes(u.mem_read(0x1000, 0x3000)).hex() == g["end"]["mem"]
    steps += g["end"]["steps"]
print(f"{N:,} random programs, {steps:,} instructions run, {words:,} words disassembled, {len(seen)} different instructions: all match")
print("also undone to the first instruction, every time")
