"use strict";
/* The stage: boxes, wires, spotlights and the values that travel. Two layouts, wide and narrow. */
window.Stage = (() => {
  const NS = "http://www.w3.org/2000/svg", svg = document.getElementById("stage"), still = matchMedia("(prefers-reduced-motion: reduce)");
  const WIDE = {
    w: 1000, h: 466, side: 46, top: 34, fs: 17,
    box: { pc: [84, 90, 150, 76], dec: [84, 282, 200, 98], reg: [350, 172, 184, 172], alu: [622, 186, 136, 144], mem: [810, 122, 134, 222] },
    wire: { pcmem: "M234 112H877V122", memdec: "M877 344V436H184V380", decreg: "M284 312H350", rega: "M534 222H622", regb: "M534 296H622", imm: "M284 362H664V322", alumem: "M758 258H810", regmem: "M442 172V146H810", alureg: "M718 318V398H442V344", memreg: "M846 344V398H442V344", alupc: "M690 192V64H159V90", pcnext: "M84 146H64V108H84" },
    tag: { pcmem: .55, memdec: .55, imm: .45, alumem: .5, regmem: .55, alureg: .5, memreg: .55, alupc: .5 }
  };
  const NARROW = {
    w: 400, h: 566, side: 14, top: 24, fs: 16,
    box: { pc: [30, 58, 134, 66], mem: [238, 58, 136, 146], dec: [30, 190, 160, 76], reg: [30, 330, 166, 152], alu: [252, 344, 112, 118] },
    wire: { pcmem: "M164 91H238", memdec: "M238 184H214V228H190", decreg: "M84 266V330", rega: "M196 372H252", regb: "M196 436H252", imm: "M190 252H308V350", alumem: "M338 350V204", regmem: "M150 330V304H268V204", alureg: "M308 456V520H112V482", memreg: "M366 204V230H384V520H112V482", alupc: "M284 350V286H18V91H30", pcnext: "M60 58V42H98V58" },
    tag: { pcmem: .5, memdec: .55, imm: .6, alumem: .55, regmem: .5, alureg: .5, memreg: .72, alupc: .35 }
  };
  const TITLE = { pc: "Program counter", dec: "Decoder", reg: "Registers", alu: "ALU", mem: "Memory" };
  let L, B = {}, W = {}, lamps = {}, layer, running = 0, last = null;
  const el = (n, a = {}, up) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (up) up.append(e); return e; };
  const words = (g, list, fs) => {                       // [text, class, x, y, anchor, room]
    g.querySelectorAll(".live").forEach(e => e.remove());
    for (const [t, c, x, y, a = "start", room = 999, mono = true] of list) { const s = Math.min(fs, room / Math.max(1, [...t].length * (mono ? .605 : .56))); const e = el("text", { x, y, class: `live ${c}${mono ? " m" : ""}`, "text-anchor": a, "font-size": s.toFixed(1) }, g); e.textContent = t; }
  };

  function build() {
    const wide = svg.parentNode.clientWidth > 620, next = wide ? WIDE : NARROW; if (next === L) return; L = next; B = {}; W = {}; lamps = {};
    svg.replaceChildren(); svg.setAttribute("viewBox", `0 0 ${L.w} ${L.h}`);
    const defs = el("defs", {}, svg), g = el("linearGradient", { id: "lamp", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: 0, "stop-color": "#fff2b8", "stop-opacity": .5 }, g); el("stop", { offset: 1, "stop-color": "#ffd23f", "stop-opacity": .08 }, g);
    for (const k in L.box) { const [x, y, w, h] = L.box[k], c = x + w / 2; lamps[k] = el("path", { class: "beam", d: `M${c - 9} ${L.top}H${c + 9}L${x + w + 16} ${y + h + 10}H${x - 16}Z` }, svg); }
    for (const k in L.wire) W[k] = el("path", { class: "wire", d: L.wire[k] }, svg);
    for (const k in L.box) {
      const [x, y, w, h] = L.box[k], b = B[k] = el("g", {}, svg);
      if (k === "alu") el("path", { class: "box", d: `M${x} ${y}L${x + w} ${y + h * .16}V${y + h * .84}L${x} ${y + h}V${y + h * .62}L${x + w * .13} ${y + h / 2}L${x} ${y + h * .38}Z` }, b); else el("rect", { class: "box", x, y, width: w, height: h, rx: 9 }, b);
      const t = el("text", { class: "t", x: k === "alu" ? x + w * .56 : x + 12, y: k === "alu" ? y + h * .3 : y + 22, "font-size": L.fs - 2, "text-anchor": k === "alu" ? "middle" : "start" }, b); t.textContent = TITLE[k];
    }
    layer = el("g", {}, svg);
    const drape = (id, x, dir) => { const d = el("g", { id }, svg), n = 9, half = L.w / 2, s = half / n; for (let i = 0; i < n; i++) { el("rect", { class: "drape", x: x + i * s, y: 0, width: s + 1, height: L.h }, d); el("rect", { class: "fold", x: x + i * s + s * .62, y: 0, width: s * .38, height: L.h }, d); } return d; };
    const l = drape("left", 0), r = drape("right", L.w / 2);
    const open = () => { l.style.transform = `translateX(${-(L.w / 2 - L.side)}px)`; r.style.transform = `translateX(${L.w / 2 - L.side}px)`; };
    const val = el("g", {}, svg), n = wide ? 14 : 8, s = L.w / n; el("rect", { class: "drape", width: L.w, height: L.top - 12 }, val);
    for (let i = 0; i < n; i++) { el("path", { class: i % 2 ? "drape" : "fold", d: `M${i * s} ${L.top - 13}H${(i + 1) * s}Q${(i + .5) * s} ${L.top + 14} ${i * s} ${L.top - 13}Z` }, val); } el("rect", { class: "trim", y: L.top - 15, width: L.w, height: 3 }, val);
    if (!build.done) { build.done = true; svg.getBoundingClientRect(); setTimeout(open, 350); } else open();
    if (last) show(last, 0);
  }

  function label(cls, text) {
    const g = el("g", { class: cls }, layer), fs = L.fs - 2, w = [...text].length * fs * .605 + 14; el("rect", { x: -w / 2, y: -12, width: w, height: 24, rx: 6 }, g);
    const t = el("text", { class: "m", y: fs * .35, "font-size": fs }, g); t.textContent = text; g.half = w / 2; return g;
  }
  const put = (g, p) => g.setAttribute("transform", `translate(${Math.min(L.w - L.side - g.half, Math.max(L.side + g.half, p.x))} ${p.y})`);

  /* view: { on: [box], text: {box: [...]}, moves: [[wire, value]] } */
  function show(view, ms) {
    last = view; const me = ++running; if (!L) return;
    for (const k in B) { B[k].classList.toggle("on", view.on.includes(k)); lamps[k].classList.toggle("on", view.on.includes(k)); }
    for (const k in W) W[k].classList.toggle("on", view.moves.some(m => m[0] === k));
    const F = L.fs, at = (k, dx, dy) => [L.box[k][0] + dx, L.box[k][1] + dy], T = view.text;
    { const [x, y] = at("pc", 12, 0), h = L.box.pc[3]; words(B.pc, [[T.pc, "v", x, y + h - 18, "start", 120]], F + 5); }
    { const [x, y] = at("dec", 12, 0), [, , w, h] = L.box.dec; words(B.dec, [[T.dec[0], "v", x, y + h * .56, "start", w - 22], [T.dec[1], "w", x, y + h - 12, "start", w - 22, false]], F); }
    { const [, , w, h] = L.box.reg, o = []; T.reg.slice(0, 3).forEach(([n, v], i) => { const y = L.box.reg[1] + 22 + (h - 30) * (i + .8) / 3; o.push([n, "w", L.box.reg[0] + 12, y, "start", 40], [v, "v", L.box.reg[0] + w - 12, y, "end", w - 62]); }); words(B.reg, o, F); }
    { const [x, y, w, h] = L.box.alu, c = x + w * .56; words(B.alu, T.alu.map((t, i) => [t, i ? "v" : "w", c, y + h * (i ? .72 : .52), "middle", w * .8]), F); }
    { const [x, y, w, h] = L.box.mem, o = T.mem.map((t, i) => [t, i % 2 ? "v" : "w", x + 12, y + h * .36 + i * (h * .15), "start", w - 22]); words(B.mem, o, F); }
    layer.replaceChildren();
    const tags = () => { for (const [k, v] of view.moves) if (v && L.tag[k]) { const p = W[k], g = label("tag", v); put(g, p.getPointAtLength(p.getTotalLength() * L.tag[k])); } };
    if (!ms || still.matches || document.hidden) return tags();
    const balls = view.moves.filter(m => m[1]).map(([k, v]) => ({ p: W[k], n: W[k].getTotalLength(), g: label("ball", v) })), t0 = performance.now();
    const tick = now => {
      if (me !== running) return; const q = Math.min(1, (now - t0) / ms), e = q < .5 ? 2 * q * q : 1 - (2 - 2 * q) ** 2 / 2;
      for (const b of balls) put(b.g, b.p.getPointAtLength(b.n * e)); if (q < 1) requestAnimationFrame(tick); else { layer.replaceChildren(); tags(); }
    };
    tick(t0);
  }
  const size = new ResizeObserver(build); size.observe(svg.parentNode); build();
  return { show };
})();
