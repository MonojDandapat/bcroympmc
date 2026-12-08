import type { InstructionDoc } from '../../types/cpu';

export const REG8_MAP_8085: Record<string, number> = {
  B: 0,
  C: 1,
  D: 2,
  E: 3,
  H: 4,
  L: 5,
  M: 6,
  A: 7,
};

export const REG_PAIR_MAP_8085: Record<string, number> = {
  B: 0,
  BC: 0,
  D: 1,
  DE: 1,
  H: 2,
  HL: 2,
  SP: 3,
};

export const PUSH_POP_PAIR_MAP_8085: Record<string, number> = {
  B: 0,
  BC: 0,
  D: 1,
  DE: 1,
  H: 2,
  HL: 2,
  PSW: 3,
};

export const LDAX_STAX_PAIR_MAP_8085: Record<string, number> = {
  B: 0,
  BC: 0,
  D: 1,
  DE: 1,
};

export interface OpcodeMeta8085 {
  mnemonic: string;
  bytes: number;
  cycles: string;
}

/**
 * Lookup table for all 246 documented Intel 8085 opcodes (for disassembly & cycle metadata).
 */
export const OPCODE_TABLE_8085: Record<number, OpcodeMeta8085> = (() => {
  const table: Record<number, OpcodeMeta8085> = {};
  const regs = ['B', 'C', 'D', 'E', 'H', 'L', 'M', 'A'];
  const rps = ['B', 'D', 'H', 'SP'];
  const pps = ['B', 'D', 'H', 'PSW'];
  const conds = ['NZ', 'Z', 'NC', 'C', 'PO', 'PE', 'P', 'M'];

  table[0x00] = { mnemonic: 'NOP', bytes: 1, cycles: '4T' };
  table[0x20] = { mnemonic: 'RIM', bytes: 1, cycles: '4T' };
  table[0x30] = { mnemonic: 'SIM', bytes: 1, cycles: '4T' };
  table[0x27] = { mnemonic: 'DAA', bytes: 1, cycles: '4T' };
  table[0x2f] = { mnemonic: 'CMA', bytes: 1, cycles: '4T' };
  table[0x37] = { mnemonic: 'STC', bytes: 1, cycles: '4T' };
  table[0x3f] = { mnemonic: 'CMC', bytes: 1, cycles: '4T' };
  table[0x07] = { mnemonic: 'RLC', bytes: 1, cycles: '4T' };
  table[0x0f] = { mnemonic: 'RRC', bytes: 1, cycles: '4T' };
  table[0x17] = { mnemonic: 'RAL', bytes: 1, cycles: '4T' };
  table[0x1f] = { mnemonic: 'RAR', bytes: 1, cycles: '4T' };

  table[0x02] = { mnemonic: 'STAX B', bytes: 1, cycles: '7T' };
  table[0x12] = { mnemonic: 'STAX D', bytes: 1, cycles: '7T' };
  table[0x0a] = { mnemonic: 'LDAX B', bytes: 1, cycles: '7T' };
  table[0x1a] = { mnemonic: 'LDAX D', bytes: 1, cycles: '7T' };

  table[0x22] = { mnemonic: 'SHLD addr', bytes: 3, cycles: '16T' };
  table[0x2a] = { mnemonic: 'LHLD addr', bytes: 3, cycles: '16T' };
  table[0x32] = { mnemonic: 'STA addr', bytes: 3, cycles: '13T' };
  table[0x3a] = { mnemonic: 'LDA addr', bytes: 3, cycles: '13T' };

  for (let i = 0; i < 4; i++) {
    table[0x01 + (i << 4)] = { mnemonic: `LXI ${rps[i]}, d16`, bytes: 3, cycles: '10T' };
    table[0x03 + (i << 4)] = { mnemonic: `INX ${rps[i]}`, bytes: 1, cycles: '6T' };
    table[0x09 + (i << 4)] = { mnemonic: `DAD ${rps[i]}`, bytes: 1, cycles: '10T' };
    table[0x0b + (i << 4)] = { mnemonic: `DCX ${rps[i]}`, bytes: 1, cycles: '6T' };
    table[0xc1 + (i << 4)] = { mnemonic: `POP ${pps[i]}`, bytes: 1, cycles: '10T' };
    table[0xc5 + (i << 4)] = { mnemonic: `PUSH ${pps[i]}`, bytes: 1, cycles: '12T' };
  }

  for (let r = 0; r < 8; r++) {
    const isM = r === 6;
    table[0x04 + (r << 3)] = { mnemonic: `INR ${regs[r]}`, bytes: 1, cycles: isM ? '10T' : '4T' };
    table[0x05 + (r << 3)] = { mnemonic: `DCR ${regs[r]}`, bytes: 1, cycles: isM ? '10T' : '4T' };
    table[0x06 + (r << 3)] = { mnemonic: `MVI ${regs[r]}, d8`, bytes: 2, cycles: isM ? '10T' : '7T' };

    for (let s = 0; s < 8; s++) {
      if (r === 6 && s === 6) {
        table[0x76] = { mnemonic: 'HLT', bytes: 1, cycles: '5T' };
      } else {
        const mem = r === 6 || s === 6;
        table[0x40 + (r << 3) + s] = {
          mnemonic: `MOV ${regs[r]}, ${regs[s]}`,
          bytes: 1,
          cycles: mem ? '7T' : '4T',
        };
      }
    }

    const aluCycles = isM ? '7T' : '4T';
    table[0x80 + r] = { mnemonic: `ADD ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0x88 + r] = { mnemonic: `ADC ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0x90 + r] = { mnemonic: `SUB ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0x98 + r] = { mnemonic: `SBB ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0xa0 + r] = { mnemonic: `ANA ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0xa8 + r] = { mnemonic: `XRA ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0xb0 + r] = { mnemonic: `ORA ${regs[r]}`, bytes: 1, cycles: aluCycles };
    table[0xb8 + r] = { mnemonic: `CMP ${regs[r]}`, bytes: 1, cycles: aluCycles };
  }

  for (let c = 0; c < 8; c++) {
    table[0xc0 + (c << 3)] = { mnemonic: `R${conds[c]}`, bytes: 1, cycles: '6T/12T' };
    table[0xc2 + (c << 3)] = { mnemonic: `J${conds[c]} addr`, bytes: 3, cycles: '7T/10T' };
    table[0xc4 + (c << 3)] = { mnemonic: `C${conds[c]} addr`, bytes: 3, cycles: '9T/18T' };
    table[0xc7 + (c << 3)] = { mnemonic: `RST ${c}`, bytes: 1, cycles: '12T' };
  }

  table[0xc3] = { mnemonic: 'JMP addr', bytes: 3, cycles: '10T' };
  table[0xc9] = { mnemonic: 'RET', bytes: 1, cycles: '10T' };
  table[0xcd] = { mnemonic: 'CALL addr', bytes: 3, cycles: '18T' };

  table[0xc6] = { mnemonic: 'ADI d8', bytes: 2, cycles: '7T' };
  table[0xce] = { mnemonic: 'ACI d8', bytes: 2, cycles: '7T' };
  table[0xd6] = { mnemonic: 'SUI d8', bytes: 2, cycles: '7T' };
  table[0xde] = { mnemonic: 'SBI d8', bytes: 2, cycles: '7T' };
  table[0xe6] = { mnemonic: 'ANI d8', bytes: 2, cycles: '7T' };
  table[0xee] = { mnemonic: 'XRI d8', bytes: 2, cycles: '7T' };
  table[0xf6] = { mnemonic: 'ORI d8', bytes: 2, cycles: '7T' };
  table[0xfe] = { mnemonic: 'CPI d8', bytes: 2, cycles: '7T' };

  table[0xd3] = { mnemonic: 'OUT port', bytes: 2, cycles: '10T' };
  table[0xdb] = { mnemonic: 'IN port', bytes: 2, cycles: '10T' };

  table[0xe3] = { mnemonic: 'XTHL', bytes: 1, cycles: '16T' };
  table[0xe9] = { mnemonic: 'PCHL', bytes: 1, cycles: '6T' };
  table[0xeb] = { mnemonic: 'XCHG', bytes: 1, cycles: '4T' };
  table[0xf3] = { mnemonic: 'DI', bytes: 1, cycles: '4T' };
  table[0xf9] = { mnemonic: 'SPHL', bytes: 1, cycles: '6T' };
  table[0xfb] = { mnemonic: 'EI', bytes: 1, cycles: '4T' };

  return table;
})();

