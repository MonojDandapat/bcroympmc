import type {
  AssemblyDiagnostic,
  AssemblyResult,
  MachineCodeEntry,
  SymbolEntry,
} from '../../types/cpu';
import { parseNumericAtom, splitOperands, stripComment } from '../lexer';
import { formatHex, physical8086Address } from '../memory';
import { evalExpression } from '../parser';
import { REG16_8086, REG8_8086, SREG_8086 } from './instructions8086';

interface ParsedLine8086 {
  lineNumber: number;
  raw: string;
  label?: string;
  prefix?: string;
  mnemonic?: string;
  operands: string[];
}

type OperandKind = 'reg8' | 'reg16' | 'sreg' | 'mem' | 'imm';

interface MemSpec {
  segOverride?: number; // 0=ES,1=CS,2=SS,3=DS
  base?: 'BX' | 'BP';
  index?: 'SI' | 'DI';
  dispExpr?: string;
  dispOffset: number; // resolved offset (or 0 if unresolved in pass 1)
  hasDisp: boolean;
  isDirectOnly: boolean;
  sizeHint?: 1 | 2; // 1 = BYTE PTR, 2 = WORD PTR
}

interface ParsedOperand {
  kind: OperandKind;
  raw: string;
  regCode?: number;
  mem?: MemSpec;
  immVal?: number;
  immResolved?: boolean;
  sizeHint?: 1 | 2;
}

const SINGLE_BYTE_8086: Record<string, number> = {
  NOP: 0x90,
  HLT: 0xf4,
  WAIT: 0x9b,
  LOCK: 0xf0,
  CMC: 0xf5,
  CLC: 0xf8,
  STC: 0xf9,
  CLI: 0xfa,
  STI: 0xfb,
  CLD: 0xfc,
  STD: 0xfd,
  CBW: 0x98,
  CWD: 0x99,
  PUSHF: 0x9c,
  POPF: 0x9d,
  SAHF: 0x9e,
  LAHF: 0x9f,
  DAA: 0x27,
  DAS: 0x2f,
  AAA: 0x37,
  AAS: 0x3f,
  XLAT: 0xd7,
  XLATB: 0xd7,
  INTO: 0xce,
  IRET: 0xcf,
  MOVSB: 0xa4,
  MOVSW: 0xa5,
  CMPSB: 0xa6,
  CMPSW: 0xa7,
  STOSB: 0xaa,
  STOSW: 0xab,
  LODSB: 0xac,
  LODSW: 0xad,
  SCASB: 0xae,
  SCASW: 0xaf,
  REP: 0xf3,
  REPE: 0xf3,
  REPZ: 0xf3,
  REPNE: 0xf2,
  REPNZ: 0xf2,
};

const REPEAT_PREFIXES: Record<string, number> = {
  REP: 0xf3,
  REPE: 0xf3,
  REPZ: 0xf3,
  REPNE: 0xf2,
  REPNZ: 0xf2,
};

const COND_JUMPS_8086: Record<string, number> = {
  JO: 0x70,
  JNO: 0x71,
  JB: 0x72,
  JC: 0x72,
  JNAE: 0x72,
  JAE: 0x73,
  JNB: 0x73,
  JNC: 0x73,
  JE: 0x74,
  JZ: 0x74,
  JNE: 0x75,
  JNZ: 0x75,
  JBE: 0x76,
  JNA: 0x76,
  JA: 0x77,
  JNBE: 0x77,
  JS: 0x78,
  JNS: 0x79,
  JP: 0x7a,
  JPE: 0x7a,
  JNP: 0x7b,
  JPO: 0x7b,
  JL: 0x7c,
  JNGE: 0x7c,
  JGE: 0x7d,
  JNL: 0x7d,
  JLE: 0x7e,
  JNG: 0x7e,
  JG: 0x7f,
  JNLE: 0x7f,
  LOOPNE: 0xe0,
  LOOPNZ: 0xe0,
  LOOPE: 0xe1,
  LOOPZ: 0xe1,
  LOOP: 0xe2,
  JCXZ: 0xe3,
};

const ALU_OP_IDX: Record<string, number> = {
  ADD: 0,
  OR: 1,
  ADC: 2,
  SBB: 3,
  AND: 4,
  SUB: 5,
  XOR: 6,
  CMP: 7,
};

const SHIFT_OP_IDX: Record<string, number> = {
  ROL: 0,
  ROR: 1,
  RCL: 2,
  RCR: 3,
  SHL: 4,
  SAL: 4,
  SHR: 5,
  SAR: 7,
};

const GROUP3_OP_IDX: Record<string, number> = {
  NOT: 2,
  NEG: 3,
  MUL: 4,
  IMUL: 5,
  DIV: 6,
  IDIV: 7,
};

function parseFarTarget(
  raw: string,
  symbols: Map<string, number>,
  currentIp: number
): { isFar: boolean; seg?: number; off?: number; resolved: boolean } {
  const trimmed = raw.trim();
  const hasFarKw = /^FAR(?:\s+PTR)?\s+/i.test(trimmed);
  const body = trimmed.replace(/^FAR(?:\s+PTR)?\s+/i, '').trim();
  const colonIdx = body.indexOf(':');
  if (colonIdx === -1) return { isFar: false, resolved: false };
  const left = body.slice(0, colonIdx).trim();
  const right = body.slice(colonIdx + 1).trim();
  if (!left || !right || right.includes('[') || left.toUpperCase() in SREG_8086) {
    return { isFar: false, resolved: false };
  }
  const seg = evalExpression(left, symbols, currentIp);
  const off = evalExpression(right, symbols, currentIp);
  if (hasFarKw || (seg !== null || /^[A-Za-z0-9_.$?()+\-*/]+$/.test(left))) {
    return {
      isFar: true,
      seg: seg ?? 0,
      off: off ?? 0,
      resolved: seg !== null && off !== null,
    };
  }
  return { isFar: false, resolved: false };
}

function isDbStringLiteral(op: string): string | null {
  if (op.length >= 2 && op.startsWith('"') && op.endsWith('"') && !op.slice(1, -1).includes('"')) {
    return op.slice(1, -1);
  }
  if (op.length >= 2 && op.startsWith("'") && op.endsWith("'") && !op.slice(1, -1).includes("'")) {
    return op.slice(1, -1);
  }
  return null;
}

