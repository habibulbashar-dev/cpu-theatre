/* CPU Theatre: an RV32IM assembler and processor in plain JavaScript.
   Every instruction is assembled to its real 32-bit machine word, stored in memory,
   fetched back and decoded from those bits. Runs in a page or in Node. */
(function (root) {
  "use strict";
  const MEM = 0x4000, DATA = 0x1000;                 // 16 KB: code from 0x0000, data from 0x1000, stack from the top
  const ABI = "zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6".split(" ");
  const REG = new Map(ABI.map((n, i) => [n, i])); REG.set("fp", 8); for (let i = 0; i < 32; i++) REG.set("x" + i, i);
  const hex = (v, n = 4) => "0x" + (v >>> 0).toString(16).padStart(n, "0");

  /* name: [format, opcode, funct3, funct7] */
  const OPS = {};
  "add 0 0,sub 0 32,sll 1 0,slt 2 0,sltu 3 0,xor 4 0,srl 5 0,sra 5 32,or 6 0,and 7 0,mul 0 1,mulh 1 1,mulhsu 2 1,mulhu 3 1,div 4 1,divu 5 1,rem 6 1,remu 7 1".split(",").forEach(s => { const [n, a, b] = s.split(" "); OPS[n] = ["R", 0x33, +a, +b]; });
  "addi 0,slti 2,sltiu 3,xori 4,ori 6,andi 7".split(",").forEach(s => { const [n, a] = s.split(" "); OPS[n] = ["I", 0x13, +a]; });
  OPS.slli = ["SH", 0x13, 1, 0]; OPS.srli = ["SH", 0x13, 5, 0]; OPS.srai = ["SH", 0x13, 5, 32];
  "lb 0,lh 1,lw 2,lbu 4,lhu 5".split(",").forEach(s => { const [n, a] = s.split(" "); OPS[n] = ["L", 0x03, +a]; });
  "sb 0,sh 1,sw 2".split(",").forEach(s => { const [n, a] = s.split(" "); OPS[n] = ["S", 0x23, +a]; });
  "beq 0,bne 1,blt 4,bge 5,bltu 6,bgeu 7".split(",").forEach(s => { const [n, a] = s.split(" "); OPS[n] = ["B", 0x63, +a]; });
  Object.assign(OPS, { lui: ["U", 0x37], auipc: ["U", 0x17], jal: ["J", 0x6f], jalr: ["JR", 0x67, 0], ecall: ["E", 0x73, 0], ebreak: ["E", 0x73, 1] });

  /* ================= assembler ================= */
  class Fault extends Error { constructor(line, text) { super(text); this.line = line; } }

  function cut(line) {                                // drop the comment, keep quoted text
    let q = "";
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === "\\") i++; else if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === "#" || (c === "/" && line[i + 1] === "/")) return line.slice(0, i);
    }
    return line;
  }
  function list(text) {                               // operands, split at commas outside quotes
    const out = []; let q = "", s = "";
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { s += c; if (c === "\\") s += text[++i] || ""; else if (c === q) q = ""; } else if (c === ",") { out.push(s.trim()); s = ""; } else { if (c === '"' || c === "'") q = c; s += c; }
    }
    if (s.trim() || out.length) out.push(s.trim());
    return out;
  }
  const ESC = { n: 10, t: 9, r: 13, 0: 0, "\\": 92, '"': 34, "'": 39 };
  function number(t) {
    let m;
    if (/^[+-]?\d+$/.test(t)) return parseInt(t, 10);
    if (m = t.match(/^([+-]?)0x([0-9a-f_]+)$/i)) return (m[1] === "-" ? -1 : 1) * parseInt(m[2].replace(/_/g, ""), 16);
    if (m = t.match(/^([+-]?)0b([01_]+)$/i)) return (m[1] === "-" ? -1 : 1) * parseInt(m[2].replace(/_/g, ""), 2);
    if (m = t.match(/^'(?:\\(.)|([^\\]))'$/u)) return m[1] !== undefined ? ESC[m[1]] : m[2].codePointAt(0);
    return undefined;
  }

  function assemble(source) {
    const errors = [], items = [], data = [], symbols = new Map(), equ = new Map(), lines = source.split(/\r?\n/);
    let part = "text", pc = 0, dp = DATA; const waiting = [];
    const fail = (n, t) => { throw new Fault(n, t); };
    const value = (t, n) => {
      if (t === undefined || t === "") fail(n, "A number is missing here.");
      const v = number(t); if (v !== undefined) return v;
      const m = t.match(/^([A-Za-z_.$][\w.$]*)\s*(?:([+-])\s*(\w+))?$/);
      if (m) { const base = equ.has(m[1]) ? equ.get(m[1]) : symbols.get(m[1]); if (base !== undefined) return base + (m[2] ? (m[2] === "-" ? -1 : 1) * value(m[3], n) : 0); if (REG.has(m[1])) fail(n, `“${t}” is a register, but a number is needed here.`); fail(n, `There is no label or name called “${m[1]}”.`); }
      fail(n, `“${t}” is not a number I can read.`);
    };
    const reg = (t, n) => { const r = REG.get((t || "").toLowerCase()); if (r === undefined) fail(n, t ? `“${t}” is not a register. Use names such as t0, a0, s1 or x5.` : "A register is missing here."); return r; };
    const want = (a, k, n, how) => { if (a.length !== k) fail(n, `Write it as: ${how}`); };
    const put = (n, op, f, size = 4) => { items.push({ line: n, op, f, addr: pc }); pc += size; };

    /* first pass: places */
    lines.forEach((raw, i) => {
      const n = i + 1;
      try {
        let t = cut(raw).trim(), m;
        while (m = t.match(/^([A-Za-z_.$][\w.$]*)\s*:\s*/)) { if (symbols.has(m[1]) || waiting.some(w => w.name === m[1])) fail(n, `The label “${m[1]}” is used twice.`); if (part === "text") symbols.set(m[1], pc); else waiting.push({ name: m[1] }); t = t.slice(m[0].length); }
        if (!t) return;
        m = t.match(/^(\S+)\s*([\s\S]*)$/); const op = m[1].toLowerCase(), rest = m[2], a = list(rest);
        const place = () => { while (waiting.length) symbols.set(waiting.shift().name, dp); };
        const align = k => { while (dp % k) { data.push(0); dp++; } place(); };
        if (op[0] === ".") {
          if (op === ".text") { place(); part = "text"; } else if (op === ".data") part = "data";
          else if (op === ".globl" || op === ".global" || op === ".section") return;
          else if (op === ".equ" || op === ".eqv" || op === ".set") { want(a, 2, n, ".equ NAME, 10"); equ.set(a[0], value(a[1], n)); }
          else if (part !== "data") fail(n, `${op} belongs under .data`);
          else if (op === ".word" || op === ".half" || op === ".byte") {
            const k = { ".word": 4, ".half": 2, ".byte": 1 }[op]; if (!a.length) fail(n, `Write it as: ${op} 1, 2, 3`); align(k);
            for (const x of a) { const at = data.length; for (let b = 0; b < k; b++) data.push(0); items.push({ late: true, line: n, at, k, x }); dp += k; }
          } else if (op === ".string" || op === ".asciz" || op === ".ascii") {
            place(); if (!/^"[\s\S]*"$/.test(rest.trim())) fail(n, `Write it as: ${op} "your text"`);
            const s = rest.trim().slice(1, -1).replace(/\\(.)/g, (_, c) => { if (!(c in ESC)) fail(n, `\\${c} is not a known escape.`); return String.fromCharCode(ESC[c]); });
            for (const b of new TextEncoder().encode(s)) { data.push(b); dp++; } if (op !== ".ascii") { data.push(0); dp++; }
          } else if (op === ".space" || op === ".zero") { const k = value(a[0], n); if (k < 0 || k > MEM) fail(n, "That space does not fit in memory."); align(4); for (let b = 0; b < k; b++) data.push(0); dp += k; }
          else if (op === ".align") align(2 ** Math.min(8, Math.max(0, value(a[0], n))));
          else fail(n, `I do not know ${op}.`);
          if (dp > MEM) fail(n, "The data does not fit in 16 KB of memory.");
          return;
        }
        if (part !== "text") fail(n, "Instructions belong under .text");
        instruction(op, a, n);
        if (pc > DATA) fail(n, "The program is too long: 1,024 instructions fit.");
      } catch (e) { if (!(e instanceof Fault)) throw e; errors.push({ line: e.line, text: e.message }); }
    });
    while (waiting.length) symbols.set(waiting.shift().name, dp);

    function instruction(op, a, n) {
      const small = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) fail(n, `${what} must be from ${lo.toLocaleString("en")} to ${hi.toLocaleString("en")}.`); return v; };
      const imm = t => small(value(t, n), -2048, 2047, "This number");
      const mem = t => { const m = (t || "").match(/^(.*?)\(\s*([\w]+)\s*\)$/); if (!m) fail(n, `Write the address as an offset and a register, such as 0(sp).`); return [m[1].trim() ? imm(m[1].trim()) : 0, reg(m[2], n)]; };
      const hop = (t, at, lo, hi) => { const known = number(t) === undefined, d = known ? value(t, n) - at : number(t); if (d % 2 || d < lo || d > hi) fail(n, "That jump is too far or lands in the middle of an instruction."); return d; };
      const at = pc, B = (o, r1, r2, t) => put(n, o, () => ({ rs1: reg(r1, n), rs2: reg(r2, n), imm: hop(t, at, -4096, 4094) }));
      const J = (rd, t) => put(n, "jal", () => ({ rd, imm: hop(t, at, -1048576, 1048574) }));
      const I = (o, rd, rs1, f) => put(n, o, () => ({ rd: reg(rd, n), rs1: reg(rs1, n), imm: f() }));
      const R = (o, rd, r1, r2) => put(n, o, () => ({ rd: reg(rd, n), rs1: reg(r1, n), rs2: reg(r2, n) }));
      const d = OPS[op];
      if (d) switch (d[0]) {
        case "R": want(a, 3, n, `${op} t0, t1, t2`); return R(op, ...a);
        case "I": want(a, 3, n, `${op} t0, t1, 5`); return I(op, a[0], a[1], () => imm(a[2]));
        case "SH": want(a, 3, n, `${op} t0, t1, 2`); return I(op, a[0], a[1], () => small(value(a[2], n), 0, 31, "A shift"));
        case "L": want(a, 2, n, `${op} t0, 0(t1)`); return put(n, op, () => { const [o, r] = mem(a[1]); return { rd: reg(a[0], n), rs1: r, imm: o }; });
        case "S": want(a, 2, n, `${op} t0, 0(t1)`); return put(n, op, () => { const [o, r] = mem(a[1]); return { rs2: reg(a[0], n), rs1: r, imm: o }; });
        case "B": want(a, 3, n, `${op} t0, t1, label`); return B(op, ...a);
        case "U": want(a, 2, n, `${op} t0, 0x12345`); return put(n, op, () => ({ rd: reg(a[0], n), imm: small(value(a[1], n), 0, 0xfffff, "This number") }));
        case "J": if (a.length === 1) a.unshift("ra"); want(a, 2, n, "jal ra, label"); { const rd = reg(a[0], n); return J(rd, a[1]); }
        case "JR":
          if (a.length === 1) return put(n, op, () => ({ rd: 1, rs1: reg(a[0], n), imm: 0 }));
          if (a.length === 2) return put(n, op, () => { const [o, r] = mem(a[1]); return { rd: reg(a[0], n), rs1: r, imm: o }; });
          want(a, 3, n, "jalr ra, t0, 0"); return I(op, a[0], a[1], () => imm(a[2]));
        case "E": want(a, 0, n, op); return put(n, op, () => ({}));
      }
      /* shorthand that turns into real instructions */
      const two = how => want(a, 2, n, how), one = how => want(a, 1, n, how);
      switch (op) {
        case "nop": want(a, 0, n, "nop"); return I("addi", "x0", "x0", () => 0);
        case "li": {
          two("li t0, 100"); if (number(a[1]) === undefined && !equ.has((a[1].match(/^[\w.$]+/) || [""])[0])) { if (/^[A-Za-z_.$]/.test(a[1])) fail(n, "li needs a number. For a label, use la."); value(a[1], n); }
          const v = small(value(a[1], n), -2147483648, 4294967295, "This number") | 0, hi = ((v + 0x800) >>> 12) & 0xfffff, lo = (v << 20) >> 20;
          if (hi) put(n, "lui", () => ({ rd: reg(a[0], n), imm: hi })); if (lo || !hi) I("addi", a[0], hi ? a[0] : "x0", () => lo); return;
        }
        case "la": { two("la t0, label"); const base = at, off = () => value(a[1], n) - base; put(n, "auipc", () => ({ rd: reg(a[0], n), imm: ((off() + 0x800) >>> 12) & 0xfffff })); return I("addi", a[0], a[0], () => (off() << 20) >> 20); }
        case "mv": two("mv t0, t1"); return I("addi", a[0], a[1], () => 0);
        case "not": two("not t0, t1"); return I("xori", a[0], a[1], () => -1);
        case "neg": two("neg t0, t1"); return R("sub", a[0], "x0", a[1]);
        case "seqz": two("seqz t0, t1"); return I("sltiu", a[0], a[1], () => 1);
        case "snez": two("snez t0, t1"); return R("sltu", a[0], "x0", a[1]);
        case "sltz": two("sltz t0, t1"); return R("slt", a[0], a[1], "x0");
        case "sgtz": two("sgtz t0, t1"); return R("slt", a[0], "x0", a[1]);
        case "beqz": two("beqz t0, label"); return B("beq", a[0], "x0", a[1]);
        case "bnez": two("bnez t0, label"); return B("bne", a[0], "x0", a[1]);
        case "bltz": two("bltz t0, label"); return B("blt", a[0], "x0", a[1]);
        case "bgez": two("bgez t0, label"); return B("bge", a[0], "x0", a[1]);
        case "blez": two("blez t0, label"); return B("bge", "x0", a[0], a[1]);
        case "bgtz": two("bgtz t0, label"); return B("blt", "x0", a[0], a[1]);
        case "bgt": want(a, 3, n, "bgt t0, t1, label"); return B("blt", a[1], a[0], a[2]);
        case "ble": want(a, 3, n, "ble t0, t1, label"); return B("bge", a[1], a[0], a[2]);
        case "bgtu": want(a, 3, n, "bgtu t0, t1, label"); return B("bltu", a[1], a[0], a[2]);
        case "bleu": want(a, 3, n, "bleu t0, t1, label"); return B("bgeu", a[1], a[0], a[2]);
        case "j": one("j label"); return J(0, a[0]);
        case "call": one("call label"); return J(1, a[0]);
        case "jr": one("jr ra"); return I("jalr", "x0", a[0], () => 0);
        case "ret": want(a, 0, n, "ret"); return I("jalr", "x0", "ra", () => 0);
      }
      fail(n, `I do not know the instruction “${op}”.`);
    }

    /* second pass: bits */
    const code = [];
    for (const it of items) try {
      if (it.late) { const v = value(it.x, it.line), top = 2 ** (8 * it.k); if (v < -top / 2 || v >= top) fail(it.line, `${it.x} does not fit in ${it.k} byte${it.k > 1 ? "s" : ""}.`); for (let b = 0; b < it.k; b++) data[it.at + b] = (v >> (8 * b)) & 255; continue; }
      code.push({ addr: it.addr, line: it.line, word: encode(it.op, it.f()) });
    } catch (e) { if (!(e instanceof Fault)) throw e; errors.push({ line: e.line, text: e.message }); }
    if (!errors.length && !code.length) errors.push({ line: 1, text: "There are no instructions to run yet." });
    errors.sort((x, y) => x.line - y.line);
    return { errors, code, data, symbols, end: pc, dataEnd: dp };
  }

  function encode(op, { rd = 0, rs1 = 0, rs2 = 0, imm = 0 }) {
    const [t, o, f3 = 0, f7 = 0] = OPS[op], b = (hi, lo) => (imm >> lo) & (2 ** (hi - lo + 1) - 1);
    const w = (...p) => p.reduce((s, [v, at]) => s | (v << at), o) >>> 0;
    switch (t) {
      case "R": return w([f7, 25], [rs2, 20], [rs1, 15], [f3, 12], [rd, 7]);
      case "SH": return w([f7, 25], [imm & 31, 20], [rs1, 15], [f3, 12], [rd, 7]);
      case "I": case "L": case "JR": return w([imm & 0xfff, 20], [rs1, 15], [f3, 12], [rd, 7]);
      case "S": return w([b(11, 5), 25], [rs2, 20], [rs1, 15], [f3, 12], [b(4, 0), 7]);
      case "B": return w([b(12, 12), 31], [b(10, 5), 25], [rs2, 20], [rs1, 15], [f3, 12], [b(4, 1), 8], [b(11, 11), 7]);
      case "U": return w([imm & 0xfffff, 12], [rd, 7]);
      case "J": return w([b(20, 20), 31], [b(10, 1), 21], [b(11, 11), 20], [b(19, 12), 12], [rd, 7]);
      case "E": return w([f3, 20]);
    }
  }

  /* ================= decoder ================= */
  const BY = new Map(); for (const [n, [t, o, f3, f7]] of Object.entries(OPS)) BY.set(t === "U" || t === "J" ? o + "" : t === "R" || t === "SH" ? `${o}/${f3}/${f7}` : `${o}/${f3}`, n);
  function decode(w) {
    const o = w & 127, f3 = (w >>> 12) & 7, f7 = w >>> 25, rd = (w >>> 7) & 31, rs1 = (w >>> 15) & 31, rs2 = (w >>> 20) & 31, s = w | 0;
    let op = BY.get(o + "") || BY.get(`${o}/${f3}/${f7}`) || (o !== 0x33 && o !== 0x73 ? BY.get(`${o}/${f3}`) : undefined);
    if (o === 0x73) op = w === 0x73 ? "ecall" : w === 0x100073 ? "ebreak" : undefined;
    if (!op) return null;
    const type = OPS[op][0], r = { op, type, word: w >>> 0, rd: 0, rs1: 0, rs2: 0, imm: 0 };
    if (!"SBE".includes(type)) r.rd = rd; if (!"UJE".includes(type)) r.rs1 = rs1; if ("RSB".includes(type)) r.rs2 = rs2;
    if (type === "I" || type === "L" || type === "JR") r.imm = s >> 20;
    if (type === "SH") r.imm = rs2;
    if (type === "S") r.imm = ((s >> 25) << 5) | rd;
    if (type === "B") r.imm = ((s >> 31) << 12) | (((w >>> 7) & 1) << 11) | (((w >>> 25) & 63) << 5) | (((w >>> 8) & 15) << 1);
    if (type === "U") r.imm = w >>> 12;
    if (type === "J") r.imm = ((s >> 31) << 20) | (((w >>> 12) & 255) << 12) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 1023) << 1);
    return r;
  }
  function print(d, pc) {
    const R = i => ABI[i], to = pc === undefined ? String(d.imm) : hex(pc + d.imm);
    switch (d.type) {
      case "R": return `${d.op} ${R(d.rd)}, ${R(d.rs1)}, ${R(d.rs2)}`;
      case "I": case "SH": return `${d.op} ${R(d.rd)}, ${R(d.rs1)}, ${d.imm}`;
      case "L": case "JR": return `${d.op} ${R(d.rd)}, ${d.imm}(${R(d.rs1)})`;
      case "S": return `${d.op} ${R(d.rs2)}, ${d.imm}(${R(d.rs1)})`;
      case "B": return `${d.op} ${R(d.rs1)}, ${R(d.rs2)}, ${to}`;
      case "U": return `${d.op} ${R(d.rd)}, ${hex(d.imm, 1)}`;
      case "J": return `${d.op} ${R(d.rd)}, ${to}`;
      default: return d.op;
    }
  }

  /* ================= processor ================= */
  const high = (a, b) => Number(BigInt.asIntN(32, (a * b) >> 32n)), S = v => BigInt(v | 0), U = v => BigInt(v >>> 0);
  const ALU = {
    add: (a, b) => a + b, sub: (a, b) => a - b, sll: (a, b) => a << (b & 31), slt: (a, b) => +(a < b), sltu: (a, b) => +(a >>> 0 < b >>> 0),
    xor: (a, b) => a ^ b, srl: (a, b) => a >>> (b & 31), sra: (a, b) => a >> (b & 31), or: (a, b) => a | b, and: (a, b) => a & b,
    mul: Math.imul, mulh: (a, b) => high(S(a), S(b)), mulhsu: (a, b) => high(S(a), U(b)), mulhu: (a, b) => high(U(a), U(b)),
    div: (a, b) => b === 0 ? -1 : a / b, divu: (a, b) => b === 0 ? -1 : Math.floor((a >>> 0) / (b >>> 0)),
    rem: (a, b) => b === 0 ? a : a % b, remu: (a, b) => b === 0 ? a : (a >>> 0) % (b >>> 0),
    beq: (a, b) => +(a === b), bne: (a, b) => +(a !== b), blt: (a, b) => +(a < b), bge: (a, b) => +(a >= b), bltu: (a, b) => +(a >>> 0 < b >>> 0), bgeu: (a, b) => +(a >>> 0 >= b >>> 0)
  };

  class CPU {
    constructor(program) {
      this.program = program; this.mem = new Uint8Array(MEM); this.x = new Int32Array(32); this.pc = 0; this.out = ""; this.state = "ready"; this.why = ""; this.count = 0;
      const v = new DataView(this.mem.buffer); this.view = v;
      for (const c of program.code) v.setUint32(c.addr, c.word, true);
      this.mem.set(program.data, DATA); this.x[2] = MEM;
    }
    stop(state, why) { this.state = state; this.why = why; }

    /* Runs one instruction. Returns a full account of it, with what is needed to undo it, or null. */
    step() {
      if (this.state === "done" || this.state === "error") return null;
      const { x, view, pc } = this, end = this.program.end;
      if (pc === end) { this.stop("done", "The program reached its last line."); return null; }
      if (pc < 0 || pc > end || pc % 4) { this.stop("error", `The program jumped to ${hex(pc)}, where there is no instruction.`); return null; }
      const d = decode(view.getUint32(pc, true)); if (!d) { this.stop("error", `The bits at ${hex(pc)} are not an instruction.`); return null; }
      const { op, type } = d, a = x[d.rs1], b = x[d.rs2];
      const t = { ...d, pc, a, b, next: pc + 4, wb: null, mem: null, taken: false, print: "", outWas: this.out.length, x: 0, y: 0, alu: 0, how: "add" };
      let res = null;
      if (type === "R") { t.x = a; t.y = b; t.how = op; }
      else if (type === "I" || type === "SH") { t.x = a; t.y = d.imm; t.how = { sltiu: "sltu" }[op] || op.replace(/i$/, ""); }
      else if (type === "L" || type === "S" || type === "JR") { t.x = a; t.y = d.imm; }
      else if (type === "B") { t.x = a; t.y = b; t.how = op; }
      else if (type === "U") { t.x = op === "lui" ? 0 : pc; t.y = d.imm << 12; }
      else if (type === "J") { t.x = pc; t.y = d.imm; }
      if (type !== "E") t.alu = ALU[t.how](t.x, t.y) | 0;

      if ("RIU".includes(type) || type === "SH") res = t.alu;
      if (type === "B") { t.taken = !!t.alu; if (t.taken) t.next = pc + d.imm; }
      if (type === "J" || type === "JR") { res = pc + 4; t.taken = true; t.next = type === "J" ? t.alu : t.alu & ~1; }
      if (type === "L" || type === "S") {
        const size = [1, 2, 4][d.word >>> 12 & 3], at = t.alu;
        if (at < 0 || at + size > MEM) { this.stop("error", `${op} asked for address ${hex(at)}, which is outside memory (0x0000 to ${hex(MEM - 1)}).`); return null; }
        if (at % size) { this.stop("error", `${op} needs an address that divides by ${size}, but got ${hex(at)}.`); return null; }
        if (type === "S" && at < end) { this.stop("error", `${op} would write over the program itself at ${hex(at)}.`); return null; }
        const old = this.mem.slice(at, at + size);
        if (type === "L") res = { lb: () => view.getInt8(at), lh: () => view.getInt16(at, true), lw: () => view.getInt32(at, true), lbu: () => view.getUint8(at), lhu: () => view.getUint16(at, true) }[op]();
        else { if (size === 1) view.setUint8(at, b); else if (size === 2) view.setUint16(at, b, true); else view.setInt32(at, b, true); }
        t.mem = { kind: type === "L" ? "read" : "write", at, size, old, value: type === "L" ? res : size === 4 ? b : b & (size === 1 ? 255 : 65535) };
      }
      let quit = "";
      if (op === "ebreak") t.pause = true;
      if (op === "ecall") {
        const call = x[17], v = x[10]; t.call = call; t.arg = v;
        if (call === 1) t.print = String(v); else if (call === 11) t.print = String.fromCodePoint(v & 0xff); else if (call === 34) t.print = hex(v, 8);
        else if (call === 4) { let e = v; if (v < 0 || v >= MEM) { this.stop("error", `ecall 4 was given ${hex(v)}, which is outside memory.`); return null; } while (e < MEM && this.mem[e]) e++; t.print = new TextDecoder().decode(this.mem.slice(v, e)); }
        else if (call === 10 || call === 93) quit = "The program asked to stop.";
        else { this.stop("error", `ecall does not know service ${call}. Put 1, 4, 10, 11 or 34 in a7.`); return null; }
        this.out += t.print;
      }
      if (res !== null) { t.wb = { rd: d.rd, value: d.rd ? res | 0 : 0, old: x[d.rd], tried: res | 0 }; if (d.rd) x[d.rd] = res; }
      this.pc = t.next; this.count++; this.state = "running"; if (quit) this.stop("done", quit);
      return t;
    }
    undo(t) {
      if (t.wb && t.wb.rd) this.x[t.wb.rd] = t.wb.old;
      if (t.mem && t.mem.kind === "write") this.mem.set(t.mem.old, t.mem.at);
      this.out = this.out.slice(0, t.outWas); this.pc = t.pc; this.count--; this.state = this.count ? "running" : "ready"; this.why = "";
    }
  }

  const api = { assemble, encode, decode, print, CPU, ABI, OPS, MEM, DATA, hex };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Theatre = api;
})(typeof self !== "undefined" ? self : globalThis);
