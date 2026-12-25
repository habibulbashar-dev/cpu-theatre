window.EXAMPLES = [
  { name: "Add two numbers", code: `# Two numbers go in, one comes out.
    li   t0, 5          # t0 = 5
    li   t1, 3          # t1 = 3
    add  t2, t0, t1     # t2 = t0 + t1

    mv   a0, t2         # the value to print
    li   a7, 1          # service 1: print a number
    ecall
` },
  { name: "Countdown", code: `# A loop: count from 5 down to 1.
    li   s0, 5
loop:
    mv   a0, s0
    li   a7, 1          # print the number
    ecall
    li   a0, ' '
    li   a7, 11         # print a space
    ecall

    addi s0, s0, -1     # one less
    bnez s0, loop       # not zero yet? go round again
` },
  { name: "Fibonacci", code: `# The first 10 Fibonacci numbers, kept in memory.
    .equ COUNT, 10
    .data
fib: .space 40          # room for 10 words

    .text
    la   s0, fib        # where to write
    li   t0, 0          # this one
    li   t1, 1          # the next one
    li   s1, COUNT      # how many are left
loop:
    sw   t0, 0(s0)      # store it
    addi s0, s0, 4      # move to the next word
    add  t2, t0, t1
    mv   t0, t1
    mv   t1, t2
    addi s1, s1, -1
    bnez s1, loop
` },
  { name: "Sum of a list", code: `# Add up every number in a list.
    .data
list: .word 12, 7, 30, 1, 50
end:

    .text
    la   t0, list       # first address
    la   t1, end        # one past the last
    li   a0, 0          # the total
loop:
    bge  t0, t1, done
    lw   t2, 0(t0)      # read a number
    add  a0, a0, t2
    addi t0, t0, 4
    j    loop
done:
    li   a7, 1          # print the total
    ecall
` },
  { name: "Bubble sort", code: `# Watch the bars in memory put themselves in order.
    .data
list: .word 9, 4, 7, 1, 8, 2, 6, 3
    .equ LAST, 7        # one less than the length

    .text
    li   s1, LAST       # comparisons left in this pass
pass:
    la   s0, list
    mv   s2, s1
next:
    lw   t0, 0(s0)      # two neighbours
    lw   t1, 4(s0)
    ble  t0, t1, keep   # already in order
    sw   t1, 0(s0)      # swap them
    sw   t0, 4(s0)
keep:
    addi s0, s0, 4
    addi s2, s2, -1
    bnez s2, next
    addi s1, s1, -1
    bnez s1, pass
` },
  { name: "Factorial with a stack", code: `# A function that calls itself: 5! = 120.
    li   a0, 5
    call fact
    li   a7, 1          # print the answer
    ecall
    li   a7, 10         # stop here
    ecall

fact:                   # a0 = a0!
    li   t0, 1
    ble  a0, t0, one
    addi sp, sp, -8     # make room on the stack
    sw   ra, 4(sp)      # remember the way back
    sw   a0, 0(sp)      # remember n
    addi a0, a0, -1
    call fact           # a0 = (n - 1)!
    lw   t1, 0(sp)      # n
    mul  a0, a0, t1
    lw   ra, 4(sp)
    addi sp, sp, 8
    ret
one:
    li   a0, 1
    ret
` },
  { name: "Print a message", code: `# Go through a text one letter at a time.
    .data
text: .string "Hello, stage!"

    .text
    la   s0, text
next:
    lbu  a0, 0(s0)      # one byte is one letter
    beqz a0, done       # the text ends with a zero
    li   a7, 11         # print a letter
    ecall
    addi s0, s0, 1
    j    next
done:
` }
];
