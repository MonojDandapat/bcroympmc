import type {
  AssemblyDiagnostic,
  AssemblyResult,
  MachineCodeEntry,
  SymbolEntry,
} from '../../types/cpu';
import { splitOperands, stripComment } from '../lexer';
import { formatHex } from '../memory';
import { evalExpression } from '../parser';
import {
  LDAX_STAX_PAIR_MAP_8085,
  PUSH_POP_PAIR_MAP_8085,
  REG8_MAP_8085,
  REG_PAIR_MAP_8085,
} from './instructions8085';

interface ParsedLine8085 {
  lineNumber: number;
  raw: string;
  label?: string;
  mnemonic?: string;
  operands: string[];
}

const SINGLE_BYTE_OPCODES: Record<string, number> = {
  NOP: 0x00,
  RLC: 0x07,
  RRC: 0x0f,
  RAL: 0x17,
  RIM: 0x20,
  DAA: 0x27,
  CMA: 0x2f,
  SIM: 0x30,
  STC: 0x37,
  CMC: 0x3f,
  RAR: 0x1f,
  HLT: 0x76,
  RET: 0xc9,
  RNZ: 0xc0,
  RZ: 0xc8,
  RNC: 0xd0,
  RC: 0xd8,
  RPO: 0xe0,
  RPE: 0xe8,
  RP: 0xf0,
  RM: 0xf8,
  XTHL: 0xe3,
  PCHL: 0xe9,
  XCHG: 0xeb,
  DI: 0xf3,
  SPHL: 0xf9,
  EI: 0xfb,
};

const IMM8_ACC_OPCODES: Record<string, number> = {
  ADI: 0xc6,
  ACI: 0xce,
  SUI: 0xd6,
  SBI: 0xde,
  ANI: 0xe6,
  XRI: 0xee,
  ORI: 0xf6,
  CPI: 0xfe,
  OUT: 0xd3,
  IN: 0xdb,
};

const ALU_REG_BASE: Record<string, number> = {
  ADD: 0x80,
  ADC: 0x88,
  SUB: 0x90,
  SBB: 0x98,
  ANA: 0xa0,
  XRA: 0xa8,
  ORA: 0xb0,
  CMP: 0xb8,
};

const ADDR16_OPCODES: Record<string, number> = {
  SHLD: 0x22,
  LHLD: 0x2a,
  STA: 0x32,
  LDA: 0x3a,
  JMP: 0xc3,
  JNZ: 0xc2,
  JZ: 0xca,
  JNC: 0xd2,
  JC: 0xda,
  JPO: 0xe2,
  JPE: 0xea,
  JP: 0xf2,
  JM: 0xfa,
  CALL: 0xcd,
  CNZ: 0xc4,
  CZ: 0xcc,
  CNC: 0xd4,
  CC: 0xdc,
  CPO: 0xe4,
  CPE: 0xec,
  CP: 0xf4,
  CM: 0xfc,
};

function isDbStringLiteral(op: string): string | null {
  if (op.length >= 2 && op.startsWith('"') && op.endsWith('"') && !op.slice(1, -1).includes('"')) {
    return op.slice(1, -1);
  }
  if (op.length >= 2 && op.startsWith("'") && op.endsWith("'") && !op.slice(1, -1).includes("'")) {
    return op.slice(1, -1);
  }
  return null;
}

function parseLine(raw: string, lineNumber: number): ParsedLine8085 {
  const clean = stripComment(raw).trim();
  if (!clean) {
    return { lineNumber, raw, operands: [] };
  }

  let remainder = clean;
  let label: string | undefined;

  // Check for colon label e.g. START: MVI A, 05H
  const colonIdx = remainder.indexOf(':');
  if (colonIdx !== -1) {
    const beforeColon = remainder.slice(0, colonIdx).trim();
    if (/^[A-Za-z_.?][A-Za-z0-9_.?$]*$/.test(beforeColon)) {
      label = beforeColon.toUpperCase();
      remainder = remainder.slice(colonIdx + 1).trim();
    }
  }

  if (!remainder) {
    return { lineNumber, raw, label, operands: [] };
  }

  // Handle "NAME EQU expr" or "NAME DB/DW/DS ..." without colon
  const parts = remainder.split(/\s+/);
  const firstUpper = parts[0].toUpperCase();
  if (!label && parts.length >= 2) {
    const secondUpper = parts[1].toUpperCase();
    if (secondUpper === 'EQU' || secondUpper === 'DB' || secondUpper === 'DW' || secondUpper === 'DS') {
      label = firstUpper;
      remainder = remainder.slice(parts[0].length).trim();
    }
  }

  const firstSpace = remainder.search(/\s/);
  if (firstSpace === -1) {
    return { lineNumber, raw, label, mnemonic: remainder.toUpperCase(), operands: [] };
  }

  const mnemonic = remainder.slice(0, firstSpace).toUpperCase();
  const operandStr = remainder.slice(firstSpace + 1).trim();
  const operands = operandStr ? splitOperands(operandStr) : [];

  return { lineNumber, raw, label, mnemonic, operands };
}