function parseLine8086(raw: string, lineNumber: number): ParsedLine8086 {
  const clean = stripComment(raw).trim();
  if (!clean) return { lineNumber, raw, operands: [] };

  let remainder = clean;
  let label: string | undefined;

  const colonIdx = remainder.indexOf(':');
  // Avoid treating segment prefix ES:[BX] as a label!
  if (colonIdx !== -1) {
    const beforeColon = remainder.slice(0, colonIdx).trim();
    const upperBefore = beforeColon.toUpperCase();
    if (
      !(upperBefore in SREG_8086) &&
      /^[A-Za-z_.$?][A-Za-z0-9_.$?]*$/.test(beforeColon) &&
      !beforeColon.includes(' ') &&
      !beforeColon.includes('[')
    ) {
      label = upperBefore;
      remainder = remainder.slice(colonIdx + 1).trim();
    }
  }

  if (!remainder) return { lineNumber, raw, label, operands: [] };

  const tokens = remainder.split(/\s+/);
  const t0 = tokens[0].toUpperCase();
  const t1 = tokens[1]?.toUpperCase();

  // Check data / equ / proc directives without colon: e.g. ARR DB 10, 20 or MAIN PROC
  if (!label && t1 && ['EQU', 'DB', 'DW', 'DS', 'PROC', 'SEGMENT'].includes(t1)) {
    label = t0;
    remainder = remainder.slice(tokens[0].length).trim();
  } else if (!label && (t0 === 'ENDP' || t0 === 'ENDS')) {
    return { lineNumber, raw, label, mnemonic: t0, operands: [] };
  } else if (t1 && (t1 === 'ENDP' || t1 === 'ENDS')) {
    label = t0;
    return { lineNumber, raw, label, mnemonic: t1, operands: [] };
  }

  const parts = remainder.split(/\s+/);
  let prefix: string | undefined;
  if (parts[0].toUpperCase() in REPEAT_PREFIXES && parts.length > 1) {
    prefix = parts[0].toUpperCase();
    remainder = remainder.slice(parts[0].length).trim();
  }

  const firstSpace = remainder.search(/\s/);
  if (firstSpace === -1) {
    return {
      lineNumber,
      raw,
      label,
      prefix,
      mnemonic: remainder.toUpperCase(),
      operands: [],
    };
  }

  const mnemonic = remainder.slice(0, firstSpace).toUpperCase();
  const operandStr = remainder.slice(firstSpace + 1).trim();
  const operands = operandStr ? splitOperands(operandStr) : [];

  return { lineNumber, raw, label, prefix, mnemonic, operands };
}

function parseOperand(
  rawOp: string,
  symbols: Map<string, number>,
  varSizes: Map<string, 1 | 2>,
  currentIp: number,
  errors: string[]
): ParsedOperand | null {
  let op = rawOp.trim();
  let sizeHint: 1 | 2 | undefined;

  const bytePtrMatch = op.match(/^BYTE(?:\s+PTR)?\s+(.+)$/i);
  const wordPtrMatch = op.match(/^WORD(?:\s+PTR)?\s+(.+)$/i);
  if (bytePtrMatch) {
    sizeHint = 1;
    op = bytePtrMatch[1].trim();
  } else if (wordPtrMatch) {
    sizeHint = 2;
    op = wordPtrMatch[1].trim();
  }

  const upper = op.toUpperCase();

  if (upper in REG8_8086 && !sizeHint) {
    return { kind: 'reg8', raw: rawOp, regCode: REG8_8086[upper], sizeHint: 1 };
  }
  if (upper in REG16_8086 && !sizeHint) {
    return { kind: 'reg16', raw: rawOp, regCode: REG16_8086[upper], sizeHint: 2 };
  }
  if (upper in SREG_8086 && !sizeHint) {
    return { kind: 'sreg', raw: rawOp, regCode: SREG_8086[upper], sizeHint: 2 };
  }

  // Support ARR[BX+SI] syntax -> rewrite as [ARR+BX+SI]
  let segOverride: number | undefined;
  let working = op;
  const segMatch = working.match(/^(ES|CS|SS|DS)\s*:\s*(.+)$/i);
  if (segMatch) {
    segOverride = SREG_8086[segMatch[1].toUpperCase()];
    working = segMatch[2].trim();
  }

  const bracketIdx = working.indexOf('[');
  if (bracketIdx !== -1 && working.endsWith(']')) {
    const outerPrefix = working.slice(0, bracketIdx).trim();
    const inner = working.slice(bracketIdx + 1, -1).trim();
    const combined = outerPrefix ? `${outerPrefix}+${inner}` : inner;

    // Parse terms inside [...] respecting parentheses and quotes
    const terms: { sign: number; text: string }[] = [];
    let curr = '';
    let sign = 1;
    let parenDepth = 0;
    let inSingle = false;
    for (let i = 0; i < combined.length; i++) {
      const ch = combined[i];
      if (ch === "'") inSingle = !inSingle;
      if (!inSingle) {
        if (ch === '(') parenDepth++;
        else if (ch === ')' && parenDepth > 0) parenDepth--;
      }
      if (!inSingle && parenDepth === 0 && (ch === '+' || ch === '-')) {
        if (curr.trim()) terms.push({ sign, text: curr.trim() });
        sign = ch === '-' ? -1 : 1;
        curr = '';
      } else {
        curr += ch;
      }
    }
    if (curr.trim()) terms.push({ sign, text: curr.trim() });

    let base: 'BX' | 'BP' | undefined;
    let index: 'SI' | 'DI' | undefined;
    const dispParts: string[] = [];

    for (const t of terms) {
      const u = t.text.toUpperCase();
      if (t.sign === 1 && (u === 'BX' || u === 'BP')) {
        if (base) {
          errors.push(`Invalid memory operand "${rawOp}": cannot use two base registers (${base} and ${u}).`);
          return null;
        }
        base = u;
      } else if (t.sign === 1 && (u === 'SI' || u === 'DI')) {
        if (index) {
          errors.push(`Invalid memory operand "${rawOp}": cannot use two index registers (${index} and ${u}).`);
          return null;
        }
        index = u;
      } else if (u in REG16_8086 || u in REG8_8086) {
        errors.push(`Register "${u}" cannot be used for 8086 memory indirect addressing (use BX, BP, SI, or DI).`);
        return null;
      } else {
        dispParts.push((t.sign < 0 ? '-' : '+') + t.text);
        if (!sizeHint && varSizes.has(u)) {
          sizeHint = varSizes.get(u);
        }
      }
    }

    const dispExpr = dispParts.join('');
    let dispOffset = 0;
    const hasDisp = dispParts.length > 0;
    if (hasDisp) {
      const ev = evalExpression(dispExpr, symbols, currentIp);
      if (ev !== null) {
        dispOffset = ev;
      }
    }

    return {
      kind: 'mem',
      raw: rawOp,
      sizeHint,
      mem: {
        segOverride,
        base,
        index,
        dispExpr,
        dispOffset,
        hasDisp,
        isDirectOnly: !base && !index,
        sizeHint,
      },
    };
  }

  // Immediate expression
  const immVal = evalExpression(op, symbols, currentIp);
  return {
    kind: 'imm',
    raw: rawOp,
    immVal: immVal ?? 0,
    immResolved: immVal !== null,
    sizeHint,
  };
}