export const INSTRUCTION_DOCS_8085: InstructionDoc[] = [
  {
    mnemonic: 'MOV',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'MOV Rd, Rs',
    description: 'Copies an 8-bit value from source register (or memory M at HL) to destination register (or memory M).',
    opcode: '40H - 7FH (except 76H)',
    bytes: '1 byte',
    cycles: '4T (reg) / 7T (M)',
    flagsAffected: 'None',
    example: 'MOV A, B\nMOV M, A',
  },
  {
    mnemonic: 'MVI',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'MVI R, d8',
    description: 'Loads an immediate 8-bit constant into a register or memory location M (addressed by HL).',
    opcode: '06H, 0EH, 16H, 1EH, 26H, 2EH, 36H, 3EH',
    bytes: '2 bytes',
    cycles: '7T (reg) / 10T (M)',
    flagsAffected: 'None',
    example: 'MVI A, 45H\nMVI M, 0FFH',
  },
  {
    mnemonic: 'LXI',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'LXI Rp, d16',
    description: 'Loads a 16-bit immediate value into register pair BC (B), DE (D), HL (H), or Stack Pointer (SP).',
    opcode: '01H, 11H, 21H, 31H',
    bytes: '3 bytes',
    cycles: '10T',
    flagsAffected: 'None',
    example: 'LXI H, 2500H\nLXI SP, 4000H',
  },
  {
    mnemonic: 'LDA / STA',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'LDA addr16 / STA addr16',
    description: 'Loads accumulator A directly from 16-bit memory address (LDA) or stores A into memory address (STA).',
    opcode: '3AH (LDA) / 32H (STA)',
    bytes: '3 bytes',
    cycles: '13T',
    flagsAffected: 'None',
    example: 'LDA 2500H\nSTA 2501H',
  },
  {
    mnemonic: 'LHLD / SHLD',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'LHLD addr16 / SHLD addr16',
    description: 'Loads or stores H and L registers directly from/to two consecutive memory locations (L at addr, H at addr+1).',
    opcode: '2AH (LHLD) / 22H (SHLD)',
    bytes: '3 bytes',
    cycles: '16T',
    flagsAffected: 'None',
    example: 'LHLD 2500H\nSHLD 2600H',
  },
  {
    mnemonic: 'LDAX / STAX',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'LDAX Rp / STAX Rp',
    description: 'Loads or stores accumulator A indirectly using the address held in BC (B) or DE (D).',
    opcode: '0AH, 1AH / 02H, 12H',
    bytes: '1 byte',
    cycles: '7T',
    flagsAffected: 'None',
    example: 'LDAX B\nSTAX D',
  },
  {
    mnemonic: 'XCHG',
    processor: '8085',
    category: 'Data Transfer',
    syntax: 'XCHG',
    description: 'Exchanges the 16-bit contents of HL register pair with DE register pair.',
    opcode: 'EBH',
    bytes: '1 byte',
    cycles: '4T',
    flagsAffected: 'None',
    example: 'XCHG',
  },
  {
    mnemonic: 'ADD / ADC',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'ADD R / ADC R',
    description: 'Adds register (or M) to accumulator A. ADC also adds the Carry flag.',
    opcode: '80H - 87H / 88H - 8FH',
    bytes: '1 byte',
    cycles: '4T (reg) / 7T (M)',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'ADD B\nADC M',
  },
  {
    mnemonic: 'ADI / ACI',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'ADI d8 / ACI d8',
    description: 'Adds 8-bit immediate data to accumulator A (ACI includes Carry flag).',
    opcode: 'C6H / CEH',
    bytes: '2 bytes',
    cycles: '7T',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'ADI 05H\nACI 01H',
  },
  {
    mnemonic: 'SUB / SBB',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'SUB R / SBB R',
    description: 'Subtracts register (or M) from accumulator A (SBB also subtracts Carry borrow).',
    opcode: '90H - 97H / 98H - 9FH',
    bytes: '1 byte',
    cycles: '4T (reg) / 7T (M)',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'SUB C\nSBB M',
  },
  {
    mnemonic: 'SUI / SBI',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'SUI d8 / SBI d8',
    description: 'Subtracts 8-bit immediate value from accumulator A (SBI includes Carry borrow).',
    opcode: 'D6H / DEH',
    bytes: '2 bytes',
    cycles: '7T',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'SUI 10H\nSBI 01H',
  },
  {
    mnemonic: 'INR / DCR',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'INR R / DCR R',
    description: 'Increments or decrements an 8-bit register or memory location M by 1. Carry flag is unchanged.',
    opcode: '04H - 3CH / 05H - 3DH',
    bytes: '1 byte',
    cycles: '4T (reg) / 10T (M)',
    flagsAffected: 'S, Z, AC, P',
    example: 'INR C\nDCR B',
  },
  {
    mnemonic: 'INX / DCX',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'INX Rp / DCX Rp',
    description: 'Increments or decrements a 16-bit register pair (B, D, H, SP) by 1. No flags affected.',
    opcode: '03H - 33H / 0BH - 3BH',
    bytes: '1 byte',
    cycles: '6T',
    flagsAffected: 'None',
    example: 'INX H\nDCX SP',
  },
  {
    mnemonic: 'DAD',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'DAD Rp',
    description: 'Adds 16-bit register pair (B, D, H, SP) to HL and stores the result in HL.',
    opcode: '09H, 19H, 29H, 39H',
    bytes: '1 byte',
    cycles: '10T',
    flagsAffected: 'CY',
    example: 'DAD B\nDAD D',
  },
  {
    mnemonic: 'DAA',
    processor: '8085',
    category: 'Arithmetic',
    syntax: 'DAA',
    description: 'Decimal Adjust Accumulator converts 8-bit binary sum in A into two 4-bit BCD digits.',
    opcode: '27H',
    bytes: '1 byte',
    cycles: '4T',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'ADD B\nDAA',
  },
  {
    mnemonic: 'ANA / ANI',
    processor: '8085',
    category: 'Logical',
    syntax: 'ANA R / ANI d8',
    description: 'Performs bitwise AND of accumulator A with register/M or immediate byte. Sets AC=1 and CY=0.',
    opcode: 'A0H - A7H / E6H',
    bytes: '1 byte / 2 bytes',
    cycles: '4T / 7T',
    flagsAffected: 'S, Z, AC=1, P, CY=0',
    example: 'ANA B\nANI 0FH',
  },
  {
    mnemonic: 'ORA / ORI',
    processor: '8085',
    category: 'Logical',
    syntax: 'ORA R / ORI d8',
    description: 'Performs bitwise OR of accumulator A with register/M or immediate byte. Clears AC and CY.',
    opcode: 'B0H - B7H / F6H',
    bytes: '1 byte / 2 bytes',
    cycles: '4T / 7T',
    flagsAffected: 'S, Z, AC=0, P, CY=0',
    example: 'ORA C\nORI 80H',
  },
  {
    mnemonic: 'XRA / XRI',
    processor: '8085',
    category: 'Logical',
    syntax: 'XRA R / XRI d8',
    description: 'Performs bitwise XOR of accumulator A with register/M or immediate byte. Clears AC and CY.',
    opcode: 'A8H - AFH / EEH',
    bytes: '1 byte / 2 bytes',
    cycles: '4T / 7T',
    flagsAffected: 'S, Z, AC=0, P, CY=0',
    example: 'XRA A\nXRI 0FFH',
  },
  {
    mnemonic: 'CMP / CPI',
    processor: '8085',
    category: 'Logical',
    syntax: 'CMP R / CPI d8',
    description: 'Compares register/M or immediate byte with accumulator A (calculates A - operand without modifying A).',
    opcode: 'B8H - BFH / FEH',
    bytes: '1 byte / 2 bytes',
    cycles: '4T / 7T',
    flagsAffected: 'S, Z, AC, P, CY',
    example: 'CMP M\nCPI 0AH',
  },
  {
    mnemonic: 'RLC / RRC / RAL / RAR',
    processor: '8085',
    category: 'Logical',
    syntax: 'RLC | RRC | RAL | RAR',
    description: 'Rotates accumulator bits left or right, directly (RLC/RRC) or through Carry flag (RAL/RAR).',
    opcode: '07H, 0FH, 17H, 1FH',
    bytes: '1 byte',
    cycles: '4T',
    flagsAffected: 'CY',
    example: 'RLC\nRAR',
  },
  {
    mnemonic: 'CMA / CMC / STC',
    processor: '8085',
    category: 'Logical',
    syntax: 'CMA | CMC | STC',
    description: 'CMA complements accumulator A; CMC complements Carry flag; STC sets Carry flag to 1.',
    opcode: '2FH, 3FH, 37H',
    bytes: '1 byte',
    cycles: '4T',
    flagsAffected: 'None (CMA) / CY (CMC, STC)',
    example: 'CMA\nSTC',
  },
  {
    mnemonic: 'JMP / Jcond',
    processor: '8085',
    category: 'Branching',
    syntax: 'JMP addr / JZ|JNZ|JC|JNC|JP|JM|JPE|JPO addr',
    description: 'Transfers control unconditionally (JMP) or conditionally based on processor flags to 16-bit address.',
    opcode: 'C3H / C2H, CAH, D2H, DAH, E2H, EAH, F2H, FAH',
    bytes: '3 bytes',
    cycles: '10T (7T if not taken)',
    flagsAffected: 'None',
    example: 'JNZ LOOP\nJMP DONE',
  },
  {
    mnemonic: 'CALL / Ccond',
    processor: '8085',
    category: 'Branching',
    syntax: 'CALL addr / CZ|CNZ|CC|CNC|CP|CM|CPE|CPO addr',
    description: 'Pushes return PC onto stack and jumps to subroutine address unconditionally or when condition holds.',
    opcode: 'CDH / C4H..FCH',
    bytes: '3 bytes',
    cycles: '18T (9T if not taken)',
    flagsAffected: 'None',
    example: 'CALL DELAY\nCNZ SUB_A',
  },
  {
    mnemonic: 'RET / Rcond',
    processor: '8085',
    category: 'Branching',
    syntax: 'RET / RZ|RNZ|RC|RNC|RP|RM|RPE|RPO',
    description: 'Pops 16-bit return address from stack into PC unconditionally or conditionally.',
    opcode: 'C9H / C0H..F8H',
    bytes: '1 byte',
    cycles: '10T (6T if not taken)',
    flagsAffected: 'None',
    example: 'RET\nRZ',
  },
  {
    mnemonic: 'PCHL / RST',
    processor: '8085',
    category: 'Branching',
    syntax: 'PCHL / RST 0..7',
    description: 'PCHL loads HL into PC. RST n calls fixed restart vector at address n * 8.',
    opcode: 'E9H / C7H..FFH',
    bytes: '1 byte',
    cycles: '6T / 12T',
    flagsAffected: 'None',
    example: 'PCHL\nRST 1',
  },
  {
    mnemonic: 'PUSH / POP',
    processor: '8085',
    category: 'Stack & I/O',
    syntax: 'PUSH Rp / POP Rp',
    description: 'Pushes or pops 16-bit register pair (B, D, H, or PSW = A+Flags) onto/from the stack.',
    opcode: 'C5H, D5H, E5H, F5H / C1H, D1H, E1H, F1H',
    bytes: '1 byte',
    cycles: '12T / 10T',
    flagsAffected: 'POP PSW restores all flags',
    example: 'PUSH H\nPOP PSW',
  },
  {
    mnemonic: 'SPHL / XTHL',
    processor: '8085',
    category: 'Stack & I/O',
    syntax: 'SPHL / XTHL',
    description: 'SPHL copies HL to SP. XTHL exchanges HL with the 16-bit word at top of stack.',
    opcode: 'F9H / E3H',
    bytes: '1 byte',
    cycles: '6T / 16T',
    flagsAffected: 'None',
    example: 'SPHL\nXTHL',
  },
  {
    mnemonic: 'IN / OUT',
    processor: '8085',
    category: 'Stack & I/O',
    syntax: 'IN port8 / OUT port8',
    description: 'Reads an 8-bit port into accumulator A or writes accumulator A to an 8-bit output port.',
    opcode: 'DBH / D3H',
    bytes: '2 bytes',
    cycles: '10T',
    flagsAffected: 'None',
    example: 'IN 01H\nOUT 02H',
  },
  {
    mnemonic: 'HLT / NOP / EI / DI / RIM / SIM',
    processor: '8085',
    category: 'Control',
    syntax: 'HLT | NOP | EI | DI | RIM | SIM',
    description: 'HLT stops CPU execution; NOP performs no operation; EI/DI enable/disable interrupts; RIM/SIM handle interrupt mask & serial I/O.',
    opcode: '76H, 00H, FBH, F3H, 20H, 30H',
    bytes: '1 byte',
    cycles: '4T - 5T',
    flagsAffected: 'None',
    example: 'EI\nNOP\nHLT',
  },
];
