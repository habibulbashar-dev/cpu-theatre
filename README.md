# CPU Theatre

**Write RISC-V assembly and watch a processor perform it, one step at a time.**

[**Open CPU Theatre**](https://habibulbashar-dev.github.io/cpu-theatre/)

![The stage during a load instruction: the program on the left, and the parts of the processor lit by spotlights on the right](docs/preview.png)

Each instruction plays in five acts: fetch, decode, execute, memory and write back. Values travel along the wires, the part that is working gets the spotlight, and a line of plain English says what is happening.

## What you can do

- Write your own program, or start from seven examples: a loop, Fibonacci, bubble sort, a recursive factorial and more.
- Go forward by one act or one whole instruction, play at four speeds, or run to the end.
- **Go back.** Every step can be undone.
- See each instruction split into its real 32 bits, with every field explained.
- Watch registers, memory, the stack and the output change. Lists in memory show as bars, so a sort is easy to follow.
- Get a clear message, with the line number, when something is wrong.

## What is real

The processor runs the **RV32I** base instruction set with the **M** extension for multiplying and dividing. The assembler turns each line into its true machine word. The processor then fetches that word from memory and decodes it from the bits.

`FENCE` and control registers are left out. The stage shows one instruction at a time, so there is no pipeline and no cache.

## How it was checked

`tests/check_unicorn.py` writes random programs and runs them both here and in the [Unicorn](https://www.unicorn-engine.org/) emulator, then compares every register and every byte of memory. It also checks the machine words with the [Capstone](https://www.capstone-engine.org/) disassembler, and undoes each program back to its first instruction.

```
3,000 random programs, 213,184 instructions run, 271,410 words disassembled,
45 different instructions: all match
```

```bash
node tests/core.test.js                  # examples, error messages, edge cases
pip install unicorn capstone
python tests/check_unicorn.py 3000
```

## Files

| File | What it holds |
|---|---|
| `docs/core.js` | Assembler, decoder and processor, with undo. No libraries. Works in Node too. |
| `docs/stage.js` | The drawing: boxes, wires, spotlights and moving values, in a wide and a narrow layout |
| `docs/app.js` | Controls, narration and panels |
| `docs/examples.js` | The example programs |

Open `docs/index.html` to run it. There is nothing to build.

## Printing

Put a service number in `a7`, the value in `a0`, then use `ecall`.

| a7 | What it does |
|---|---|
| 1 | Print a number |
| 4 | Print the text at an address |
| 11 | Print one letter |
| 34 | Print in hexadecimal |
| 10 | Stop |

## Licence

MIT
