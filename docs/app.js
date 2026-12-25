"use strict";
{
const { assemble, print, CPU, ABI, MEM, DATA, hex } = Theatre;
const $ = id => document.getElementById(id), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const KEEP = 50000, LIMIT = 1000000;
let program = null, cpu = null, trail = [], act = -1, timer = 0, playing = false, base = 10, dirty = true, limitHit = false;
const code = $("code");

/* ---------- words ---------- */
const num = v => String(v).replace("-", "−"), addr = v => hex(v, 4), val = v => base === 16 ? hex(v, 8) : num(v), R = i => ABI[i];
const SIGN = { add: "+", sub: "−", mul: "×", div: "÷", divu: "÷", rem: "mod", remu: "mod", and: "and", or: "or", xor: "xor", sll: "<<", srl: ">>", sra: ">>", slt: "<", sltu: "<", beq: "=", bne: "≠", blt: "<", bge: "≥", bltu: "<", bgeu: "≥", mulh: "×", mulhu: "×", mulhsu: "×" };
const TEST = { beq: "equals", bne: "differs from", blt: "is less than", bge: "is at least", bltu: "is less than", bgeu: "is at least", slt: "is less than", sltu: "is less than" };
const unsigned = t => /u$/.test(t.how) && t.how !== "mulhsu" || t.how === "sltu";
const side = (t, v) => t.type === "J" || t.op === "auipc" ? addr(v) : unsigned(t) ? num(v >>> 0) : num(v);
const isAddress = t => "LSJ".includes(t.type) || t.type === "JR" || t.op === "auipc";
const uses = t => { const r = []; if (!"UJE".includes(t.type)) r.push([t.rs1, t.a]); if ("RSB".includes(t.type) && t.rs2 !== t.rs1) r.push([t.rs2, t.b]); return r; };
const JOB = { R: "two registers", I: "a register and a number", SH: "a register and a shift", L: "read from memory", S: "write to memory", B: "jump if true", U: "a large number", J: "jump", JR: "jump to a register", E: "ask the system" };

function line(t, k) {
  if (k === 0) return `The program counter says ${addr(t.pc)}. Memory hands over the instruction stored there: ${hex(t.word, 8)}.`;
  if (k === 1) {
    if (t.op === "ecall") return `The bits mean ecall: ask the system for a service. Register a7 holds ${num(t.call)} and a0 holds ${num(t.arg)}.`;
    const u = uses(t), s = `The bits mean ${print(t, t.pc)}.`, n = "ISHLJRU".includes(t.type) ? ` The number ${t.type === "U" ? hex(t.imm, 1) : num(t.imm)} is inside the instruction.` : "";
    return s + (u.length ? ` The registers give ${u.map(([r, v]) => `${R(r)} = ${num(v)}`).join(" and ")}.` : "") + (t.type === "SH" ? ` The shift is ${num(t.imm)}.` : n);
  }
  if (k === 2) {
    if (t.type === "E") return t.op === "ebreak" ? "ebreak pauses the show here." : "The ALU rests. The system does this job.";
    if (t.op === "lui") return `The ALU moves the number up by 12 bits and gets ${num(t.alu)}.`;
    if (t.type === "B") return `The ALU asks if ${side(t, t.x)} ${TEST[t.op]} ${side(t, t.y)}. ${t.taken ? "Yes, so the program will jump." : "No, so the program carries on."}`;
    if (t.how === "slt" || t.how === "sltu") return `The ALU asks if ${side(t, t.x)} ${TEST[t.how]} ${side(t, t.y)}. ${t.alu ? "Yes, so the answer is 1." : "No, so the answer is 0."}`;
    if (isAddress(t)) return `The ALU adds ${side(t, t.x)} and ${num(t.y)} and gets the address ${addr(t.alu)}.`;
    if (t.how === "add" && t.y === 0) return `The ALU adds 0, which passes ${num(t.x)} through unchanged.`;
    if (/^(div|rem)/.test(t.how) && t.y === 0) return `Dividing by zero does not stop RISC-V. The rule is that the answer is ${num(t.alu)}.`;
    if (/^mulh/.test(t.how)) return `The ALU multiplies ${side(t, t.x)} by ${side(t, t.y)} and keeps the upper 32 bits: ${num(t.alu)}.`;
    return `The ALU works out ${side(t, t.x)} ${SIGN[t.how]} ${side(t, t.how[0] === "s" && t.how !== "sub" ? t.y & 31 : t.y)} and gets ${num(t.alu)}.`;
  }
  if (k === 3) {
    if (!t.mem) return "This instruction does not touch memory, so memory rests.";
    const what = { 1: "one byte", 2: "two bytes", 4: "one word" }[t.mem.size];
    return t.mem.kind === "read" ? `Memory reads ${what} at ${addr(t.mem.at)} and finds ${num(t.mem.value)}.` : `Memory stores ${num(t.mem.value)} at ${addr(t.mem.at)}, using ${what}.`;
  }
  const bits = [];
  if (t.wb) bits.push(t.wb.rd ? `${R(t.wb.rd)} becomes ${"JJR".includes(t.type) ? addr(t.wb.value) : num(t.wb.value)}.` : t.type === "J" || t.type === "JR" ? "This jump keeps no return address." : "The result is dropped, because register zero is always 0.");
  if (t.op === "ecall") bits.push(t.call === 10 || t.call === 93 ? "" : `“${t.print.replace(/\n/g, "↵")}” appears in the output.`);
  if (t.taken) bits.push(`The program counter jumps to ${addr(t.next)}.`); else bits.push(`The program counter moves on to ${addr(t.next)}.`);
  return bits.filter(Boolean).join(" ");
}

/* ---------- what the stage shows ---------- */
function scene(t, k) {
  const v = { on: [], moves: [], text: { pc: addr(t ? (k === 4 ? t.next : t.pc) : cpu ? cpu.pc : 0), dec: ["waiting", ""], reg: [], alu: ["waiting"], mem: ["waiting"] } };
  if (!t) return v;
  const x = v.text, wb = t.wb && t.wb.rd ? t.wb : null, answer = isAddress(t) ? addr(t.alu) : num(t.alu);
  if (k >= 1) x.dec = [print(t, t.pc), JOB[t.type]];
  if (k >= 1) x.reg = (t.op === "ecall" ? [[17, t.call], [10, t.arg]] : uses(t)).map(([r, q]) => [R(r), val(q)]);
  if (k === 4 && wb) x.reg = [...x.reg.filter(r => r[0] !== R(wb.rd)), [R(wb.rd), val(wb.value)]];
  if (k >= 2) x.alu = t.type === "E" ? ["resting"] : [`${side(t, t.x)} ${SIGN[t.how]} ${side(t, t.y)}`, t.type === "B" ? (t.taken ? "yes" : "no") : answer];
  if (k === 0) x.mem = [addr(t.pc), hex(t.word, 8)]; else if (k >= 3) x.mem = t.mem ? [addr(t.mem.at), num(t.mem.value)] : ["resting"];
  if (k === 0) { v.on = ["pc", "mem"]; v.moves = [["pcmem", addr(t.pc)], ["memdec", hex(t.word, 8)]]; }
  if (k === 1) { v.on = ["dec"]; if (x.reg.length) { v.on.push("reg"); v.moves.push(["decreg", ""]); } }
  if (k === 2 && t.type !== "E") {
    v.on = ["alu"]; if (!"UJ".includes(t.type)) v.moves.push(["rega", num(t.a)]);
    if (t.type === "R" || t.type === "B") v.moves.push(["regb", num(t.b)]); else v.moves.push(["imm", num(t.y)]);
  }
  if (k === 3 && t.mem) { v.on = ["mem"]; v.moves = [["alumem", addr(t.mem.at)]]; if (t.mem.kind === "write") { v.on.push("reg"); v.moves.push(["regmem", num(t.b)]); } }
  if (k === 4) { v.on = ["pc"]; if (wb) { v.on.push("reg"); v.moves.push([t.type === "L" ? "memreg" : "alureg", num(wb.value)]); } v.moves.push(t.taken ? ["alupc", addr(t.next)] : ["pcnext", ""]); }
  return v;
}

/* ---------- drawing ---------- */
const COLOR = { opcode: "#c0182f", rd: "#e08a00", funct3: "#7a5bd0", rs1: "#0b7fc2", rs2: "#0a9a86", funct7: "#7a5bd0", imm: "#b84a9b" };
function anatomy(t) {
  $("says").textContent = t ? `${hex(t.word, 8)} is ${print(t, t.pc)}` : "Every instruction is 32 bits. Take a step to see how they divide.";
  if (!t) return $("bits").replaceChildren();
  const b = t.word.toString(2).padStart(32, "0"), f = (hi, lo, name, mean) => [b.slice(31 - hi, 32 - lo), name, mean, COLOR[name.split(" ")[0]]];
  const rd = f(11, 7, "rd", `result to ${R(t.rd)}`), r1 = f(19, 15, "rs1", `reads ${R(t.rs1)}`), r2 = f(24, 20, "rs2", `reads ${R(t.rs2)}`), f3 = f(14, 12, "funct3", "which kind"), op = f(6, 0, "opcode", { R: "arithmetic", I: "arithmetic", SH: "arithmetic", L: "load", S: "store", B: "branch", U: t.op, J: "jump", JR: "jump", E: "system" }[t.type]);
  const list = { R: () => [f(31, 25, "funct7", "which kind"), r2, r1, f3, rd, op], I: () => [f(31, 20, "imm", `number ${num(t.imm)}`), r1, f3, rd, op], SH: () => [f(31, 25, "funct7", "which kind"), f(24, 20, "imm", `shift ${t.imm}`), r1, f3, rd, op], S: () => [f(31, 25, "imm 11:5", `number ${num(t.imm)}`), r2, r1, f3, f(11, 7, "imm 4:0", "the rest of it"), op], B: () => [f(31, 25, "imm 12, 10:5", `jump of ${num(t.imm)}`), r2, r1, f3, f(11, 7, "imm 4:1, 11", "the rest of it"), op], U: () => [f(31, 12, "imm 31:12", hex(t.imm, 5)), rd, op], J: () => [f(31, 12, "imm, shuffled", `jump of ${num(t.imm)}`), rd, op], E: () => [f(31, 20, "imm", t.op), f(19, 7, "rs1, funct3, rd", "all zero"), op] };
  list.L = list.JR = list.I;
  $("bits").replaceChildren(...list[t.type]().map(([v, n, m, c]) => { const e = el("div", { className: "f" }, el("b", { textContent: v }), el("span", { textContent: n }), el("span", { textContent: m })); e.style.setProperty("--n", v.length); e.style.setProperty("--c", c || "#888"); return e; }));
}

const regs = ABI.map((n, i) => { const v = el("span"), e = el("li", { title: "x" + i }, el("span", { textContent: n }), v); $("regs").append(e); return { e, v }; });
function registers(t) {
  const wb = t && t.wb && t.wb.rd ? t.wb : null, read = t && act >= 1 && act < 4 ? (t.op === "ecall" ? [17, 10] : uses(t).map(u => u[0])) : [];
  regs.forEach(({ e, v }, i) => { const q = cpu ? (wb && wb.rd === i && act < 4 ? wb.old : cpu.x[i]) : i === 2 ? MEM : 0; v.textContent = val(q); e.className = [q ? "set" : "", wb && wb.rd === i && act === 4 ? "write" : read.includes(i) ? "read" : ""].join(" ").trim(); });
}

function memory(t) {
  const box = $("data"), parts = [], m = cpu ? cpu.mem : null; if (!m) return box.replaceChildren(el("p", { className: "soft", textContent: "Nothing is stored yet." }));
  const hide = t && t.mem && t.mem.kind === "write" && act < 3 ? t.mem : null, byte = i => hide && i >= hide.at && i < hide.at + hide.size ? hide.old[i - hide.at] : m[i], word = i => byte(i) | byte(i + 1) << 8 | byte(i + 2) << 16 | byte(i + 3) << 24;
  const lit = i => t && t.mem && act === 3 && t.mem.at < i + 4 && t.mem.at + t.mem.size > i ? t.mem.kind : "", names = new Map([...program.symbols].filter(([, a]) => a >= DATA && a < program.dataEnd).map(([n, a]) => [a & ~3, n]));
  const seat = (i, top, note) => { const v = word(i), s = el("div", { className: "seat " + lit(i), title: hex(v, 8) }, el("em"), el("small", { textContent: note || addr(i) }), el("b", { textContent: base === 16 ? hex(v, 8).slice(2) : num(v) })); if (top && v > 0) s.style.setProperty("--h", Math.round(88 * v / top) + "%"); return s; };
  const area = (title, from, to, bars, text) => {
    const list = []; for (let i = from; i < to; i += 4) list.push(i); const v = list.map(word), top = bars && v.every(q => q >= 0 && q < 1e6) ? Math.max(...v, 1) : 0;
    parts.push(el("div", { className: "area" }, el("p", { textContent: title }), el("div", { className: "row8" }, ...list.map(i => { const s = seat(i, top, names.get(i) && bars !== null ? names.get(i) : ""); if (text) s.querySelector("b").textContent = [0, 1, 2, 3].map(k => { const c = byte(i + k); return c > 31 && c < 127 ? (c === 32 ? "␣" : String.fromCharCode(c)) : "·"; }).join(""); return s; }))));
  };
  const size = program.dataEnd - DATA, shown = Math.min(size, 160), texty = size && program.data.every(b => b === 0 || b === 10 || b > 31) && program.data.some(b => b > 31) && !/\.(word|half|byte|space|zero)\b/.test(source);
  if (size) area(`Data from ${addr(DATA)}${texty ? ", four letters in each" : ""}${shown < size ? `, first ${shown} of ${size} bytes` : ""}`, DATA, DATA + Math.ceil(shown / 4) * 4, true, texty);
  const wb = t && t.wb && t.wb.rd === 2 && act < 4 ? t.wb.old : cpu.x[2];
  if (wb < MEM && wb >= DATA && wb % 4 === 0) area(`Stack, from sp (${addr(wb)}) up`, wb, Math.min(MEM, wb + 160), null);
  else if (t && t.mem && (t.mem.at < DATA || t.mem.at >= DATA + shown) && act === 3) area("Also used now", t.mem.at & ~3, (t.mem.at & ~3) + 4, null);
  if (!parts.length) parts.push(el("p", { className: "soft", textContent: "This program keeps everything in registers. Try Fibonacci or Bubble sort to see memory fill." }));
  box.replaceChildren(...parts);
}

let source = "", marks = 0;
function gutter() {
  const n = code.value.split("\n").length; if (n !== marks) { marks = n; $("marks").replaceChildren(...Array.from({ length: n }, (_, i) => el("i", { textContent: i + 1 }))); }
}
function mark(row, cls) { $("marks").querySelectorAll("." + cls).forEach(e => e.classList.remove(cls)); for (const r of [].concat(row || [])) $("marks").children[r - 1]?.classList.add(cls); }
const slide = () => { $("marks").style.transform = `translateY(${-code.scrollTop}px)`; }; code.addEventListener("scroll", slide);

function draw(ms = 0) {
  const t = trail[trail.length - 1], live = act >= 0 && t ? t : null;
  Stage.show(scene(live, act), ms);
  [...$("acts").children].forEach((e, i) => { e.className = live && i === act ? "on" : ""; if (live && i === act) e.setAttribute("aria-current", "step"); else e.removeAttribute("aria-current"); });
  anatomy(live); registers(live); memory(live);
  $("out").textContent = cpu ? (live && act < 4 ? cpu.out.slice(0, live.outWas) : cpu.out) : "";
  const at = live ? program.code.find(c => c.addr === live.pc) : null; mark(at && at.line, "now");
  if (at && document.activeElement !== code) { const y = (at.line - 1) * 22 + 10; if (y < code.scrollTop + 22 || y > code.scrollTop + code.clientHeight - 60) code.scrollTop = Math.max(0, y - code.clientHeight / 2); slide(); }
  const over = cpu && (cpu.state === "done" || cpu.state === "error") && (!live || act === 4);
  $("line").textContent = limitHit ? `Paused after ${LIMIT.toLocaleString("en")} instructions. The program may be going round forever.` : over ? (cpu.state === "error" ? "The show stopped. " : (live ? line(live, 4).split(" The program counter")[0] + " " : "") + "The end. ") + `${cpu.why} Instructions performed: ${cpu.count.toLocaleString("en")}.` : live ? line(live, act) : "The curtain is up. Press Play, or take one step at a time.";
  $("back").disabled = !live || stuck(); $("step").disabled = $("skip").disabled = $("end").disabled = !!over; $("play").disabled = !!over; $("play").textContent = playing ? "Pause" : "Play";
}

/* ---------- running ---------- */
function load() {
  source = code.value; const p = assemble(source); dirty = false; gutter(); mark(p.errors.map(e => e.line), "bad");
  $("faults").replaceChildren(...p.errors.slice(0, 6).map(e => el("li", { textContent: `Line ${e.line}: ${e.text}` })), ...(p.errors.length > 6 ? [el("li", { textContent: `and ${p.errors.length - 6} more` })] : []));
  trail = []; act = -1; limitHit = false; program = p; cpu = p.errors.length ? null : new CPU(p); return !p.errors.length;
}
const ready = () => { if (dirty || !cpu) { if (!load()) { stop(); draw(); $("line").textContent = "The program has a mistake. See the notes under it."; return false; } } return true; };
function perform() { const t = cpu.step(); if (!t) return false; trail.push(t); if (trail.length > 2 * KEEP) trail.splice(0, KEEP); act = 0; return true; }
/* one act forward; false when the show is over */
function forward() { limitHit = false; if (act >= 0 && act < 4 && trail.length) { act++; if (act === 4) settle(); return true; } return perform(); }
function settle() { if (cpu.state === "running" && cpu.pc === program.end) cpu.step(); }
function whole() { limitHit = false; if (act >= 0 && act < 4 && trail.length) { act = 4; settle(); return true; } if (!perform()) return false; act = 4; settle(); return true; }
/* very long runs forget their beginning, so there is a point where Back has to stop */
const stuck = () => act === 0 && trail.length === 1 && cpu.count > 1;
function back() {
  limitHit = false; if (!trail.length) return; if (cpu.state !== "running") { cpu.state = "running"; cpu.why = ""; }
  if (act > 0) { act--; return; }
  if (stuck()) return;
  cpu.undo(trail.pop()); act = trail.length ? 4 : -1;
}
const PACE = [[2600, 1500], [1250, 800], [420, 260], [60, 0]];
function stop() { playing = false; clearTimeout(timer); }
function beat() {
  if (!playing) return; const s = +$("speed").value, [wait, ms] = PACE[s], ok = s === 3 ? whole() : forward(), t = trail[trail.length - 1];
  if (!ok || (act === 4 && (cpu.state === "done" || cpu.state === "error")) || (t && t.pause && act === 4)) stop();
  /* do not dwell on acts where nothing happens */
  const idle = t && (act === 3 && !t.mem || act === 2 && t.type === "E"); draw(ms); if (playing) timer = setTimeout(beat, idle ? wait * .45 : wait);
}
$("play").onclick = () => { if (playing) { stop(); return draw(); } if (!ready()) return; playing = true; beat(); };
$("step").onclick = () => { stop(); if (ready()) { forward(); draw(700); } };
$("skip").onclick = () => { stop(); if (ready()) { whole(); draw(500); } };
$("back").onclick = () => { stop(); back(); draw(); };
$("end").onclick = () => { stop(); if (!ready()) return; let n = 0, paused = false; while (whole() && cpu.state === "running" && ++n < LIMIT) if (trail[trail.length - 1].pause) { paused = true; break; } limitHit = !paused && n >= LIMIT; draw(); };
$("reset").onclick = () => { stop(); load(); draw(); };
$("base").onchange = () => { base = +$("base").value; draw(); };
addEventListener("keydown", e => {
  if (/^(TEXTAREA|SELECT|INPUT|BUTTON|A)$/.test(e.target.tagName) && !(e.target.tagName === "BUTTON" && e.key.startsWith("Arrow")) || e.ctrlKey || e.metaKey || e.altKey) return;
  const b = { ArrowRight: "step", ArrowLeft: "back", " ": "play" }[e.key]; if (b && !$(b).disabled) { e.preventDefault(); $(b).click(); }
});

/* ---------- program text ---------- */
const save = () => { try { localStorage.setItem("cpu-theatre", JSON.stringify({ i: $("pick").value, code: code.value })); } catch { /* private mode */ } };
code.addEventListener("input", () => { stop(); dirty = true; load(); draw(); save(); });
code.addEventListener("keydown", e => { if (e.key === "Tab" && !e.shiftKey && !e.altKey) { e.preventDefault(); code.setRangeText("    ", code.selectionStart, code.selectionEnd, "end"); code.dispatchEvent(new Event("input")); } if (e.key === "Escape") code.blur(); });
$("pick").append(...EXAMPLES.map((x, i) => el("option", { value: i, textContent: x.name })));
const choose = i => { stop(); code.value = EXAMPLES[i].code; code.scrollTop = code.scrollLeft = 0; load(); draw(); };
$("pick").onchange = () => { choose(+$("pick").value); save(); };
let old; try { old = JSON.parse(localStorage.getItem("cpu-theatre")); } catch { /* none */ }
if (old && typeof old.code === "string" && EXAMPLES[old.i]) { $("pick").value = old.i; code.value = old.code; load(); draw(); } else choose(0);
}
