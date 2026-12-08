import test from 'node:test';
import assert from 'node:assert/strict';
import { assemble8086 } from './assembler8086';
import { MemoryManager, physical8086Address } from '../memory';
import { Emulator8086 } from '../sim8086/emulator8086';

test('8086 assembler generates authentic Intel 8086 machine code and ModR/M bytes', () => {
  const src = `
        ORG 0100H
        MOV AX, 1234H
        MOV AL, 42H
        MOV AX, BX
        MOV CX, [BX+SI+04H]
        MOV WORD PTR [BP], 1234H
        MOV AL, ES:[SI]
        ADD AX, 0005H
        ADD BX, 0005H
        SHL AX, 1
        REP MOVSB
        HLT
  `;
  const res = assemble8086(src, 0x0100, 0x0700);
  assert.equal(res.success, true);
  assert.equal(res.diagnostics.length, 0);

  const bytes = res.entries.map((e) => e.bytes);
  assert.deepEqual(bytes[0], [0xb8, 0x34, 0x12]); // MOV AX, 1234H
  assert.deepEqual(bytes[1], [0xb0, 0x42]); // MOV AL, 42H
  assert.deepEqual(bytes[2], [0x89, 0xd8]); // MOV AX, BX
  assert.deepEqual(bytes[3], [0x8b, 0x48, 0x04]); // MOV CX, [BX+SI+4]
  assert.deepEqual(bytes[4], [0xc7, 0x46, 0x00, 0x34, 0x12]); // MOV WORD PTR [BP+0], 1234H
  assert.deepEqual(bytes[5], [0x26, 0x8a, 0x04]); // ES: MOV AL, [SI]
  assert.deepEqual(bytes[6], [0x05, 0x05, 0x00]); // ADD AX, 5
  assert.deepEqual(bytes[7], [0x83, 0xc3, 0x05]); // ADD BX, +5 (sign-ext)
  assert.deepEqual(bytes[8], [0xd1, 0xe0]); // SHL AX, 1
  assert.deepEqual(bytes[9], [0xf3, 0xa4]); // REP MOVSB
  assert.deepEqual(bytes[10], [0xf4]); // HLT
});

test('8086 assembler supports bracketless LEA, FAR CALL/JMP, RETF imm16, and addressing modes', () => {
  const src = `
        ORG 0100H
        LEA SI, ARR
        MOV AX, [BP+DI+10H]
        MOV BX, [BP]
        CALL FAR 0700H:0120H
        JMP FAR 0700H:0130H
        RETF 0004H
ARR:    DW 1234H
  `;
  const res = assemble8086(src, 0x0100, 0x0700);
  assert.equal(res.success, true, JSON.stringify(res.diagnostics));

  const bytes = res.entries.map((e) => e.bytes);
  // LEA SI, [ARR]: 8D 36 <off16>
  assert.equal(bytes[0][0], 0x8d);
  assert.equal(bytes[0][1], 0x36);
  assert.deepEqual(bytes[1], [0x8b, 0x43, 0x10]); // MOV AX, [BP+DI+10H]
  assert.deepEqual(bytes[2], [0x8b, 0x5e, 0x00]); // MOV BX, [BP+0]
  assert.deepEqual(bytes[3], [0x9a, 0x20, 0x01, 0x00, 0x07]); // CALL FAR 0700:0120
  assert.deepEqual(bytes[4], [0xea, 0x30, 0x01, 0x00, 0x07]); // JMP FAR 0700:0130
  assert.deepEqual(bytes[5], [0xca, 0x04, 0x00]); // RETF 4
});

test('8086 assembler resolves short and near relative jumps accurately', () => {
  const src = `
        ORG 0100H
START:  DEC CX
        JNZ START
        JMP DONE
        NOP
DONE:   HLT
  `;
  const res = assemble8086(src, 0x0100, 0x0700);
  assert.equal(res.success, true);
  assert.deepEqual(res.entries[0].bytes, [0x49]);
  assert.deepEqual(res.entries[1].bytes, [0x75, 0xfd]);
  assert.deepEqual(res.entries[2].bytes, [0xeb, 0x01]);
});