function instructionByteLength(
  mnemonic: string,
  operands: string[],
  symbols: Map<string, number>,
  pc: number
): number {
  if (mnemonic === 'ORG' || mnemonic === 'EQU' || mnemonic === 'END') return 0;
  if (mnemonic === 'DB') {
    let total = 0;
    for (const op of operands) {
      const str = isDbStringLiteral(op);
      if (str !== null) {
        total += str.length;
      } else {
        total += 1;
      }
    }
    return total;
  }
  if (mnemonic === 'DW') {
    return operands.length * 2;
  }
  if (mnemonic === 'DS') {
    const count = evalExpression(operands[0] ?? '0', symbols, pc);
    return count !== null && count >= 0 ? count : 0;
  }

  if (mnemonic in SINGLE_BYTE_OPCODES) return 1;
  if (mnemonic in IMM8_ACC_OPCODES) return 2;
  if (mnemonic in ALU_REG_BASE) return 1;
  if (mnemonic in ADDR16_OPCODES) return 3;

  switch (mnemonic) {
    case 'MOV':
    case 'INR':
    case 'DCR':
    case 'INX':
    case 'DCX':
    case 'DAD':
    case 'LDAX':
    case 'STAX':
    case 'PUSH':
    case 'POP':
    case 'RST':
      return 1;
    case 'MVI':
      return 2;
    case 'LXI':
      return 3;
    default:
      return 0;
  }
}

