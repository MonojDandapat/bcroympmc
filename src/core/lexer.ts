/**
 * Shared Assembly Lexer Utilities for Intel 8085 and Intel 8086.
 */

export type ExprToken =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'dollar' }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '%' | '&' | '|' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

/**
 * Strips `; ...` comments while preserving semicolons inside single- or double-quoted strings.
 */
export function stripComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === ';' && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Splits a comma-separated operand string while respecting quotes and parentheses.
 */
export function splitOperands(rest: string): string[] {
  const result: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;

  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;
    }

    if (ch === ',' && !inSingle && !inDouble && parenDepth === 0) {
      if (current.trim().length > 0) result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) result.push(current.trim());
  return result;
}

/**
 * Parses a standalone numeric or single-character literal.
 * Returns null if the token is a symbolic identifier or invalid literal.
 */
export function parseNumericAtom(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Single character literal e.g. 'A'
  if (trimmed.length === 3 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.charCodeAt(1);
  }

  const upper = trimmed.toUpperCase();

  // 0x1A2B
  if (upper.startsWith('0X') && /^[0-9A-F]+$/.test(upper.slice(2))) {
    return parseInt(upper.slice(2), 16);
  }

  // 1A2BH or 0FFFFH (must begin with a digit so labels like PUSH/AH aren't treated as hex)
  if (upper.endsWith('H') && /^[0-9][0-9A-F]*$/.test(upper.slice(0, -1))) {
    return parseInt(upper.slice(0, -1), 16);
  }

  // 0b1010
  if (upper.startsWith('0B') && /^[01]+$/.test(upper.slice(2))) {
    return parseInt(upper.slice(2), 2);
  }

  // 1010B
  if (upper.endsWith('B') && /^[01]+$/.test(upper.slice(0, -1))) {
    return parseInt(upper.slice(0, -1), 2);
  }

  // 77O or 77Q
  if ((upper.endsWith('O') || upper.endsWith('Q')) && /^[0-7]+$/.test(upper.slice(0, -1))) {
    return parseInt(upper.slice(0, -1), 8);
  }

  // Decimal integer
  if (/^\d+$/.test(upper)) {
    return parseInt(upper, 10);
  }

  return null;
}

/**
 * Tokenizes an assembly expression into numbers, identifiers, `$`, operators, and parentheses.
 * Returns null if an unexpected character or unterminated literal is encountered.
 */
export function tokenizeExpression(expr: string): ExprToken[] | null {
  const tokens: ExprToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '&' || ch === '|' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '$') {
      tokens.push({ type: 'dollar' });
      i++;
      continue;
    }

    if (ch === "'") {
      if (i + 2 < expr.length && expr[i + 2] === "'") {
        tokens.push({ type: 'num', value: expr.charCodeAt(i + 1) });
        i += 3;
        continue;
      }
      return null;
    }

    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[0-9A-Za-z]/.test(expr[j])) j++;
      const word = expr.slice(i, j);
      const parsed = parseNumericAtom(word);
      if (parsed === null) return null;
      tokens.push({ type: 'num', value: parsed });
      i = j;
      continue;
    }

    if (/[A-Za-z_.?]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[A-Za-z0-9_.?$]/.test(expr[j])) j++;
      const ident = expr.slice(i, j).toUpperCase();
      tokens.push({ type: 'ident', value: ident });
      i = j;
      continue;
    }

    return null;
  }

  return tokens;
}
