import test from 'node:test';
import assert from 'node:assert/strict';
import { DebuggerSession } from './debugger';

test('DebuggerSession stepOver steps cleanly over 8085 nested CALL, conditional CALL, and inspects Stack', () => {
  const src = `
        ORG 2000H
        LXI SP, 3FFFH
        MVI A, 05H
        CALL OUTER
        LXI B, 1234H
        PUSH B
        HLT
OUTER:  CALL INNER
        ADI 02H
        RET
INNER:  ADI 03H
        RET
  `;
  const dbg = new DebuggerSession('8085');
  const asm = dbg.compile(src, '8085');
  assert.equal(asm.success, true);

  // Step LXI SP, 3FFFH and MVI A, 05H
  dbg.step();
  dbg.step();
  assert.equal(dbg.getStackEntries().length, 0);

  // Step Over CALL OUTER -> must return with A = 5 + 3 + 2 = 10 (0AH)
  const over = dbg.stepOver();
  assert.equal(over.error, undefined);
  assert.equal(over.halted, false);
  assert.equal(dbg.cpu8085.state.A, 0x0a);
  assert.equal(dbg.cpu8085.state.SP, 0x3fff);

  // Step LXI B, 1234H and PUSH B -> live stack must show 1234H at top
  dbg.step();
  dbg.step();
  const stack = dbg.getStackEntries();
  assert.equal(stack.length, 1);
  assert.equal(stack[0].wordValue, 0x1234);
  assert.equal(stack[0].isTop, true);
  assert.equal(stack[0].addressLabel, '3FFDH');
});

test('DebuggerSession stepOver handles breakpoints inside 8085 subroutine and conditional not-taken CALL', () => {
  const src = `
        ORG 2000H
        MVI A, 01H
        ORA A           ; Z=0
        CZ SUBR         ; Conditional call NOT taken
        CALL SUBR       ; Taken
        HLT
SUBR:   MVI B, 77H
        RET
  `;
  const dbg = new DebuggerSession('8085');
  const asm = dbg.compile(src, '8085');
  assert.equal(asm.success, true);

  dbg.step(); // MVI A, 01H
  dbg.step(); // ORA A

  // Step Over conditional CZ not taken -> executes 1 step and moves directly to CALL SUBR
  const skipRes = dbg.stepOver();
  assert.equal(skipRes.stepsExecuted, 1);
  assert.equal(dbg.cpu8085.state.B, 0x00);

  // Set breakpoint inside SUBR on MVI B, 77H
  const subrLine = asm.entries.find((e) => e.instruction.includes('MVI B'))!.sourceLine;
  dbg.breakpoints.add(subrLine);
  const bpRes = dbg.stepOver();
  assert.equal(bpRes.hitBreakpointAtLine, subrLine);
});

test('DebuggerSession stepOver and getStackEntries work for 8086 near/indirect calls and PUSH/POP', () => {
  const src = `
        ORG 0100H
        MOV AX, 10
        PUSH AX
        LEA BX, ADD_FIVE
        CALL ADD_FIVE
        CALL BX
        POP CX
        HLT
ADD_FIVE:
        ADD AX, 5
        RET
  `;
  const dbg = new DebuggerSession('8086');
  const asm = dbg.compile(src, '8086');
  assert.equal(asm.success, true, JSON.stringify(asm.diagnostics));

  dbg.step(); // MOV AX, 10
  dbg.step(); // PUSH AX

  let stack = dbg.getStackEntries();
  assert.equal(stack.length, 1);
  assert.equal(stack[0].wordValue, 10);
  assert.equal(stack[0].addressLabel, '0700:FFFC');

  dbg.step(); // LEA BX, ADD_FIVE

  // Step Over direct CALL ADD_FIVE
  const over1 = dbg.stepOver();
  assert.equal(over1.error, undefined);
  assert.equal(dbg.cpu8086.state.AX, 15);

  // Step Over indirect CALL BX
  const over2 = dbg.stepOver();
  assert.equal(over2.error, undefined);
  assert.equal(dbg.cpu8086.state.AX, 20);

  // Step POP CX -> stack becomes empty again
  dbg.step();
  assert.equal(dbg.cpu8086.state.CX, 10);
  stack = dbg.getStackEntries();
  assert.equal(stack.length, 0);
});
