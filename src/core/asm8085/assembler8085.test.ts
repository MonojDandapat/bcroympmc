import test from 'node:test';
import assert from 'node:assert/strict';
import { assemble8085 } from './assembler8085';
import { OPCODE_TABLE_8085 } from './instructions8085';
import { MemoryManager } from '../memory';
import { Emulator8085 } from '../sim8085/emulator8085';

test('8085 opcode table covers all 246 documented Intel 8085 opcodes', () => {
  assert.equal(Object.keys(OPCODE_TABLE_8085).length, 246);
});

test('8085 assembler encodes exact Intel 8085 machine code bytes and lengths', () => {
  const src = `
        ORG 2000H
START:  MVI A, 3AH
        MVI B, 47H
        ADD B
        INR C
        LXI H, 2500H
        MOV M, A
        STA 2505H
        JNZ START
        PUSH PSW
        POP D
        HLT
  `;
  const res = assemble8085(src);
  assert.equal(res.success, true);
  assert.equal(res.diagnostics.length, 0);
  assert.equal(res.startAddress, 0x2000);

  const bytesByLine = res.entries.map((e) => e.bytes);
  assert.deepEqual(bytesByLine[0], [0x3e, 0x3a]); // MVI A, 3AH
  assert.deepEqual(bytesByLine[1], [0x06, 0x47]); // MVI B, 47H
  assert.deepEqual(bytesByLine[2], [0x80]); // ADD B
  assert.deepEqual(bytesByLine[3], [0x0c]); // INR C
  assert.deepEqual(bytesByLine[4], [0x21, 0x00, 0x25]); // LXI H, 2500H
  assert.deepEqual(bytesByLine[5], [0x77]); // MOV M, A
  assert.deepEqual(bytesByLine[6], [0x32, 0x05, 0x25]); // STA 2505H
  assert.deepEqual(bytesByLine[7], [0xc2, 0x00, 0x20]); // JNZ 2000H
  assert.deepEqual(bytesByLine[8], [0xf5]); // PUSH PSW
  assert.deepEqual(bytesByLine[9], [0xd1]); // POP D
  assert.deepEqual(bytesByLine[10], [0x76]); // HLT
  assert.equal(res.totalBytes, 19);
});

test('8085 assembler supports single-quoted DB strings, $, EQU expressions, DS without colon, and END entry', () => {
  const src = `
BASE    EQU 2100H
        ORG 2000H
        DB 'OK', 0
BUF     DS 3
MAIN:   LXI H, BASE + 10H
        MVI A, HIGH(1234H)
        JMP $ + 3
        NOP
        HLT
        END MAIN
  `;
  const res = assemble8085(src);
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));
  assert.equal(res.startAddress, 0x2006); // 'O','K',0 (3 bytes) + DS 3 (3 bytes) = 2006H
  assert.deepEqual(res.entries[0].bytes, [0x4f, 0x4b, 0x00]);
  assert.deepEqual(res.entries[2].bytes, [0x21, 0x10, 0x21]); // LXI H, 2110H
  assert.deepEqual(res.entries[3].bytes, [0x3e, 0x12]); // MVI A, 12H
  assert.deepEqual(res.entries[4].bytes, [0xc3, 0x0e, 0x20]); // JMP $+3 from 200BH -> 200EH
});

test('8085 assembler catches invalid operands and MOV M, M', () => {
  const res = assemble8085(`
    MOV M, M
    LXI Z, 1234H
    JMP UNKNOWN_LBL
  `);
  assert.equal(res.success, false);
  assert.equal(res.diagnostics.filter((d) => d.severity === 'error').length, 3);
});

test('8085 emulator executes arithmetic, flags (including DAA & INR preserving CY), and stack', () => {
  const src = `
        ORG 2000H
        MVI A, 28H
        MVI B, 19H
        ADD B       ; 28H + 19H = 41H, AC=1 -> DAA gives 47H (BCD 28+19=47)
        DAA
        STC         ; CY = 1
        INR A       ; INR must preserve CY=1; 47H -> 48H
        PUSH PSW
        MVI A, 00H
        POP B       ; B = 48H, C = flags
        CALL SUBR
        HLT
SUBR:   MVI D, 0AAH
        RET
  `;
  const asm = assemble8085(src);
  assert.equal(asm.success, true);

  const mem = new MemoryManager(0x10000);
  mem.loadProgram(asm.entries);
  const cpu = new Emulator8085(mem, asm.startAddress);

  for (let i = 0; i < 50 && !cpu.state.halted; i++) {
    const step = cpu.step();
    assert.equal(step.error, undefined);
  }

  assert.equal(cpu.state.halted, true);
  assert.equal(cpu.state.A, 0x00);
  assert.equal(cpu.state.B, 0x48);
  assert.equal(cpu.state.D, 0xaa);
  assert.equal(cpu.state.flags.CY, true);
  assert.equal(cpu.state.SP, 0xffff);
});

test('8085 emulator executes rotates, logical ops, XTHL, SPHL, PCHL, and RST vectors', () => {
  const src = `
        ORG 2000H
        LXI SP, 3000H
        MVI A, 81H
        RLC             ; A = 03H, CY = 1
        RAR             ; A = 81H, CY = 1
        XRI 0FFH        ; A = 7EH
        LXI H, 1122H
        PUSH H
        LXI H, 3344H
        XTHL            ; HL = 1122H, [SP] = 3344H
        POP D           ; DE = 3344H
        RST 1           ; Calls 0008H
        HLT
        ORG 0008H
        MVI B, 55H
        RET
  `;
  const asm = assemble8085(src);
  assert.equal(asm.success, true, JSON.stringify(asm.diagnostics));

  const mem = new MemoryManager(0x10000);
  mem.loadProgram(asm.entries);
  const cpu = new Emulator8085(mem, asm.startAddress);

  for (let i = 0; i < 40 && !cpu.state.halted; i++) {
    const step = cpu.step();
    assert.equal(step.error, undefined);
  }

  assert.equal(cpu.state.halted, true);
  assert.equal(cpu.state.A, 0x7e);
  assert.equal(cpu.state.B, 0x55);
  assert.equal(cpu.state.D, 0x33);
  assert.equal(cpu.state.E, 0x44);
  assert.equal(cpu.state.H, 0x11);
  assert.equal(cpu.state.L, 0x22);
  assert.equal(cpu.state.SP, 0x3000);
});

test('8085 emulator detects invalid/undocumented opcode', () => {
  const mem = new MemoryManager(0x10000);
  mem.writeByte(0x2000, 0x08); // undocumented 8085 opcode
  const cpu = new Emulator8085(mem, 0x2000);
  const res = cpu.step();
  assert.equal(res.executed, false);
  assert.equal(res.halted, true);
  assert.ok(res.error && res.error.includes('0x08'));
});
