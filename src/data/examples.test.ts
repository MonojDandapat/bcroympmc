import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE_PROGRAMS } from './examples';
import { DebuggerSession } from '../core/debugger';
import { physical8086Address } from '../core/memory';
import type { ExampleCategory } from '../types/cpu';

const ALL_20_CATEGORIES: ExampleCategory[] = [
  'Addition',
  'Subtraction',
  'Multiplication',
  'Division',
  'Largest in Array',
  'Smallest in Array',
  'Sorting',
  'Array Sum',
  'Block Transfer',
  'Positive & Negative',
  'Even & Odd',
  'Factorial',
  'Fibonacci',
  'Array Search',
  'Loops & Nested Loops',
  'Stack Operations',
  'Subroutines',
  'Conditional Branching',
  'String Operations',
  'Memory Operations',
];

test('Built-in library provides all 20 sample categories for both 8085 and 8086 (40 programs total)', () => {
  assert.equal(EXAMPLE_PROGRAMS.length, 40);

  const cats8085 = new Set(EXAMPLE_PROGRAMS.filter((e) => e.processor === '8085').map((e) => e.category));
  const cats8086 = new Set(EXAMPLE_PROGRAMS.filter((e) => e.processor === '8086').map((e) => e.category));

  assert.equal(cats8085.size, 20);
  assert.equal(cats8086.size, 20);

  for (const cat of ALL_20_CATEGORIES) {
    assert.ok(cats8085.has(cat), `Missing 8085 category: ${cat}`);
    assert.ok(cats8086.has(cat), `Missing 8086 category: ${cat}`);
  }
});

