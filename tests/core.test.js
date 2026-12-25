// node tests/core.test.js
const assert = require("assert"), T = require("../docs/core.js"); global.window = {}; require("../docs/examples.js");
const run = src => { const p = T.assemble(src); assert.deepEqual(p.errors, []); const c = new T.CPU(p); let n = 0; while (c.step() && n++ < 1e5); return c; };
const words = (c, n) => Array.from({ length: n }, (_, i) => c.view.getInt32(T.DATA + 4 * i, true)), fault = (src, line, text) => { const e = T.assemble(src).errors; assert(e.length && e[0].line === line && text.test(e[0].text), JSON.stringify(e)); };
const ex = Object.fromEntries(window.EXAMPLES.map(e => [e.name, run(e.code)]));
for (const [n, c] of Object.entries(ex)) assert.equal(c.state, "done", n);
assert.equal(ex["Add two numbers"].out, "8"); assert.equal(ex["Countdown"].out, "5 4 3 2 1 "); assert.equal(ex["Sum of a list"].out, "100");
assert.deepEqual(words(ex["Fibonacci"], 10), [0, 1, 1, 2, 3, 5, 8, 13, 21, 34]); assert.deepEqual(words(ex["Bubble sort"], 8), [1, 2, 3, 4, 6, 7, 8, 9]);
assert.equal(ex["Factorial with a stack"].out, "120"); assert.equal(ex["Factorial with a stack"].x[2], T.MEM); assert.equal(ex["Print a message"].out, "Hello, stage!");

fault("li t0, 5\nadd t0, t1", 2, /add t0, t1, t2/); fault("addi t0, t0, 5000", 1, /-2,048 to 2,047/); fault("foo t0", 1, /do not know/); fault("j nowhere", 1, /no label/);
fault("add t0, t1, q9", 1, /not a register/); fault("a:\na: nop", 2, /twice/); fault("", 1, /no instructions/); fault(".data\n.byte 300\n.text\nnop", 2, /does not fit/); fault("lw t0, t1", 1, /offset/); fault(".word 4", 1, /under .data/); fault("slli t0, t0, 32", 1, /0 to 31/);
fault("nop\n".repeat(1100), 1025, /too long/);

const stops = (src, why) => { const c = run(src); assert.equal(c.state, "error"); assert(why.test(c.why), c.why); };
stops("li t0, 2\nlw t1, 0(t0)", /divides by 4/); stops("li t0, -4\nlw t1, 0(t0)", /outside memory/); stops("sw zero, 0(zero)", /over the program/); stops("li t0, 400\njr t0", /no instruction/); stops("li a7, 99\necall", /service 99/);

let c = run("li a0, -7\nli a1, 2\ndiv a2, a0, a1\nrem a3, a0, a1\ndiv a4, a0, zero\nrem a5, a0, zero\nli s0, 0x80000000\nli s1, -1\ndiv s2, s0, s1\nrem s3, s0, s1\nadd zero, a0, a0");
assert.deepEqual([12, 13, 14, 15, 18, 19, 0].map(i => c.x[i]), [-3, -1, -1, -7, -2147483648, 0, 0]);
c = run('.data\nt: .string "a#\\"b\\n" # comment\n.byte \'#\', 0x7f\n.align 2\nw: .word w, w+4, -1\n.text\nla a0, t\nli a7, 4\necall\nla t0, w\nlw t1, 4(t0)\n'); assert.equal(c.out, 'a#"b\n'); assert.equal(c.x[6] - c.x[5], 4);
for (const v of [0, 1, -1, 2047, 2048, -2048, -2049, 4096, 0x7ffff800, 0x7fffffff, 0x80000000, 0xffffffff, 0xfff]) assert.equal(run("li t0, " + v).x[5], v | 0);
console.log("all checks passed");
