import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumericAtom, splitOperands, stripComment, tokenizeExpression } from './lexer';
import { evalExpression } from './parser';

test('stripComment preserves semicolons inside single and double quoted strings', () => {
  assert.equal(stripComment('MOV A, B ; copy reg'), 'MOV A, B ');
  assert.equal(stripComment("DB 'A;B', 0 ; text"), "DB 'A;B', 0 ");
  assert.equal(stripComment('DB "HI;THERE$", 0 ; msg'), 'DB "HI;THERE$", 0 ');
  assert.equal(stripComment('; full line comment'), '');
});

test('splitOperands handles commas inside quotes and nested parentheses', () => {
  assert.deepEqual(splitOperands("DB 'A,B', 10H, (1 + 2)"), ["DB 'A,B'", '10H', '(1 + 2)']);
  assert.deepEqual(splitOperands('MOV CX, [BX+SI+4]'), ['MOV CX', '[BX+SI+4]']);
  assert.deepEqual(splitOperands('HIGH(1200H + 34H), LOW(1234H)'), ['HIGH(1200H + 34H)', 'LOW(1234H)']);
});

test('parseNumericAtom parses hex, binary, octal, decimal, and char literals', () => {
  assert.equal(parseNumericAtom('3AH'), 0x3a);
  assert.equal(parseNumericAtom('0FFH'), 0xff);
  assert.equal(parseNumericAtom('0x1A2B'), 0x1a2b);
  assert.equal(parseNumericAtom('10101010B'), 0b10101010);
  assert.equal(parseNumericAtom('0b1100'), 0b1100);
  assert.equal(parseNumericAtom('77O'), 0o77);
  assert.equal(parseNumericAtom('77Q'), 0o77);
  assert.equal(parseNumericAtom('255'), 255);
  assert.equal(parseNumericAtom("'Z'"), 90);
  assert.equal(parseNumericAtom('PUSH'), null);
  assert.equal(parseNumericAtom('AH'), null);
});

test('tokenizeExpression and evalExpression evaluate precedence, bitwise ops, $, HIGH/LOW, and symbols', () => {
  const symbols = new Map<string, number>([
    ['BASE', 0x2000],
    ['OFFSET_VAL', 0x14],
    ['MASK', 0x0f],
  ]);

  assert.ok(tokenizeExpression('BASE + OFFSET_VAL * 2'));
  assert.equal(evalExpression('2 + 3 * 4', symbols), 14);
  assert.equal(evalExpression('(2 + 3) * 4', symbols), 20);
  assert.equal(evalExpression('20 / 3', symbols), 6);
  assert.equal(evalExpression('20 % 3', symbols), 2);
  assert.equal(evalExpression('-5 + 12', symbols), 7);
  assert.equal(evalExpression('(0FFH & MASK) | 20H', symbols), 0x2f);
  assert.equal(evalExpression('0AAH ^ 0FFH', symbols), 0x55);
  assert.equal(evalExpression('BASE + OFFSET_VAL', symbols), 0x2014);
  assert.equal(evalExpression('HIGH(1234H)', symbols), 0x12);
  assert.equal(evalExpression('LOW(1234H)', symbols), 0x34);
  assert.equal(evalExpression('OFFSET BASE + 4', symbols), 0x2004);
  assert.equal(evalExpression('$ + 5', symbols, 0x0100), 0x0105);
  assert.equal(evalExpression('10 / 0', symbols), null);
  assert.equal(evalExpression('UNKNOWN_SYM + 1', symbols), null);
});