test('All 40 built-in 8085 and 8086 sample programs assemble cleanly and execute to expected results', () => {
  for (const ex of EXAMPLE_PROGRAMS) {
    const session = new DebuggerSession(ex.processor);
    const asm = session.compile(ex.code, ex.processor);
    assert.equal(asm.success, true, `Example ${ex.id} failed to assemble: ${JSON.stringify(asm.diagnostics)}`);

    const run = session.runBatch(5000);
    assert.equal(run.error, undefined, `Example ${ex.id} runtime error: ${run.error}`);
    assert.equal(run.halted, true, `Example ${ex.id} did not halt cleanly`);

    const readSymAddr = (name: string): number => {
      const sym = asm.symbols.find((s) => s.name === name);
      assert.ok(sym, `Symbol ${name} missing in ${ex.id}`);
      return sym.address;
    };

    switch (ex.id) {
      // --- 8085 ---
      case '8085-add':
        assert.equal(session.cpu8085.state.A, 0x00);
        assert.equal(session.mem8085.readByte(0x2502), 0x81);
        assert.equal(session.mem8085.readByte(0x2503), 0x00);
        break;
      case '8085-sub':
        assert.equal(session.cpu8085.state.A, 0x34);
        assert.equal(session.cpu8085.state.B, 0x00);
        assert.equal(session.mem8085.readByte(0x2502), 0x34);
        break;
      case '8085-mul':
        assert.equal(session.mem8085.readWord(0x2502), 60);
        break;
      case '8085-div':
        assert.equal(session.mem8085.readByte(0x2502), 6);
        assert.equal(session.mem8085.readByte(0x2503), 5);
        break;
      case '8085-largest':
        assert.equal(session.cpu8085.state.A, 0x9a);
        assert.equal(session.mem8085.readByte(0x2410), 0x9a);
        break;
      case '8085-smallest':
        assert.equal(session.cpu8085.state.A, 0x09);
        assert.equal(session.mem8085.readByte(0x2410), 0x09);
        break;
      case '8085-sort':
        assert.deepEqual(session.mem8085.getSlice(0x2400, 5), [0x09, 0x15, 0x22, 0x31, 0x42]);
        break;
      case '8085-array-sum':
        assert.equal(session.cpu8085.state.A, 150);
        assert.equal(session.mem8085.readByte(0x2410), 150);
        break;
      case '8085-xfer':
        assert.deepEqual(session.mem8085.getSlice(0x2300, 5), [0x11, 0x22, 0x33, 0x44, 0x55]);
        break;
      case '8085-pos-neg':
        assert.equal(session.cpu8085.state.B, 3);
        assert.equal(session.cpu8085.state.D, 2);
        assert.equal(session.mem8085.readByte(0x2410), 3);
        assert.equal(session.mem8085.readByte(0x2411), 2);
        break;
      case '8085-even-odd':
        assert.equal(session.cpu8085.state.B, 2);
        assert.equal(session.cpu8085.state.D, 3);
        assert.equal(session.mem8085.readByte(0x2410), 2);
        assert.equal(session.mem8085.readByte(0x2411), 3);
        break;
      case '8085-factorial':
        assert.equal(session.cpu8085.state.A, 120);
        assert.equal(session.mem8085.readByte(0x2500), 120);
        break;
      case '8085-fibonacci':
        assert.deepEqual(session.mem8085.getSlice(0x2400, 7), [0, 1, 1, 2, 3, 5, 8]);
        break;
      case '8085-search':
        assert.equal(session.cpu8085.state.B, 1);
        assert.equal(session.mem8085.readByte(0x2410), 2);
        break;
      case '8085-loop':
        assert.equal(session.cpu8085.state.A, 20);
        assert.equal(session.mem8085.readByte(0x2500), 20);
        break;
      case '8085-stack':
        assert.equal((session.cpu8085.state.H << 8) | session.cpu8085.state.L, 0x5678);
        assert.equal((session.cpu8085.state.D << 8) | session.cpu8085.state.E, 0x1234);
        assert.equal(session.cpu8085.state.SP, 0x3fff);
        break;
      case '8085-subroutine':
        assert.equal(session.cpu8085.state.A, 50);
        assert.equal(session.mem8085.readByte(0x2500), 50);
        break;
      case '8085-branch':
        assert.equal(session.cpu8085.state.A, 0x28);
        assert.equal(session.cpu8085.state.B, 0x01);
        break;
      case '8085-string':
        assert.equal(session.cpu8085.state.C, 5);
        assert.deepEqual(session.mem8085.getSlice(0x2450, 6), [66, 67, 82, 79, 89, 0]);
        break;
      case '8085-memory':
        assert.equal((session.cpu8085.state.H << 8) | session.cpu8085.state.L, 0x1234);
        assert.equal(session.mem8085.readWord(0x2402), 0x1234);
        assert.equal(session.mem8085.readByte(0x2410), 0x0a);
        break;

      // --- 8086 ---
      case '8086-add':
        assert.equal(session.cpu8086.state.AX, 0x1c75);
        assert.equal(session.cpu8086.state.DX, 0x0001);
        break;
      case '8086-sub':
        assert.equal(session.cpu8086.state.AX, 0x3650);
        break;
      case '8086-mul':
        assert.equal(session.cpu8086.state.AX, 0x17a0);
        assert.equal(session.cpu8086.state.DX, 0x0000);
        break;
      case '8086-div':
        assert.equal(session.cpu8086.state.AX, 14);
        assert.equal(session.cpu8086.state.DX, 2);
        break;
      case '8086-largest':
        assert.equal(session.cpu8086.state.AX, 108);
        assert.equal(session.mem8086.readWord(physical8086Address(session.cpu8086.state.DS, 0x0200)), 108);
        break;
      case '8086-smallest':
        assert.equal(session.cpu8086.state.AX, 15);
        assert.equal(session.mem8086.readWord(physical8086Address(session.cpu8086.state.DS, 0x0200)), 15);
        break;
      case '8086-sort':
        assert.deepEqual(session.mem8086.getSlice(readSymAddr('ARR'), 5), [0x10, 0x20, 0x30, 0x40, 0x50]);
        break;
      case '8086-array':
        assert.equal(session.cpu8086.state.AX, 150);
        break;
      case '8086-block-xfer':
        assert.deepEqual(session.mem8086.getSlice(readSymAddr('DST'), 6), [0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
        assert.equal(session.cpu8086.state.CX, 0);
        break;
      case '8086-pos-neg':
        assert.equal(session.cpu8086.state.BX, 3);
        assert.equal(session.cpu8086.state.DX, 3);
        break;
      case '8086-even-odd':
        assert.equal(session.cpu8086.state.BX, 3);
        assert.equal(session.cpu8086.state.DX, 3);
        break;
      case '8086-loop':
        assert.equal(session.cpu8086.state.AX, 120);
        assert.equal(session.cpu8086.state.CX, 0);
        break;
      case '8086-fibonacci': {
        assert.equal(session.cpu8086.state.AX, 13);
        const fibAddr = readSymAddr('FIB');
        const terms = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => session.mem8086.readWord(fibAddr + i * 2));
        assert.deepEqual(terms, [0, 1, 1, 2, 3, 5, 8, 13]);
        break;
      }
      case '8086-search':
        assert.equal(session.cpu8086.state.AX, 1);
        assert.equal(session.cpu8086.state.BX, 2);
        break;
      case '8086-nested-loop':
        assert.equal(session.cpu8086.state.AX, 12);
        assert.equal(session.cpu8086.state.SP, 0xfffe);
        break;
      case '8086-stack':
        assert.equal(session.cpu8086.state.AX, 0x2222);
        assert.equal(session.cpu8086.state.BX, 0x1111);
        assert.equal(session.cpu8086.state.SP, 0xfffe);
        assert.equal(session.cpu8086.state.flags.CF, true);
        break;
      case '8086-subroutine':
        assert.equal(session.cpu8086.state.AX, 86);
        assert.equal(session.cpu8086.state.SP, 0xfffe);
        break;
      case '8086-branch':
        assert.equal(session.cpu8086.state.AX & 0xff, 15);
        assert.equal(run.outputs.join(''), 'OK');
        assert.equal(session.mem8086.readWord(physical8086Address(session.cpu8086.state.DS, 0x0200)), 15);
        break;
      case '8086-xfer':
        assert.equal(run.outputs.join(''), 'BCROYMPMC');
        assert.equal(session.cpu8086.state.CX, 0);
        break;
      case '8086-memory': {
        assert.equal(session.cpu8086.state.AX, 0xa5a5);
        assert.equal(session.cpu8086.state.DX, 0x1234);
        const bufAddr = readSymAddr('BUF');
        const words = [0, 1, 2, 3].map((i) => session.mem8086.readWord(bufAddr + i * 2));
        assert.deepEqual(words, [0xa5a5, 0xa5a5, 0x1234, 0xa5a5]);
        break;
      }
      default:
        assert.fail(`Missing assertion case for example: ${ex.id}`);
    }
  }
});