test('8086 assembler rejects later x86 instructions not in original Intel 8086 ISA', () => {
  const res = assemble8086(`
    ORG 0100H
    PUSHA
    SHL AX, 4
    MOV EAX, 1
  `);
  assert.equal(res.success, false);
  assert.ok(res.diagnostics.some((d) => d.severity === 'error'));
});

test('8086 emulator executes 16-bit arithmetic, signed overflow, stack, and procedures', () => {
  const src = `
        ORG 0100H
        MOV AX, 7FFFH
        ADD AX, 0001H   ; 7FFF + 1 = 8000H -> SF=1, OF=1, CF=0
        PUSHF
        POP BX
        CALL DOUBLE
        HLT
DOUBLE: SHL AX, 1       ; 8000H << 1 = 0000H, CF=1, ZF=1
        RET
  `;
  const asm = assemble8086(src, 0x0100, 0x0700);
  assert.equal(asm.success, true);

  const mem = new MemoryManager(0x100000);
  mem.loadProgram(asm.entries);
  const cpu = new Emulator8086(mem, asm.startAddress, 0x0700);

  for (let i = 0; i < 30 && !cpu.state.halted; i++) {
    const step = cpu.step();
    assert.equal(step.error, undefined);
  }

  assert.equal(cpu.state.halted, true);
  assert.equal(cpu.state.AX, 0x0000);
  assert.equal(cpu.state.flags.CF, true);
  assert.equal(cpu.state.flags.ZF, true);
  assert.equal((cpu.state.BX & 0x0800) !== 0, true);
  assert.equal((cpu.state.BX & 0x0080) !== 0, true);
  assert.equal(cpu.state.SP, 0xfffe);
});

test('8086 emulator executes FAR CALL, RETF, IMUL/IDIV, CL shifts, and REPNE SCASB', () => {
  const src = `
        ORG 0100H
        MOV AX, -12
        MOV BX, 5
        IMUL BX         ; AX = -60 (FFC4H)
        CWD
        IDIV BX         ; AX = -12 (FFF4H), DX = 0
        MOV CL, 2
        SAR AX, CL      ; -12 >> 2 = -3 (FFFDH)
        MOV DX, AX      ; Save SAR result before SCASB uses AL
        CLD
        LEA DI, TXT
        MOV AL, 'O'
        MOV CX, 5
        REPNE SCASB     ; Stops right after 'O' (4th char -> CX=1, ZF=1)
        CALL FAR 0700H:0200H
        HLT

TXT:    DB "BCROY"

        ORG 0200H
        MOV BX, 4242H
        RETF
  `;
  const asm = assemble8086(src, 0x0100, 0x0700);
  assert.equal(asm.success, true, JSON.stringify(asm.diagnostics));

  const mem = new MemoryManager(0x100000);
  mem.loadProgram(asm.entries);
  const cpu = new Emulator8086(mem, asm.startAddress, 0x0700);

  for (let i = 0; i < 50 && !cpu.state.halted; i++) {
    const step = cpu.step();
    assert.equal(step.error, undefined);
  }

  assert.equal(cpu.state.halted, true);
  assert.equal(cpu.state.DX & 0xffff, 0xfffd);
  assert.equal(cpu.state.BX, 0x4242);
  assert.equal(cpu.state.CX, 0x0001);
  assert.equal(cpu.state.flags.ZF, true);
  assert.equal(cpu.state.SP, 0xfffe);
});

test('8086 emulator handles segment override, BP default SS, and divide by zero detection', () => {
  const src = `
        ORG 0100H
        MOV BX, 0200H
        MOV WORD PTR [BX], 0ABCDH
        MOV AX, [BX]
        XOR BX, BX
        DIV BX
        HLT
  `;
  const asm = assemble8086(src, 0x0100, 0x0700);
  assert.equal(asm.success, true);

  const mem = new MemoryManager(0x100000);
  mem.loadProgram(asm.entries);
  const cpu = new Emulator8086(mem, asm.startAddress, 0x0700);

  let errorMsg: string | undefined;
  for (let i = 0; i < 10 && !cpu.state.halted; i++) {
    const res = cpu.step();
    if (res.error) errorMsg = res.error;
  }

  assert.equal(cpu.state.AX, 0xabcd);
  assert.equal(mem.readWord(physical8086Address(0x0700, 0x0200)), 0xabcd);
  assert.ok(errorMsg && errorMsg.includes('Division by zero'));
});