export function assemble8085(source: string, defaultOrigin = 0x0000): AssemblyResult {
  const lines = source.split(/\r?\n/);
  const parsedLines = lines.map((line, i) => parseLine(line, i + 1));

  const diagnostics: AssemblyDiagnostic[] = [];
  const symbols = new Map<string, number>();
  const symbolEntries: SymbolEntry[] = [];

  // Pass 1: Collect symbols and calculate addresses
  let pc = defaultOrigin & 0xffff;
  let startAddress: number | null = null;
  let endEntryExpr: string | null = null;
  let ended = false;

  for (const pl of parsedLines) {
    if (ended) break;

    if (pl.mnemonic === 'EQU') {
      if (!pl.label) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: 'EQU directive requires a label name.',
        });
        continue;
      }
      if (pl.operands.length !== 1) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: 'EQU directive requires exactly one numeric expression.',
        });
        continue;
      }
      const val = evalExpression(pl.operands[0], symbols, pc);
      if (val === null) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: `Cannot evaluate EQU value "${pl.operands[0]}".`,
        });
        continue;
      }
      if (symbols.has(pl.label)) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: `Duplicate symbol "${pl.label}".`,
        });
        continue;
      }
      symbols.set(pl.label, val & 0xffff);
      symbolEntries.push({
        name: pl.label,
        address: val & 0xffff,
        kind: 'equ',
        line: pl.lineNumber,
      });
      continue;
    }

    if (pl.label) {
      if (symbols.has(pl.label)) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: `Duplicate label "${pl.label}".`,
        });
      } else {
        symbols.set(pl.label, pc & 0xffff);
        symbolEntries.push({
          name: pl.label,
          address: pc & 0xffff,
          kind: pl.mnemonic === 'DB' || pl.mnemonic === 'DW' || pl.mnemonic === 'DS' ? 'var' : 'label',
          line: pl.lineNumber,
        });
      }
    }

    if (!pl.mnemonic) continue;

    if (pl.mnemonic === 'ORG') {
      if (pl.operands.length !== 1) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: 'ORG directive requires a 16-bit origin address.',
        });
        continue;
      }
      const orgVal = evalExpression(pl.operands[0], symbols, pc);
      if (orgVal === null || orgVal < 0 || orgVal > 0xffff) {
        diagnostics.push({
          line: pl.lineNumber,
          severity: 'error',
          message: `Invalid ORG address "${pl.operands[0]}". Expected 0000H..FFFFH.`,
        });
        continue;
      }
      pc = orgVal & 0xffff;
      if (startAddress === null) startAddress = pc;
      continue;
    }

    if (pl.mnemonic === 'END') {
      if (pl.operands.length === 1) {
        endEntryExpr = pl.operands[0];
      }
      ended = true;
      continue;
    }

    const len = instructionByteLength(pl.mnemonic, pl.operands, symbols, pc);
    if (len === 0 && pl.mnemonic !== 'DS') {
      diagnostics.push({
        line: pl.lineNumber,
        severity: 'error',
        message: `Unknown 8085 instruction or directive "${pl.mnemonic}".`,
      });
      continue;
    }

    if (startAddress === null && pl.mnemonic !== 'DB' && pl.mnemonic !== 'DW' && pl.mnemonic !== 'DS') {
      startAddress = pc;
    }

    pc = (pc + len) & 0xffff;
  }

  // Pass 2: Encode instructions and emit machine code
  pc = defaultOrigin & 0xffff;
  const entries: MachineCodeEntry[] = [];
  const lineToAddress: Record<number, number> = {};
  const addressToLine: Record<number, number> = {};
  let totalBytes = 0;
  ended = false;
  let firstCodeAddress: number | null = null;

  for (const pl of parsedLines) {
    if (ended) break;
    if (!pl.mnemonic) continue;
    if (pl.mnemonic === 'EQU') continue;

    if (pl.mnemonic === 'ORG') {
      const orgVal = evalExpression(pl.operands[0] ?? '', symbols, pc);
      if (orgVal !== null && orgVal >= 0 && orgVal <= 0xffff) {
        pc = orgVal & 0xffff;
      }
      continue;
    }

    if (pl.mnemonic === 'END') {
      ended = true;
      continue;
    }

    const m = pl.mnemonic;
    const ops = pl.operands;
    const bytes: number[] = [];
    let isDirective = false;

    const addErr = (message: string) => {
      diagnostics.push({ line: pl.lineNumber, severity: 'error', message });
    };

    const parseByte = (tok: string): number | null => {
      const v = evalExpression(tok, symbols, pc);
      if (v === null) {
        addErr(`Unresolved 8-bit value "${tok}".`);
        return null;
      }
      if (v < -128 || v > 255) {
        addErr(`Value "${tok}" (${v}) exceeds 8-bit range (00H..FFH).`);
        return null;
      }
      return v & 0xff;
    };

    const parseWord = (tok: string): number | null => {
      const v = evalExpression(tok, symbols, pc);
      if (v === null) {
        addErr(`Unresolved 16-bit address/value "${tok}".`);
        return null;
      }
      if (v < -32768 || v > 65535) {
        addErr(`Value "${tok}" (${v}) exceeds 16-bit range (0000H..FFFFH).`);
        return null;
      }
      return v & 0xffff;
    };

    if (m === 'DB') {
      isDirective = true;
      if (ops.length === 0) addErr('DB directive requires at least one byte or string.');
      for (const op of ops) {
        const str = isDbStringLiteral(op);
        if (str !== null) {
          for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 0xff);
        } else {
          const b = parseByte(op);
          if (b !== null) bytes.push(b);
        }
      }
    } else if (m === 'DW') {
      isDirective = true;
      if (ops.length === 0) addErr('DW directive requires at least one 16-bit word.');
      for (const op of ops) {
        const w = parseWord(op);
        if (w !== null) bytes.push(w & 0xff, (w >> 8) & 0xff);
      }
    } else if (m === 'DS') {
      isDirective = true;
      const count = parseWord(ops[0] ?? '');
      if (count !== null) {
        for (let i = 0; i < count; i++) bytes.push(0x00);
      }
    } else if (m in SINGLE_BYTE_OPCODES) {
      if (ops.length !== 0) {
        addErr(`${m} does not take any operands.`);
      } else {
        bytes.push(SINGLE_BYTE_OPCODES[m]);
      }
    } else if (m in IMM8_ACC_OPCODES) {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 immediate 8-bit operand.`);
      } else {
        const b = parseByte(ops[0]);
        if (b !== null) bytes.push(IMM8_ACC_OPCODES[m], b);
      }
    } else if (m in ALU_REG_BASE) {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 register or M operand.`);
      } else {
        const r = REG8_MAP_8085[ops[0].toUpperCase()];
        if (r === undefined) {
          addErr(`Invalid register "${ops[0]}" for ${m}. Expected A, B, C, D, E, H, L, or M.`);
        } else {
          bytes.push(ALU_REG_BASE[m] + r);
        }
      }
    } else if (m in ADDR16_OPCODES) {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 16-bit address or label operand.`);
      } else {
        const w = parseWord(ops[0]);
        if (w !== null) {
          bytes.push(ADDR16_OPCODES[m], w & 0xff, (w >> 8) & 0xff);
        }
      }
    } else if (m === 'MOV') {
      if (ops.length !== 2) {
        addErr('MOV requires 2 operands: MOV dst, src.');
      } else {
        const dst = REG8_MAP_8085[ops[0].toUpperCase()];
        const src = REG8_MAP_8085[ops[1].toUpperCase()];
        if (dst === undefined || src === undefined) {
          addErr(`Invalid register in MOV ${ops[0]}, ${ops[1]}.`);
        } else if (dst === 6 && src === 6) {
          addErr('MOV M, M is invalid (opcode 76H is HLT).');
        } else {
          bytes.push(0x40 + (dst << 3) + src);
        }
      }
    } else if (m === 'MVI') {
      if (ops.length !== 2) {
        addErr('MVI requires 2 operands: MVI reg, d8.');
      } else {
        const dst = REG8_MAP_8085[ops[0].toUpperCase()];
        if (dst === undefined) {
          addErr(`Invalid register "${ops[0]}" for MVI.`);
        } else {
          const b = parseByte(ops[1]);
          if (b !== null) bytes.push(0x06 + (dst << 3), b);
        }
      }
    } else if (m === 'LXI') {
      if (ops.length !== 2) {
        addErr('LXI requires 2 operands: LXI rp, d16.');
      } else {
        const rp = REG_PAIR_MAP_8085[ops[0].toUpperCase()];
        if (rp === undefined) {
          addErr(`Invalid register pair "${ops[0]}" for LXI. Expected B, D, H, or SP.`);
        } else {
          const w = parseWord(ops[1]);
          if (w !== null) bytes.push(0x01 + (rp << 4), w & 0xff, (w >> 8) & 0xff);
        }
      }
    } else if (m === 'INR' || m === 'DCR') {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 register or M operand.`);
      } else {
        const r = REG8_MAP_8085[ops[0].toUpperCase()];
        if (r === undefined) {
          addErr(`Invalid register "${ops[0]}" for ${m}.`);
        } else {
          bytes.push((m === 'INR' ? 0x04 : 0x05) + (r << 3));
        }
      }
    } else if (m === 'INX' || m === 'DCX' || m === 'DAD') {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 register pair (B, D, H, SP).`);
      } else {
        const rp = REG_PAIR_MAP_8085[ops[0].toUpperCase()];
        if (rp === undefined) {
          addErr(`Invalid register pair "${ops[0]}" for ${m}. Expected B, D, H, or SP.`);
        } else {
          const base = m === 'INX' ? 0x03 : m === 'DCX' ? 0x0b : 0x09;
          bytes.push(base + (rp << 4));
        }
      }
    } else if (m === 'LDAX' || m === 'STAX') {
      if (ops.length !== 1) {
        addErr(`${m} requires register pair B or D.`);
      } else {
        const rp = LDAX_STAX_PAIR_MAP_8085[ops[0].toUpperCase()];
        if (rp === undefined) {
          addErr(`Invalid register pair "${ops[0]}" for ${m}. Only B or D allowed.`);
        } else {
          bytes.push((m === 'LDAX' ? 0x0a : 0x02) + (rp << 4));
        }
      }
    } else if (m === 'PUSH' || m === 'POP') {
      if (ops.length !== 1) {
        addErr(`${m} requires 1 register pair (B, D, H, PSW).`);
      } else {
        const rp = PUSH_POP_PAIR_MAP_8085[ops[0].toUpperCase()];
        if (rp === undefined) {
          addErr(`Invalid register pair "${ops[0]}" for ${m}. Expected B, D, H, or PSW.`);
        } else {
          bytes.push((m === 'PUSH' ? 0xc5 : 0xc1) + (rp << 4));
        }
      }
    } else if (m === 'RST') {
      if (ops.length !== 1) {
        addErr('RST requires an interrupt vector 0..7.');
      } else {
        const n = evalExpression(ops[0], symbols, pc);
        if (n === null || n < 0 || n > 7) {
          addErr(`Invalid RST vector "${ops[0]}". Expected 0..7.`);
        } else {
          bytes.push(0xc7 + (n << 3));
        }
      }
    }

    if (bytes.length > 0) {
      if (!isDirective && firstCodeAddress === null) {
        firstCodeAddress = pc;
      }
      const hex = bytes.map((b) => formatHex(b, 2)).join(' ');
      entries.push({
        address: pc,
        bytes,
        hex,
        sourceLine: pl.lineNumber,
        instruction: ops.length > 0 ? `${m} ${ops.join(', ')}` : m,
        length: bytes.length,
        isDirective,
      });
      if (!isDirective) {
        lineToAddress[pl.lineNumber] = pc;
        addressToLine[pc] = pl.lineNumber;
      }
      totalBytes += bytes.length;
      pc = (pc + bytes.length) & 0xffff;
    }
  }

  let resolvedEndStart: number | null = null;
  if (endEntryExpr) {
    const val = evalExpression(endEntryExpr, symbols, pc);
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
      message: 'No instructions or data bytes were assembled.',
    });
  }

  return {
    processor: '8085',
    success: !hasErrors,
    entries,
    symbols: symbolEntries,
    diagnostics,
    startAddress: resolvedEndStart ?? firstCodeAddress ?? startAddress ?? defaultOrigin,
    totalBytes,
    lineToAddress,
    addressToLine,
  };
}