function encodeModRM(
  regField: number,
  target: ParsedOperand,
  symbols: Map<string, number>,
  currentIp: number
): { bytes: number[]; prefix?: number; unresolved: boolean } {
  if (target.kind === 'reg8' || target.kind === 'reg16') {
    return {
      bytes: [(0b11 << 6) | ((regField & 7) << 3) | (target.regCode! & 7)],
      unresolved: false,
    };
  }

  const mem = target.mem!;
  let prefix: number | undefined;
  if (mem.segOverride !== undefined) {
    prefix = [0x26, 0x2e, 0x36, 0x3e][mem.segOverride];
  }

  if (mem.isDirectOnly) {
    const val = mem.hasDisp ? evalExpression(mem.dispExpr!, symbols, currentIp) : 0;
    const addr = (val ?? 0) & 0xffff;
    return {
      prefix,
      bytes: [((regField & 7) << 3) | 0b110, addr & 0xff, (addr >> 8) & 0xff],
      unresolved: val === null,
    };
  }

  // Determine r/m code from base + index
  let rm = 0;
  if (mem.base === 'BX' && mem.index === 'SI') rm = 0;
  else if (mem.base === 'BX' && mem.index === 'DI') rm = 1;
  else if (mem.base === 'BP' && mem.index === 'SI') rm = 2;
  else if (mem.base === 'BP' && mem.index === 'DI') rm = 3;
  else if (!mem.base && mem.index === 'SI') rm = 4;
  else if (!mem.base && mem.index === 'DI') rm = 5;
  else if (mem.base === 'BP' && !mem.index) rm = 6;
  else if (mem.base === 'BX' && !mem.index) rm = 7;

  let disp = 0;
  let unresolved = false;
  if (mem.hasDisp) {
    const ev = evalExpression(mem.dispExpr!, symbols, currentIp);
    if (ev === null) {
      unresolved = true;
      disp = 0x1000; // Reserve 16-bit disp during Pass 1
    } else {
      disp = ev;
    }
  }

  // [BP] with no disp must encode as [BP+0] (mod=01, disp8=0)
  if (!mem.hasDisp && mem.base === 'BP' && !mem.index) {
    return {
      prefix,
      bytes: [(0b01 << 6) | ((regField & 7) << 3) | rm, 0x00],
      unresolved,
    };
  }

  if (!mem.hasDisp || (disp === 0 && !(mem.base === 'BP' && !mem.index))) {
    return {
      prefix,
      bytes: [(0b00 << 6) | ((regField & 7) << 3) | rm],
      unresolved,
    };
  }

  if (!unresolved && disp >= -128 && disp <= 127) {
    return {
      prefix,
      bytes: [(0b01 << 6) | ((regField & 7) << 3) | rm, disp & 0xff],
      unresolved: false,
    };
  }

  return {
    prefix,
    bytes: [
      (0b10 << 6) | ((regField & 7) << 3) | rm,
      disp & 0xff,
      (disp >> 8) & 0xff,
    ],
    unresolved,
  };
}

