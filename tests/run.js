// Helper for check_unicorn.py: reads programs as JSON, assembles and runs them.
const T = require("../docs/core.js"), jobs = JSON.parse(require("fs").readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(jobs.map(src => {
  const p = T.assemble(src); if (p.errors.length) return { errors: p.errors };
  const c = new T.CPU(p), trail = []; let t, n = 0;
  while (n++ < 5000 && (t = c.step())) trail.push(t);
  const end = { x: [...c.x], pc: c.pc, mem: Buffer.from(c.mem.slice(T.DATA)).toString("hex"), state: c.state, why: c.why, steps: trail.length };
  while (trail.length) c.undo(trail.pop());
  const f = new T.CPU(p), rewound = c.pc === 0 && c.out === "" && c.x.every((v, i) => v === f.x[i]) && c.mem.every((v, i) => v === f.mem[i]);
  return { words: p.code.map(w => w.word), text: p.code.map(w => T.print(T.decode(w.word))), end, rewound };
})));
