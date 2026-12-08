import { tokenizeExpression, type ExprToken } from './lexer';

export interface EvalContext {
  symbols: Map<string, number>;
  currentPc?: number;
}

/**
 * Recursive-descent arithmetic expression evaluator for 8085 and 8086 operands & directives.
 * Supports: +, -, *, /, %, &, |, ^, parentheses (...), unary +/-, $, OFFSET, HIGH(), LOW().
 */
export function evalExpression(
  expr: string,
  symbolsOrCtx: Map<string, number> | EvalContext,
  currentPc?: number
): number | null {
  const ctx: EvalContext =
    symbolsOrCtx instanceof Map
      ? { symbols: symbolsOrCtx, currentPc }
      : symbolsOrCtx;

  const trimmed = expr.trim();
  if (!trimmed) return null;

  const tokens = tokenizeExpression(trimmed);
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  const peek = (): ExprToken | undefined => tokens[pos];
  const consume = (): ExprToken => tokens[pos++];

  const parseBitOr = (): number | null => {
    let left = parseBitXor();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && tok.value === '|') {
        consume();
        const right = parseBitXor();
        if (right === null) return null;
        left = left | right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseBitXor = (): number | null => {
    let left = parseBitAnd();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && tok.value === '^') {
        consume();
        const right = parseBitAnd();
        if (right === null) return null;
        left = left ^ right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseBitAnd = (): number | null => {
    let left = parseAddSub();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && tok.value === '&') {
        consume();
        const right = parseAddSub();
        if (right === null) return null;
        left = left & right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseAddSub = (): number | null => {
    let left = parseMulDiv();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseMulDiv();
        if (right === null) return null;
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        consume();
        const right = parseUnary();
        if (right === null) return null;
        if ((tok.value === '/' || tok.value === '%') && right === 0) return null;
        if (tok.value === '*') left = left * right;
        else if (tok.value === '/') left = Math.trunc(left / right);
        else left = left % right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number | null => {
    const tok = peek();
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const val = parseUnary();
      if (val === null) return null;
      return tok.value === '-' ? -val : val;
    }
    if (tok?.type === 'ident' && tok.value === 'OFFSET') {
      consume();
      return parseUnary();
    }
    if (tok?.type === 'ident' && (tok.value === 'HIGH' || tok.value === 'LOW')) {
      const fn = tok.value;
      consume();
      const val = parseUnary();
      if (val === null) return null;
      return fn === 'HIGH' ? (val >> 8) & 0xff : val & 0xff;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }

    if (tok.type === 'dollar') {
      consume();
      return ctx.currentPc !== undefined ? ctx.currentPc : null;
    }

    if (tok.type === 'ident') {
      consume();
      if (ctx.symbols.has(tok.value)) {
        return ctx.symbols.get(tok.value)!;
      }
      return null;
    }

    if (tok.type === 'lparen') {
      consume();
      const inner = parseBitOr();
      if (inner === null) return null;
      const close = peek();
      if (close?.type !== 'rparen') return null;
      consume();
      return inner;
    }

    return null;
  };

  const result = parseBitOr();
  if (result === null || pos !== tokens.length) return null;
  return result;
}