function encodeInstruction8086(
  pl: ParsedLine8086,
  ip: number,
  symbols: Map<string, number>,
  varSizes: Map<string, 1 | 2>,
  isFinalPass: boolean
): { bytes: number[]; errors: string[]; isDirective: boolean } {
  const errors: string[] = [];
  const m = pl.mnemonic;
  const ops = pl.operands;

  if (!m) return { bytes: [], errors, isDirective: true };

  // Handle ignored MASM boilerplate directives cleanly
  if (
    ['ORG', 'EQU', 'END', 'ASSUME', 'SEGMENT', 'ENDS', 'PROC', 'ENDP', '.MODEL', '.STACK', '.DATA', '.CODE'].includes(m)
  ) {
    return { bytes: [], errors, isDirective: true };
  }

  if (m === 'DB') {
    const out: number[] = [];
    if (ops.length === 0) errors.push('DB requires at least one byte or string.');
    for (const op of ops) {
      const dupMatch = op.match(/^(\d+)\s+DUP\s*\((.+)\)$/i);
      const str = isDbStringLiteral(op);
      if (dupMatch) {
        const count = parseInt(dupMatch[1], 10);
        const fillVal = dupMatch[2].trim() === '?' ? 0 : (evalExpression(dupMatch[2], symbols, ip) ?? 0);
        for (let i = 0; i < count; i++) out.push(fillVal & 0xff);
      } else if (str !== null) {
        for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
      } else if (op === '?') {
        out.push(0);
      } else {
        const v = evalExpression(op, symbols, ip);
        if (v === null) {
          if (isFinalPass) errors.push(`Unresolved DB expression "${op}".`);
          out.push(0);
        } else {
          out.push(v & 0xff);
        }
      }
    }
    return { bytes: out, errors, isDirective: true };
  }

  if (m === 'DW') {
    const out: number[] = [];
    if (ops.length === 0) errors.push('DW requires at least one 16-bit word.');
    for (const op of ops) {
      const dupMatch = op.match(/^(\d+)\s+DUP\s*\((.+)\)$/i);
      if (dupMatch) {
        const count = parseInt(dupMatch[1], 10);
        const fillVal = dupMatch[2].trim() === '?' ? 0 : (evalExpression(dupMatch[2], symbols, ip) ?? 0);
        for (let i = 0; i < count; i++) out.push(fillVal & 0xff, (fillVal >> 8) & 0xff);
      } else if (op === '?') {
        out.push(0, 0);
      } else {
        const v = evalExpression(op, symbols, ip);
        if (v === null) {
          if (isFinalPass) errors.push(`Unresolved DW expression "${op}".`);
          out.push(0, 0);
        } else {
          out.push(v & 0xff, (v >> 8) & 0xff);
        }
      }
    }
    return { bytes: out, errors, isDirective: true };
  }

  if (m === 'DS') {
    const out: number[] = [];
    const count = evalExpression(ops[0] ?? '0', symbols, ip);
    if (count === null || count < 0) {
      if (isFinalPass) errors.push(`Invalid DS size "${ops[0] ?? ''}".`);
    } else {
      for (let i = 0; i < count; i++) out.push(0);
    }
    return { bytes: out, errors, isDirective: true };
  }

  const out: number[] = [];
  if (pl.prefix) {
    out.push(REPEAT_PREFIXES[pl.prefix]);
  }

  if (m in SINGLE_BYTE_8086) {
    if (ops.length !== 0) errors.push(`${m} does not accept operands.`);
    out.push(SINGLE_BYTE_8086[m]);
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'JMP') {
    if (ops.length !== 1) {
      errors.push('JMP requires 1 target operand.');
      return { bytes: out, errors, isDirective: false };
    }
    const rawTarget = ops[0].trim();
    const farTarget = parseFarTarget(rawTarget, symbols, ip);
    if (farTarget.isFar) {
      if (isFinalPass && !farTarget.resolved) {
        errors.push(`Unresolved FAR JMP target "${rawTarget}".`);
      }
      out.push(
        0xea,
        farTarget.off! & 0xff,
        (farTarget.off! >> 8) & 0xff,
        farTarget.seg! & 0xff,
        (farTarget.seg! >> 8) & 0xff
      );
      return { bytes: out, errors, isDirective: false };
    }
    const forceShort = /^SHORT\s+/i.test(rawTarget);
    const forceNear = /^NEAR(?:\s+PTR)?\s+/i.test(rawTarget);
    const forceFarMem = /^FAR(?:\s+PTR)?\s+/i.test(rawTarget);
    const cleaned = rawTarget.replace(/^(SHORT|NEAR(?:\s+PTR)?|FAR(?:\s+PTR)?)\s+/i, '').trim();
    const targetOp = parseOperand(cleaned, symbols, varSizes, ip, errors);
    if (!targetOp) return { bytes: out, errors, isDirective: false };

    if (targetOp.kind === 'reg16' || targetOp.kind === 'mem') {
      const res = encodeModRM(forceFarMem ? 5 : 4, targetOp, symbols, ip);
      if (isFinalPass && res.unresolved) errors.push(`Unresolved memory displacement in "${targetOp.raw}".`);
      if (res.prefix !== undefined) out.push(res.prefix);
      out.push(0xff, ...res.bytes);
      return { bytes: out, errors, isDirective: false };
    }

    if (targetOp.kind !== 'imm') {
      errors.push(`Invalid JMP target "${ops[0]}".`);
      return { bytes: out, errors, isDirective: false };
    }

    if (!targetOp.immResolved) {
      if (isFinalPass) errors.push(`Unresolved JMP target "${ops[0]}".`);
      if (forceShort) out.push(0xeb, 0x00);
      else out.push(0xe9, 0x00, 0x00);
      return { bytes: out, errors, isDirective: false };
    }

    const relShort = targetOp.immVal! - (ip + out.length + 2);
    if (forceShort || (!forceNear && relShort >= -128 && relShort <= 127)) {
      if (isFinalPass && (relShort < -128 || relShort > 127)) {
        errors.push(`SHORT JMP target "${ops[0]}" out of range (${relShort}).`);
      }
      out.push(0xeb, relShort & 0xff);
    } else {
      const relNear = targetOp.immVal! - (ip + out.length + 3);
      out.push(0xe9, relNear & 0xff, (relNear >> 8) & 0xff);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'CALL' && ops.length === 1) {
    const rawTarget = ops[0].trim();
    const farTarget = parseFarTarget(rawTarget, symbols, ip);
    if (farTarget.isFar) {
      if (isFinalPass && !farTarget.resolved) {
        errors.push(`Unresolved FAR CALL target "${rawTarget}".`);
      }
      out.push(
        0x9a,
        farTarget.off! & 0xff,
        (farTarget.off! >> 8) & 0xff,
        farTarget.seg! & 0xff,
        (farTarget.seg! >> 8) & 0xff
      );
      return { bytes: out, errors, isDirective: false };
    }
  }

  const parsedOps: ParsedOperand[] = [];
  for (const op of ops) {
    const parsed = parseOperand(op, symbols, varSizes, ip, errors);
    if (!parsed) return { bytes: out, errors, isDirective: false };
    parsedOps.push(parsed);
  }

  const emitModRMBytes = (regField: number, target: ParsedOperand): number[] => {
    const res = encodeModRM(regField, target, symbols, ip);
    if (isFinalPass && res.unresolved) {
      errors.push(`Unresolved memory displacement in "${target.raw}".`);
    }
    if (res.prefix !== undefined) out.push(res.prefix);
    return res.bytes;
  };

  // Conditional jumps & LOOP / JCXZ
  if (m in COND_JUMPS_8086) {
    if (parsedOps.length !== 1 || parsedOps[0].kind !== 'imm') {
      errors.push(`${m} requires a single target label or offset.`);
      return { bytes: out, errors, isDirective: false };
    }
    const op = parsedOps[0];
    let rel8 = 0;
    if (op.immResolved) {
      rel8 = op.immVal! - (ip + out.length + 2);
      if (isFinalPass && (rel8 < -128 || rel8 > 127)) {
        errors.push(`Jump target "${op.raw}" is out of short relative range (-128..+127, got ${rel8}).`);
      }
    } else if (isFinalPass) {
      errors.push(`Unresolved jump target "${op.raw}".`);
    }
    out.push(COND_JUMPS_8086[m], rel8 & 0xff);
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'CALL') {
    if (parsedOps.length !== 1) {
      errors.push('CALL requires 1 procedure label or reg16/mem16 operand.');
      return { bytes: out, errors, isDirective: false };
    }
    const target = parsedOps[0];
    if (target.kind === 'reg16' || target.kind === 'mem') {
      const rmBytes = emitModRMBytes(2, target);
      out.push(0xff, ...rmBytes);
    } else if (target.kind === 'imm') {
      if (isFinalPass && !target.immResolved) {
        errors.push(`Unresolved CALL target "${target.raw}".`);
      }
      const rel16 = target.immResolved ? target.immVal! - (ip + out.length + 3) : 0;
      out.push(0xe8, rel16 & 0xff, (rel16 >> 8) & 0xff);
    } else {
      errors.push(`Invalid CALL operand "${target.raw}".`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'RET' || m === 'RETF') {
    const isFar = m === 'RETF';
    if (parsedOps.length === 0) {
      out.push(isFar ? 0xcb : 0xc3);
    } else if (parsedOps.length === 1 && parsedOps[0].kind === 'imm') {
      if (isFinalPass && !parsedOps[0].immResolved) errors.push(`Unresolved ${m} immediate "${parsedOps[0].raw}".`);
      const v = parsedOps[0].immVal! & 0xffff;
      out.push(isFar ? 0xca : 0xc2, v & 0xff, (v >> 8) & 0xff);
    } else {
      errors.push(`${m} accepts either no operands or a 16-bit immediate stack pop count.`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'INT') {
    if (parsedOps.length !== 1 || parsedOps[0].kind !== 'imm') {
      errors.push('INT requires an 8-bit interrupt number (e.g. INT 21H).');
      return { bytes: out, errors, isDirective: false };
    }
    if (isFinalPass && !parsedOps[0].immResolved) {
      errors.push(`Unresolved INT vector "${parsedOps[0].raw}".`);
    }
    const vec = parsedOps[0].immVal! & 0xff;
    if (vec === 3) out.push(0xcc);
    else out.push(0xcd, vec);
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'AAM' || m === 'AAD') {
    const base = m === 'AAM' ? 0xd4 : 0xd5;
    if (parsedOps.length === 0) out.push(base, 0x0a);
    else if (parsedOps.length === 1 && parsedOps[0].kind === 'imm') out.push(base, parsedOps[0].immVal! & 0xff);
    else errors.push(`${m} accepts optional 8-bit base immediate.`);
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'PUSH' || m === 'POP') {
    if (parsedOps.length !== 1) {
      errors.push(`${m} requires 1 operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    const op = parsedOps[0];
    if (op.kind === 'reg16') {
      out.push((m === 'PUSH' ? 0x50 : 0x58) + op.regCode!);
    } else if (op.kind === 'sreg') {
      if (m === 'POP' && op.regCode === 1) {
        errors.push('POP CS is not permitted on Intel 8086.');
      } else {
        out.push((m === 'PUSH' ? 0x06 : 0x07) + (op.regCode! << 3));
      }
    } else if (op.kind === 'mem') {
      const rmBytes = emitModRMBytes(m === 'PUSH' ? 6 : 0, op);
      out.push(m === 'PUSH' ? 0xff : 0x8f, ...rmBytes);
    } else {
      errors.push(`${m} requires a 16-bit register, segment register, or word memory operand.`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'INC' || m === 'DEC') {
    if (parsedOps.length !== 1) {
      errors.push(`${m} requires 1 operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    const op = parsedOps[0];
    const regField = m === 'INC' ? 0 : 1;
    if (op.kind === 'reg16') {
      out.push((m === 'INC' ? 0x40 : 0x48) + op.regCode!);
    } else if (op.kind === 'reg8') {
      const rmBytes = emitModRMBytes(regField, op);
      out.push(0xfe, ...rmBytes);
    } else if (op.kind === 'mem') {
      const isWord = op.sizeHint === 2;
      if (isFinalPass && !op.sizeHint) {
        errors.push(`Ambiguous operand size for ${m} ${op.raw}. Specify BYTE PTR or WORD PTR.`);
      }
      const rmBytes = emitModRMBytes(regField, op);
      out.push(isWord ? 0xff : 0xfe, ...rmBytes);
    } else {
      errors.push(`${m} cannot operate on immediate or segment register.`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m in GROUP3_OP_IDX) {
    if (parsedOps.length !== 1) {
      errors.push(`${m} requires 1 operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    const op = parsedOps[0];
    if (op.kind === 'imm' || op.kind === 'sreg') {
      errors.push(`${m} requires a register or memory operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    if (op.kind === 'mem' && !op.sizeHint && isFinalPass) {
      errors.push(`Ambiguous operand size for ${m} ${op.raw}. Specify BYTE PTR or WORD PTR.`);
    }
    const w = op.kind === 'reg16' || op.sizeHint === 2 ? 1 : 0;
    const rmBytes = emitModRMBytes(GROUP3_OP_IDX[m], op);
    out.push(0xf6 + w, ...rmBytes);
    return { bytes: out, errors, isDirective: false };
  }

  if (m in SHIFT_OP_IDX) {
    if (parsedOps.length !== 2) {
      errors.push(`${m} requires 2 operands: ${m} op, 1|CL.`);
      return { bytes: out, errors, isDirective: false };
    }
    const dst = parsedOps[0];
    const cnt = parsedOps[1];
    if (dst.kind === 'imm' || dst.kind === 'sreg') {
      errors.push(`Invalid destination "${dst.raw}" for ${m}.`);
      return { bytes: out, errors, isDirective: false };
    }
    if (dst.kind === 'mem' && !dst.sizeHint && isFinalPass) {
      errors.push(`Ambiguous operand size for ${m} ${dst.raw}. Specify BYTE PTR or WORD PTR.`);
    }
    const w = dst.kind === 'reg16' || dst.sizeHint === 2 ? 1 : 0;
    const rmBytes = emitModRMBytes(SHIFT_OP_IDX[m], dst);
    if (cnt.kind === 'reg8' && cnt.regCode === 1) {
      // CL
      out.push(0xd2 + w, ...rmBytes);
    } else if (cnt.kind === 'imm' && cnt.immResolved && cnt.immVal === 1) {
      out.push(0xd0 + w, ...rmBytes);
    } else {
      errors.push(`Intel 8086 ${m} count must be 1 or CL.`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'LEA' || m === 'LDS' || m === 'LES') {
    if (parsedOps.length !== 2 || parsedOps[0].kind !== 'reg16') {
      errors.push(`${m} requires a 16-bit register and a memory operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    let srcOp = parsedOps[1];
    // Support standard MASM syntax: `LEA SI, ARR` (without brackets) in addition to `LEA SI, [ARR]`
    if (srcOp.kind === 'imm' && parseNumericAtom(ops[1].trim()) === null) {
      const cleanedExpr = ops[1].trim().replace(/^OFFSET\s+/i, '').trim();
      srcOp = {
        kind: 'mem',
        raw: ops[1],
        mem: {
          dispExpr: cleanedExpr,
          dispOffset: srcOp.immVal ?? 0,
          hasDisp: true,
          isDirectOnly: true,
        },
      };
    }
    if (srcOp.kind !== 'mem') {
      errors.push(`${m} requires a 16-bit register and a memory operand.`);
      return { bytes: out, errors, isDirective: false };
    }
    const opcode = m === 'LEA' ? 0x8d : m === 'LDS' ? 0xc5 : 0xc4;
    const rmBytes = emitModRMBytes(parsedOps[0].regCode!, srcOp);
    out.push(opcode, ...rmBytes);
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'IN' || m === 'OUT') {
    if (parsedOps.length !== 2) {
      errors.push(`${m} requires 2 operands.`);
      return { bytes: out, errors, isDirective: false };
    }
    const accOp = m === 'IN' ? parsedOps[0] : parsedOps[1];
    const portOp = m === 'IN' ? parsedOps[1] : parsedOps[0];
    if (!((accOp.kind === 'reg8' && accOp.regCode === 0) || (accOp.kind === 'reg16' && accOp.regCode === 0))) {
      errors.push(`${m} accumulator operand must be AL or AX.`);
      return { bytes: out, errors, isDirective: false };
    }
    const w = accOp.kind === 'reg16' ? 1 : 0;
    if (portOp.kind === 'reg16' && portOp.regCode === 2) {
      // DX
      out.push((m === 'IN' ? 0xec : 0xee) + w);
    } else if (portOp.kind === 'imm') {
      if (isFinalPass && !portOp.immResolved) errors.push(`Unresolved port "${portOp.raw}".`);
      out.push((m === 'IN' ? 0xe4 : 0xe6) + w, portOp.immVal! & 0xff);
    } else {
      errors.push(`${m} port operand must be an 8-bit immediate or DX.`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'XCHG') {
    if (parsedOps.length !== 2) {
      errors.push('XCHG requires 2 operands.');
      return { bytes: out, errors, isDirective: false };
    }
    const [op1, op2] = parsedOps;
    if (op1.kind === 'reg16' && op2.kind === 'reg16') {
      if (op1.regCode === 0) out.push(0x90 + op2.regCode!);
      else if (op2.regCode === 0) out.push(0x90 + op1.regCode!);
      else {
        const rmBytes = emitModRMBytes(op2.regCode!, op1);
        out.push(0x87, ...rmBytes);
      }
    } else if (op1.kind === 'reg8' && op2.kind === 'reg8') {
      const rmBytes = emitModRMBytes(op2.regCode!, op1);
      out.push(0x86, ...rmBytes);
    } else if ((op1.kind === 'reg8' || op1.kind === 'reg16') && op2.kind === 'mem') {
      const w = op1.kind === 'reg16' ? 1 : 0;
      const rmBytes = emitModRMBytes(op1.regCode!, op2);
      out.push(0x86 + w, ...rmBytes);
    } else if (op1.kind === 'mem' && (op2.kind === 'reg8' || op2.kind === 'reg16')) {
      const w = op2.kind === 'reg16' ? 1 : 0;
      const rmBytes = emitModRMBytes(op2.regCode!, op1);
      out.push(0x86 + w, ...rmBytes);
    } else {
      errors.push(`Unsupported operands for XCHG: "${op1.raw}, ${op2.raw}".`);
    }
    return { bytes: out, errors, isDirective: false };
  }

  if (m === 'MOV') {
    if (parsedOps.length !== 2) {
      errors.push('MOV requires 2 operands: MOV dst, src.');
      return { bytes: out, errors, isDirective: false };
    }
    const [dst, src] = parsedOps;

    if (dst.kind === 'mem' && src.kind === 'mem') {
      errors.push('MOV cannot transfer directly from memory to memory.');
      return { bytes: out, errors, isDirective: false };
    }

    // MOV sreg, r/m16 or MOV r/m16, sreg
    if (dst.kind === 'sreg' && (src.kind === 'reg16' || src.kind === 'mem')) {
      if (dst.regCode === 1) errors.push('MOV CS, src is invalid on Intel 8086.');
      const rmBytes = emitModRMBytes(dst.regCode!, src);
      out.push(0x8e, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }
    if ((dst.kind === 'reg16' || dst.kind === 'mem') && src.kind === 'sreg') {
      const rmBytes = emitModRMBytes(src.regCode!, dst);
      out.push(0x8c, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV reg, reg
    if ((dst.kind === 'reg8' && src.kind === 'reg8') || (dst.kind === 'reg16' && src.kind === 'reg16')) {
      const w = dst.kind === 'reg16' ? 1 : 0;
      const rmBytes = emitModRMBytes(src.regCode!, dst);
      out.push(0x88 + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    if ((dst.kind === 'reg8' && src.kind === 'reg16') || (dst.kind === 'reg16' && src.kind === 'reg8')) {
      errors.push(`Operand size mismatch in MOV ${dst.raw}, ${src.raw}.`);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV AL/AX, [disp16] -> compact A0/A1 (when no segment override or only direct)
    if (
      (dst.kind === 'reg8' || dst.kind === 'reg16') &&
      dst.regCode === 0 &&
      src.kind === 'mem' &&
      src.mem!.isDirectOnly &&
      src.mem!.segOverride === undefined
    ) {
      const w = dst.kind === 'reg16' ? 1 : 0;
      const ev = src.mem!.hasDisp ? evalExpression(src.mem!.dispExpr!, symbols, ip) : 0;
      if (isFinalPass && ev === null) errors.push(`Unresolved direct address "${src.raw}".`);
      const addr = (ev ?? 0) & 0xffff;
      out.push(0xa0 + w, addr & 0xff, (addr >> 8) & 0xff);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV [disp16], AL/AX -> compact A2/A3
    if (
      dst.kind === 'mem' &&
      dst.mem!.isDirectOnly &&
      dst.mem!.segOverride === undefined &&
      (src.kind === 'reg8' || src.kind === 'reg16') &&
      src.regCode === 0
    ) {
      const w = src.kind === 'reg16' ? 1 : 0;
      const ev = dst.mem!.hasDisp ? evalExpression(dst.mem!.dispExpr!, symbols, ip) : 0;
      if (isFinalPass && ev === null) errors.push(`Unresolved direct address "${dst.raw}".`);
      const addr = (ev ?? 0) & 0xffff;
      out.push(0xa2 + w, addr & 0xff, (addr >> 8) & 0xff);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV reg, mem
    if ((dst.kind === 'reg8' || dst.kind === 'reg16') && src.kind === 'mem') {
      const w = dst.kind === 'reg16' ? 1 : 0;
      if (src.sizeHint && src.sizeHint !== (w ? 2 : 1)) {
        errors.push(`Size mismatch between ${dst.raw} and ${src.raw}.`);
      }
      const rmBytes = emitModRMBytes(dst.regCode!, src);
      out.push(0x8a + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV mem, reg
    if (dst.kind === 'mem' && (src.kind === 'reg8' || src.kind === 'reg16')) {
      const w = src.kind === 'reg16' ? 1 : 0;
      if (dst.sizeHint && dst.sizeHint !== (w ? 2 : 1)) {
        errors.push(`Size mismatch between ${dst.raw} and ${src.raw}.`);
      }
      const rmBytes = emitModRMBytes(src.regCode!, dst);
      out.push(0x88 + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // MOV reg, imm
    if ((dst.kind === 'reg8' || dst.kind === 'reg16') && src.kind === 'imm') {
      if (isFinalPass && !src.immResolved) {
        errors.push(`Unresolved immediate "${src.raw}".`);
      }
      const val = src.immVal ?? 0;
      if (dst.kind === 'reg8') {
        if (isFinalPass && (val < -128 || val > 255)) {
          errors.push(`Immediate ${src.raw} (${val}) out of 8-bit range.`);
        }
        out.push(0xb0 + dst.regCode!, val & 0xff);
      } else {
        out.push(0xb8 + dst.regCode!, val & 0xff, (val >> 8) & 0xff);
      }
      return { bytes: out, errors, isDirective: false };
    }

    // MOV mem, imm
    if (dst.kind === 'mem' && src.kind === 'imm') {
      if (isFinalPass && !src.immResolved) {
        errors.push(`Unresolved immediate "${src.raw}".`);
      }
      if (isFinalPass && !dst.sizeHint) {
        errors.push(`Ambiguous operand size for MOV ${dst.raw}, ${src.raw}. Specify BYTE PTR or WORD PTR.`);
      }
      const isWord = dst.sizeHint === 2;
      const val = src.immVal ?? 0;
      const rmBytes = emitModRMBytes(0, dst);
      if (isWord) {
        out.push(0xc7, ...rmBytes, val & 0xff, (val >> 8) & 0xff);
      } else {
        out.push(0xc6, ...rmBytes, val & 0xff);
      }
      return { bytes: out, errors, isDirective: false };
    }

    errors.push(`Unsupported MOV operand combination: "${dst.raw}, ${src.raw}".`);
    return { bytes: out, errors, isDirective: false };
  }

  // ALU instructions (ADD, OR, ADC, SBB, AND, SUB, XOR, CMP) & TEST
  if (m in ALU_OP_IDX || m === 'TEST') {
    if (parsedOps.length !== 2) {
      errors.push(`${m} requires 2 operands.`);
      return { bytes: out, errors, isDirective: false };
    }
    const [dst, src] = parsedOps;
    if (dst.kind === 'mem' && src.kind === 'mem') {
      errors.push(`${m} cannot use two memory operands.`);
      return { bytes: out, errors, isDirective: false };
    }
    if (dst.kind === 'sreg' || src.kind === 'sreg' || dst.kind === 'imm') {
      errors.push(`Invalid operand combination for ${m}: "${dst.raw}, ${src.raw}".`);
      return { bytes: out, errors, isDirective: false };
    }

    if (m === 'TEST') {
      if ((dst.kind === 'reg8' || dst.kind === 'reg16') && src.kind === 'imm') {
        if (isFinalPass && !src.immResolved) errors.push(`Unresolved immediate "${src.raw}".`);
        const w = dst.kind === 'reg16' ? 1 : 0;
        const v = src.immVal ?? 0;
        if (dst.regCode === 0) {
          out.push(0xa8 + w);
        } else {
          const rmBytes = emitModRMBytes(0, dst);
          out.push(0xf6 + w, ...rmBytes);
        }
        if (w) out.push(v & 0xff, (v >> 8) & 0xff);
        else out.push(v & 0xff);
        return { bytes: out, errors, isDirective: false };
      }
      if (dst.kind === 'mem' && src.kind === 'imm') {
        if (isFinalPass && !dst.sizeHint) {
          errors.push(`Specify BYTE PTR or WORD PTR for TEST ${dst.raw}, ${src.raw}.`);
        }
        const w = dst.sizeHint === 2 ? 1 : 0;
        const v = src.immVal ?? 0;
        const rmBytes = emitModRMBytes(0, dst);
        out.push(0xf6 + w, ...rmBytes);
        if (w) out.push(v & 0xff, (v >> 8) & 0xff);
        else out.push(v & 0xff);
        return { bytes: out, errors, isDirective: false };
      }
      if ((dst.kind === 'reg8' || dst.kind === 'reg16') && (src.kind === 'reg8' || src.kind === 'reg16')) {
        if (dst.kind !== src.kind) errors.push(`Size mismatch in TEST ${dst.raw}, ${src.raw}.`);
        const w = dst.kind === 'reg16' ? 1 : 0;
        const rmBytes = emitModRMBytes(src.regCode!, dst);
        out.push(0x84 + w, ...rmBytes);
        return { bytes: out, errors, isDirective: false };
      }
      if (dst.kind === 'mem' && (src.kind === 'reg8' || src.kind === 'reg16')) {
        const w = src.kind === 'reg16' ? 1 : 0;
        const rmBytes = emitModRMBytes(src.regCode!, dst);
        out.push(0x84 + w, ...rmBytes);
        return { bytes: out, errors, isDirective: false };
      }
      if ((dst.kind === 'reg8' || dst.kind === 'reg16') && src.kind === 'mem') {
        const w = dst.kind === 'reg16' ? 1 : 0;
        const rmBytes = emitModRMBytes(dst.regCode!, src);
        out.push(0x84 + w, ...rmBytes);
        return { bytes: out, errors, isDirective: false };
      }
    }

    const opIdx = ALU_OP_IDX[m];
    // reg, reg
    if ((dst.kind === 'reg8' || dst.kind === 'reg16') && (src.kind === 'reg8' || src.kind === 'reg16')) {
      if (dst.kind !== src.kind) {
        errors.push(`Operand size mismatch in ${m} ${dst.raw}, ${src.raw}.`);
        return { bytes: out, errors, isDirective: false };
      }
      const w = dst.kind === 'reg16' ? 1 : 0;
      const rmBytes = emitModRMBytes(src.regCode!, dst);
      out.push((opIdx << 3) + 0x00 + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // mem, reg
    if (dst.kind === 'mem' && (src.kind === 'reg8' || src.kind === 'reg16')) {
      const w = src.kind === 'reg16' ? 1 : 0;
      if (dst.sizeHint && dst.sizeHint !== (w ? 2 : 1)) {
        errors.push(`Operand size mismatch in ${m} ${dst.raw}, ${src.raw}.`);
      }
      const rmBytes = emitModRMBytes(src.regCode!, dst);
      out.push((opIdx << 3) + 0x00 + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // reg, mem
    if ((dst.kind === 'reg8' || dst.kind === 'reg16') && src.kind === 'mem') {
      const w = dst.kind === 'reg16' ? 1 : 0;
      if (src.sizeHint && src.sizeHint !== (w ? 2 : 1)) {
        errors.push(`Operand size mismatch in ${m} ${dst.raw}, ${src.raw}.`);
      }
      const rmBytes = emitModRMBytes(dst.regCode!, src);
      out.push((opIdx << 3) + 0x02 + w, ...rmBytes);
      return { bytes: out, errors, isDirective: false };
    }

    // r/m, imm
    if (src.kind === 'imm') {
      if (isFinalPass && !src.immResolved) {
        errors.push(`Unresolved immediate "${src.raw}".`);
      }
      const val = src.immVal ?? 0;
      if (dst.kind === 'mem' && !dst.sizeHint && isFinalPass) {
        errors.push(`Ambiguous operand size for ${m} ${dst.raw}, ${src.raw}. Specify BYTE PTR or WORD PTR.`);
      }
      const isWord = dst.kind === 'reg16' || dst.sizeHint === 2;

      // Short accumulator encoding for AL/AX, imm
      if ((dst.kind === 'reg8' || dst.kind === 'reg16') && dst.regCode === 0) {
        if (!isWord) {
          out.push((opIdx << 3) + 0x04, val & 0xff);
        } else {
          out.push((opIdx << 3) + 0x05, val & 0xff, (val >> 8) & 0xff);
        }
        return { bytes: out, errors, isDirective: false };
      }

      const rmBytes = emitModRMBytes(opIdx, dst);
      if (!isWord) {
        out.push(0x80, ...rmBytes, val & 0xff);
      } else {
        // Intel 8086 supports sign-extended imm8 (0x83) for ADD(0), ADC(2), SBB(3), SUB(5), CMP(7)
        const canSignExt =
          src.immResolved &&
          [0, 2, 3, 5, 7].includes(opIdx) &&
          val >= -128 &&
          val <= 127;
        if (canSignExt) {
          out.push(0x83, ...rmBytes, val & 0xff);
        } else {
          out.push(0x81, ...rmBytes, val & 0xff, (val >> 8) & 0xff);
        }
      }
      return { bytes: out, errors, isDirective: false };
    }
  }

  errors.push(`Unknown or unsupported 8086 instruction "${m}".`);
  return { bytes: out, errors, isDirective: false };
}

export function assemble8086(
  source: string,
  defaultOrigin = 0x0100,
  codeSegment = 0x0700
): AssemblyResult {
  const lines = source.split(/\r?\n/);
  const parsedLines = lines.map((line, i) => parseLine8086(line, i + 1));

  const symbols = new Map<string, number>();
  const varSizes = new Map<string, 1 | 2>();
  const symbolEntries: SymbolEntry[] = [];
  const diagnostics: AssemblyDiagnostic[] = [];

  // Pre-scan EQU directives & variable sizes
  for (const pl of parsedLines) {
    if (pl.mnemonic === 'EQU' && pl.label) {
      const val = evalExpression(pl.operands.join(' '), symbols);
      if (val !== null) {
        symbols.set(pl.label, val & 0xffff);
      }
    }
    if (pl.label && pl.mnemonic === 'DB') varSizes.set(pl.label, 1);
    if (pl.label && pl.mnemonic === 'DW') varSizes.set(pl.label, 2);
  }

  // Iterative multi-pass relaxation so variable-length jumps (EB vs E9) and ModR/M displacements converge cleanly
  let converged = false;
  for (let pass = 0; pass < 10 && !converged; pass++) {
    let ip = defaultOrigin & 0xffff;
    const nextSymbols = new Map<string, number>();

    // Preserve EQU constants
    for (const pl of parsedLines) {
      if (pl.mnemonic === 'EQU' && pl.label) {
        const val = evalExpression(pl.operands.join(' '), symbols, ip);
        if (val !== null) nextSymbols.set(pl.label, val & 0xffff);
      }
    }

    let ended = false;
    for (const pl of parsedLines) {
      if (ended) break;

      if (pl.mnemonic === 'ORG') {
        const orgVal = evalExpression(pl.operands[0] ?? '', nextSymbols.size ? nextSymbols : symbols, ip);
        if (orgVal !== null && orgVal >= 0 && orgVal <= 0xffff) {
          ip = orgVal & 0xffff;
        }
        continue;
      }

      if (pl.mnemonic === 'END') {
        ended = true;
        continue;
      }

      if (pl.label && pl.mnemonic !== 'EQU') {
        nextSymbols.set(pl.label, ip & 0xffff);
      }

      if (!pl.mnemonic || pl.mnemonic === 'EQU') continue;

      const res = encodeInstruction8086(pl, ip, symbols, varSizes, false);
      ip = (ip + res.bytes.length) & 0xffff;
    }

    converged = nextSymbols.size === symbols.size;
    if (converged) {
      for (const [k, v] of nextSymbols.entries()) {
        if (symbols.get(k) !== v) {
          converged = false;
          break;
        }
      }
    }
    symbols.clear();
    for (const [k, v] of nextSymbols.entries()) symbols.set(k, v);
  }

  // Build symbol table entries
  let ip = defaultOrigin & 0xffff;
  let startOffset: number | null = null;
  let endEntryExpr: string | null = null;
  let ended = false;
  const seenLabels = new Set<string>();

  for (const pl of parsedLines) {
    if (ended) break;
    if (pl.mnemonic === 'ORG') {
      const orgVal = evalExpression(pl.operands[0] ?? '', symbols, ip);
      if (orgVal !== null && orgVal >= 0 && orgVal <= 0xffff) {
        ip = orgVal & 0xffff;
      } else {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: `Invalid ORG address "${pl.operands[0] ?? ''}".`,
        });
      }
      continue;
    }
    if (pl.mnemonic === 'EQU') {
      if (!pl.label) {
        diagnostics.push({ line: pl.lineNumber, severity: 'error', message: 'EQU requires a symbol name.' });
      } else {
        const v = evalExpression(pl.operands.join(' '), symbols, ip);
        if (v === null) {
          diagnostics.push({ line: pl.lineNumber, severity: 'error', message: `Cannot evaluate EQU "${pl.operands.join(' ')}".` });
        } else {
          symbolEntries.push({
            name: pl.label,
            address: v & 0xffff,
            segment: codeSegment,
            offset: v & 0xffff,
            kind: 'equ',
            line: pl.lineNumber,
          });
        }
      }
      continue;
    }
    if (pl.mnemonic === 'END') {
      if (pl.operands.length === 1) {
        endEntryExpr = pl.operands[0];
      }
      ended = true;
      continue;
    }
    if (pl.label) {
      if (seenLabels.has(pl.label)) {
        diagnostics.push({ line: pl.lineNumber, severity: 'error', message: `Duplicate label "${pl.label}".` });
      } else {
        seenLabels.add(pl.label);
        const offsetVal = symbols.get(pl.label) ?? ip;
        symbolEntries.push({
          name: pl.label,
          address: physical8086Address(codeSegment, offsetVal),
          segment: codeSegment,
          offset: offsetVal,
          kind: pl.mnemonic === 'DB' || pl.mnemonic === 'DW' || pl.mnemonic === 'DS' ? 'var' : 'label',
          line: pl.lineNumber,
        });
      }
    }
  }

  // Final emission pass
  ip = defaultOrigin & 0xffff;
  ended = false;
  const entries: MachineCodeEntry[] = [];
  const lineToAddress: Record<number, number> = {};
  const addressToLine: Record<number, number> = {};
  let totalBytes = 0;

  for (const pl of parsedLines) {
    if (ended) break;
    if (!pl.mnemonic) continue;
    if (pl.mnemonic === 'EQU') continue;
    if (pl.mnemonic === 'ORG') {
      const orgVal = evalExpression(pl.operands[0] ?? '', symbols, ip);
      if (orgVal !== null && orgVal >= 0 && orgVal <= 0xffff) {
        ip = orgVal & 0xffff;
      }
      continue;
    }
    if (pl.mnemonic === 'END') {
      ended = true;
      continue;
    }

    const res = encodeInstruction8086(pl, ip, symbols, varSizes, true);
    for (const msg of res.errors) {
      diagnostics.push({ line: pl.lineNumber, severity: 'error', message: msg });
    }

    if (res.bytes.length > 0) {
      const physAddr = physical8086Address(codeSegment, ip);
      if (!res.isDirective && startOffset === null) {
        startOffset = ip;
      }
      const hex = res.bytes.map((b) => formatHex(b, 2)).join(' ');
      const instrText =
        (pl.prefix ? `${pl.prefix} ` : '') +
        pl.mnemonic +
        (pl.operands.length > 0 ? ` ${pl.operands.join(', ')}` : '');

      entries.push({
        address: physAddr,
        segment: codeSegment,
        offset: ip,
        bytes: res.bytes,
        hex,
        sourceLine: pl.lineNumber,
        instruction: instrText,
        length: res.bytes.length,
        isDirective: res.isDirective,
      });

      if (!res.isDirective) {
        lineToAddress[pl.lineNumber] = physAddr;
        addressToLine[physAddr] = pl.lineNumber;
      }

      totalBytes += res.bytes.length;
      ip = (ip + res.bytes.length) & 0xffff;
    }
  }

  let resolvedEndStart: number | null = null;
  if (endEntryExpr) {
    const val = evalExpression(endEntryExpr, symbols, ip);
    if (val === null) {
      diagnostics.push({
        line: lines.length,
        severity: 'error',
        message: `Unresolved END entry symbol "${endEntryExpr}".`,
      });
    } else {
      resolvedEndStart = val & 0xffff;
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (entries.length === 0 && !hasErrors) {
    diagnostics.push({
      line: 1,
      severity: 'warning',
      message: 'No 8086 instructions or data bytes were assembled.',
    });
  }

  return {
    processor: '8086',
    success: !hasErrors,
    entries,
    symbols: symbolEntries,
    diagnostics,
    startAddress: resolvedEndStart ?? startOffset ?? defaultOrigin,
    codeSegment,
    dataSegment: codeSegment,
    totalBytes,
    lineToAddress,
    addressToLine,
  };
}
