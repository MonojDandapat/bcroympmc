import type {
  Cpu8085State,
  ExecutionHistoryEntry,
  Flags8085,
} from '../../types/cpu';
import {
  packFlags8085,
  unpackFlags8085,
  updateSZP8085,
} from '../flags';
import { OPCODE_TABLE_8085 } from '../asm8085/instructions8085';
import { formatHex, MemoryManager } from '../memory';

export interface StepResult8085 {
  executed: boolean;
  halted: boolean;
  error?: string;
  historyEntry?: ExecutionHistoryEntry;
  ioOutput?: string;
}

export function createInitial8085State(startPc = 0x0000): Cpu8085State {
  return {
    A: 0,
    B: 0,
    C: 0,
    D: 0,
    E: 0,
    H: 0,
    L: 0,
    SP: 0xffff,
    PC: startPc & 0xffff,
    flags: {
      S: false,
      Z: false,
      AC: false,
      P: false,
      CY: false,
    },
    halted: false,
    interruptsEnabled: false,
    cycles: 0,
    instructionsExecuted: 0,
  };
}

export class Emulator8085 {
  public state: Cpu8085State;
  public readonly memory: MemoryManager;
  public readonly ports: Uint8Array = new Uint8Array(256);

  constructor(memory?: MemoryManager, startPc = 0x0000) {
    this.memory = memory ?? new MemoryManager(0x10000);
    this.state = createInitial8085State(startPc);
  }

  public reset(startPc = 0x0000): void {
    this.state = createInitial8085State(startPc);
    this.ports.fill(0);
    this.memory.clearLastWrites();
  }

  public cloneState(): Cpu8085State {
    return {
      ...this.state,
      flags: { ...this.state.flags },
    };
  }

  private getHL(): number {
    return ((this.state.H & 0xff) << 8) | (this.state.L & 0xff);
  }

  private setHL(val: number): void {
    this.state.H = (val >> 8) & 0xff;
    this.state.L = val & 0xff;
  }

  private getBC(): number {
    return ((this.state.B & 0xff) << 8) | (this.state.C & 0xff);
  }

  private setBC(val: number): void {
    this.state.B = (val >> 8) & 0xff;
    this.state.C = val & 0xff;
  }

  private getDE(): number {
    return ((this.state.D & 0xff) << 8) | (this.state.E & 0xff);
  }

  private setDE(val: number): void {
    this.state.D = (val >> 8) & 0xff;
    this.state.E = val & 0xff;
  }

  private readReg8(idx: number): number {
    switch (idx) {
      case 0: return this.state.B;
      case 1: return this.state.C;
      case 2: return this.state.D;
      case 3: return this.state.E;
      case 4: return this.state.H;
      case 5: return this.state.L;
      case 6: return this.memory.readByte(this.getHL());
      case 7: return this.state.A;
      default: return 0;
    }
  }

  private writeReg8(idx: number, val: number): void {
    const byteVal = val & 0xff;
    switch (idx) {
      case 0: this.state.B = byteVal; break;
      case 1: this.state.C = byteVal; break;
      case 2: this.state.D = byteVal; break;
      case 3: this.state.E = byteVal; break;
      case 4: this.state.H = byteVal; break;
      case 5: this.state.L = byteVal; break;
      case 6: this.memory.writeByte(this.getHL(), byteVal); break;
      case 7: this.state.A = byteVal; break;
    }
  }

  private readRP(rp: number): number {
    switch (rp) {
      case 0: return this.getBC();
      case 1: return this.getDE();
      case 2: return this.getHL();
      case 3: return this.state.SP & 0xffff;
      default: return 0;
    }
  }

  private writeRP(rp: number, val: number): void {
    const w = val & 0xffff;
    switch (rp) {
      case 0: this.setBC(w); break;
      case 1: this.setDE(w); break;
      case 2: this.setHL(w); break;
      case 3: this.state.SP = w; break;
    }
  }

  private push16(val: number): void {
    this.state.SP = (this.state.SP - 1) & 0xffff;
    this.memory.writeByte(this.state.SP, (val >> 8) & 0xff);
    this.state.SP = (this.state.SP - 1) & 0xffff;
    this.memory.writeByte(this.state.SP, val & 0xff);
  }

  private pop16(): number {
    const lo = this.memory.readByte(this.state.SP);
    this.state.SP = (this.state.SP + 1) & 0xffff;
    const hi = this.memory.readByte(this.state.SP);
    this.state.SP = (this.state.SP + 1) & 0xffff;
    return ((hi << 8) | lo) & 0xffff;
  }

  private checkCond(condIdx: number): boolean {
    const f = this.state.flags;
    switch (condIdx) {
      case 0: return !f.Z;   // NZ
      case 1: return f.Z;    // Z
      case 2: return !f.CY;  // NC
      case 3: return f.CY;   // C
      case 4: return !f.P;   // PO
      case 5: return f.P;    // PE
      case 6: return !f.S;   // P (Positive)
      case 7: return f.S;    // M (Minus)
      default: return false;
    }
  }

  private add8(val: number, carryIn: number): void {
    const a = this.state.A & 0xff;
    const b = val & 0xff;
    const sum = a + b + carryIn;
    const res = sum & 0xff;
    const ac = ((a & 0x0f) + (b & 0x0f) + carryIn) > 0x0f;
    const cy = sum > 0xff;
    this.state.A = res;
    this.state.flags = updateSZP8085({ ...this.state.flags, AC: ac, CY: cy }, res);
  }

  private sub8(val: number, borrowIn: number, storeResult = true): void {
    const a = this.state.A & 0xff;
    const b = val & 0xff;
    const diff = a - b - borrowIn;
    const res = diff & 0xff;
    const cy = diff < 0;
    // 8085 hardware computes A + (~B) + (1 - borrowIn); AC=1 when half-carry occurs
    const ac = ((a & 0x0f) + ((~b) & 0x0f) + (1 - borrowIn)) > 0x0f;
    if (storeResult) {
      this.state.A = res;
    }
    this.state.flags = updateSZP8085({ ...this.state.flags, AC: ac, CY: cy }, res);
  }

  private fetchByte(): number {
    const b = this.memory.readByte(this.state.PC);
    this.state.PC = (this.state.PC + 1) & 0xffff;
    return b;
  }

  private fetchWord(): number {
    const lo = this.fetchByte();
    const hi = this.fetchByte();
    return ((hi << 8) | lo) & 0xffff;
  }

  public step(): StepResult8085 {
    if (this.state.halted) {
      return { executed: false, halted: true };
    }

    this.memory.clearLastWrites();
    const prev = this.cloneState();
    const pcBefore = this.state.PC;
    const opcode = this.fetchByte();
    const meta = OPCODE_TABLE_8085[opcode];

    if (!meta) {
      this.state.PC = pcBefore;
      this.state.halted = true;
      return {
        executed: false,
        halted: true,
        error: `Invalid or undocumented 8085 opcode 0x${formatHex(opcode, 2)} at address ${formatHex(pcBefore, 4)}H.`,
      };
    }

    const fetchedBytes: number[] = [opcode];
    let instructionLabel = meta.mnemonic;
    let cycles = 4;
    let ioOutput: string | undefined;

    const readImm8 = () => {
      const v = this.fetchByte();
      fetchedBytes.push(v);
      return v;
    };

    const readImm16 = () => {
      const lo = this.fetchByte();
      const hi = this.fetchByte();
      fetchedBytes.push(lo, hi);
      return ((hi << 8) | lo) & 0xffff;
    };

    if (opcode === 0x76) {
      // HLT
      this.state.halted = true;
      cycles = 5;
    } else if (opcode >= 0x40 && opcode <= 0x7f) {
      // MOV dst, src
      const dst = (opcode >> 3) & 0x07;
      const src = opcode & 0x07;
      this.writeReg8(dst, this.readReg8(src));
      cycles = dst === 6 || src === 6 ? 7 : 4;
    } else if (opcode >= 0x80 && opcode <= 0xbf) {
      // ALU A, reg/M
      const src = opcode & 0x07;
      const opVal = this.readReg8(src);
      const group = (opcode >> 3) & 0x07;
      cycles = src === 6 ? 7 : 4;

      switch (group) {
        case 0: this.add8(opVal, 0); break;
        case 1: this.add8(opVal, this.state.flags.CY ? 1 : 0); break;
        case 2: this.sub8(opVal, 0, true); break;
        case 3: this.sub8(opVal, this.state.flags.CY ? 1 : 0, true); break;
        case 4: {
          this.state.A = this.state.A & opVal;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: true, CY: false }, this.state.A);
          break;
        }
        case 5: {
          this.state.A = (this.state.A ^ opVal) & 0xff;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: false, CY: false }, this.state.A);
          break;
        }
        case 6: {
          this.state.A = (this.state.A | opVal) & 0xff;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: false, CY: false }, this.state.A);
          break;
        }
        case 7: {
          this.sub8(opVal, 0, false);
          break;
        }
      }
    } else if ((opcode & 0xc7) === 0x06) {
      // MVI r, d8
      const dst = (opcode >> 3) & 0x07;
      const d8 = readImm8();
      this.writeReg8(dst, d8);
      instructionLabel = meta.mnemonic.replace('d8', `${formatHex(d8, 2)}H`);
      cycles = dst === 6 ? 10 : 7;
    } else if ((opcode & 0xc7) === 0x04) {
      // INR r
      const dst = (opcode >> 3) & 0x07;
      const oldVal = this.readReg8(dst);
      const res = (oldVal + 1) & 0xff;
      const ac = ((oldVal & 0x0f) + 1) > 0x0f;
      this.writeReg8(dst, res);
      this.state.flags = updateSZP8085({ ...this.state.flags, AC: ac }, res);
      cycles = dst === 6 ? 10 : 4;
    } else if ((opcode & 0xc7) === 0x05) {
      // DCR r
      const dst = (opcode >> 3) & 0x07;
      const oldVal = this.readReg8(dst);
      const res = (oldVal - 1) & 0xff;
      const ac = ((oldVal & 0x0f) + 0x0f) > 0x0f;
      this.writeReg8(dst, res);
      this.state.flags = updateSZP8085({ ...this.state.flags, AC: ac }, res);
      cycles = dst === 6 ? 10 : 4;
    } else if ((opcode & 0xcf) === 0x01) {
      // LXI rp, d16
      const rp = (opcode >> 4) & 0x03;
      const d16 = readImm16();
      this.writeRP(rp, d16);
      instructionLabel = meta.mnemonic.replace('d16', `${formatHex(d16, 4)}H`);
      cycles = 10;
    } else if ((opcode & 0xcf) === 0x03) {
      // INX rp
      const rp = (opcode >> 4) & 0x03;
      this.writeRP(rp, (this.readRP(rp) + 1) & 0xffff);
      cycles = 6;
    } else if ((opcode & 0xcf) === 0x0b) {
      // DCX rp
      const rp = (opcode >> 4) & 0x03;
      this.writeRP(rp, (this.readRP(rp) - 1) & 0xffff);
      cycles = 6;
    } else if ((opcode & 0xcf) === 0x09) {
      // DAD rp
      const rp = (opcode >> 4) & 0x03;
      const sum = this.getHL() + this.readRP(rp);
      this.setHL(sum & 0xffff);
      this.state.flags.CY = sum > 0xffff;
      cycles = 10;
    } else if ((opcode & 0xc7) === 0xc2) {
      // Jcond addr16
      const addr = readImm16();
      const cond = (opcode >> 3) & 0x07;
      instructionLabel = meta.mnemonic.replace('addr', `${formatHex(addr, 4)}H`);
      if (this.checkCond(cond)) {
        this.state.PC = addr;
        cycles = 10;
      } else {
        cycles = 7;
      }
    } else if ((opcode & 0xc7) === 0xc4) {
      // Ccond addr16
      const addr = readImm16();
      const cond = (opcode >> 3) & 0x07;
      instructionLabel = meta.mnemonic.replace('addr', `${formatHex(addr, 4)}H`);
      if (this.checkCond(cond)) {
        this.push16(this.state.PC);
        this.state.PC = addr;
        cycles = 18;
      } else {
        cycles = 9;
      }
    } else if ((opcode & 0xc7) === 0xc0) {
      // Rcond
      const cond = (opcode >> 3) & 0x07;
      if (this.checkCond(cond)) {
        this.state.PC = this.pop16();
        cycles = 12;
      } else {
        cycles = 6;
      }
    } else if ((opcode & 0xc7) === 0xc7) {
      // RST n
      const n = (opcode >> 3) & 0x07;
      this.push16(this.state.PC);
      this.state.PC = (n * 8) & 0xffff;
      cycles = 12;
    } else {
      switch (opcode) {
        case 0x00: // NOP
        case 0x20: // RIM
        case 0x30: // SIM
          cycles = 4;
          break;

        case 0x02: // STAX B
          this.memory.writeByte(this.getBC(), this.state.A);
          cycles = 7;
          break;
        case 0x12: // STAX D
          this.memory.writeByte(this.getDE(), this.state.A);
          cycles = 7;
          break;
        case 0x0a: // LDAX B
          this.state.A = this.memory.readByte(this.getBC());
          cycles = 7;
          break;
        case 0x1a: // LDAX D
          this.state.A = this.memory.readByte(this.getDE());
          cycles = 7;
          break;

        case 0x22: { // SHLD addr
          const addr = readImm16();
          this.memory.writeByte(addr, this.state.L);
          this.memory.writeByte((addr + 1) & 0xffff, this.state.H);
          instructionLabel = `SHLD ${formatHex(addr, 4)}H`;
          cycles = 16;
          break;
        }
        case 0x2a: { // LHLD addr
          const addr = readImm16();
          this.state.L = this.memory.readByte(addr);
          this.state.H = this.memory.readByte((addr + 1) & 0xffff);
          instructionLabel = `LHLD ${formatHex(addr, 4)}H`;
          cycles = 16;
          break;
        }
        case 0x32: { // STA addr
          const addr = readImm16();
          this.memory.writeByte(addr, this.state.A);
          instructionLabel = `STA ${formatHex(addr, 4)}H`;
          cycles = 13;
          break;
        }
        case 0x3a: { // LDA addr
          const addr = readImm16();
          this.state.A = this.memory.readByte(addr);
          instructionLabel = `LDA ${formatHex(addr, 4)}H`;
          cycles = 13;
          break;
        }

        case 0x07: { // RLC
          const msb = (this.state.A >> 7) & 1;
          this.state.A = ((this.state.A << 1) | msb) & 0xff;
          this.state.flags.CY = msb === 1;
          cycles = 4;
          break;
        }
        case 0x0f: { // RRC
          const lsb = this.state.A & 1;
          this.state.A = ((this.state.A >> 1) | (lsb << 7)) & 0xff;
          this.state.flags.CY = lsb === 1;
          cycles = 4;
          break;
        }
        case 0x17: { // RAL
          const msb = (this.state.A >> 7) & 1;
          const oldCy = this.state.flags.CY ? 1 : 0;
          this.state.A = ((this.state.A << 1) | oldCy) & 0xff;
          this.state.flags.CY = msb === 1;
          cycles = 4;
          break;
        }
        case 0x1f: { // RAR
          const lsb = this.state.A & 1;
          const oldCy = this.state.flags.CY ? 1 : 0;
          this.state.A = ((this.state.A >> 1) | (oldCy << 7)) & 0xff;
          this.state.flags.CY = lsb === 1;
          cycles = 4;
          break;
        }

        case 0x27: { // DAA
          let correction = 0;
          let cy = this.state.flags.CY;
          const loNibble = this.state.A & 0x0f;
          const hiNibble = (this.state.A >> 4) & 0x0f;
          let ac = false;

          if (loNibble > 9 || this.state.flags.AC) {
            correction += 0x06;
            ac = (loNibble + 0x06) > 0x0f;
          }
          if (hiNibble > 9 || cy || (hiNibble >= 9 && loNibble > 9)) {
            correction += 0x60;
            cy = true;
          }
          const sum = this.state.A + correction;
          this.state.A = sum & 0xff;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: ac, CY: cy || sum > 0xff }, this.state.A);
          cycles = 4;
          break;
        }
        case 0x2f: // CMA
          this.state.A = (~this.state.A) & 0xff;
          cycles = 4;
          break;
        case 0x37: // STC
          this.state.flags.CY = true;
          cycles = 4;
          break;
        case 0x3f: // CMC
          this.state.flags.CY = !this.state.flags.CY;
          cycles = 4;
          break;

        case 0xc1: this.setBC(this.pop16()); cycles = 10; break;
        case 0xd1: this.setDE(this.pop16()); cycles = 10; break;
        case 0xe1: this.setHL(this.pop16()); cycles = 10; break;
        case 0xf1: {
          const psw = this.pop16();
          this.state.A = (psw >> 8) & 0xff;
          this.state.flags = unpackFlags8085(psw & 0xff);
          cycles = 10;
          break;
        }

        case 0xc5: this.push16(this.getBC()); cycles = 12; break;
        case 0xd5: this.push16(this.getDE()); cycles = 12; break;
        case 0xe5: this.push16(this.getHL()); cycles = 12; break;
        case 0xf5: {
          const psw = ((this.state.A & 0xff) << 8) | packFlags8085(this.state.flags);
          this.push16(psw);
          cycles = 12;
          break;
        }

        case 0xc3: { // JMP
          const addr = readImm16();
          this.state.PC = addr;
          instructionLabel = `JMP ${formatHex(addr, 4)}H`;
          cycles = 10;
          break;
        }
        case 0xc9: // RET
          this.state.PC = this.pop16();
          cycles = 10;
          break;
        case 0xcd: { // CALL
          const addr = readImm16();
          this.push16(this.state.PC);
          this.state.PC = addr;
          instructionLabel = `CALL ${formatHex(addr, 4)}H`;
          cycles = 18;
          break;
        }

        case 0xc6: { // ADI
          const d8 = readImm8();
          this.add8(d8, 0);
          instructionLabel = `ADI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xce: { // ACI
          const d8 = readImm8();
          this.add8(d8, this.state.flags.CY ? 1 : 0);
          instructionLabel = `ACI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xd6: { // SUI
          const d8 = readImm8();
          this.sub8(d8, 0, true);
          instructionLabel = `SUI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xde: { // SBI
          const d8 = readImm8();
          this.sub8(d8, this.state.flags.CY ? 1 : 0, true);
          instructionLabel = `SBI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xe6: { // ANI
          const d8 = readImm8();
          this.state.A &= d8;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: true, CY: false }, this.state.A);
          instructionLabel = `ANI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xee: { // XRI
          const d8 = readImm8();
          this.state.A = (this.state.A ^ d8) & 0xff;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: false, CY: false }, this.state.A);
          instructionLabel = `XRI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xf6: { // ORI
          const d8 = readImm8();
          this.state.A = (this.state.A | d8) & 0xff;
          this.state.flags = updateSZP8085({ ...this.state.flags, AC: false, CY: false }, this.state.A);
          instructionLabel = `ORI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }
        case 0xfe: { // CPI
          const d8 = readImm8();
          this.sub8(d8, 0, false);
          instructionLabel = `CPI ${formatHex(d8, 2)}H`;
          cycles = 7;
          break;
        }

        case 0xd3: { // OUT port
          const port = readImm8();
          this.ports[port] = this.state.A;
          instructionLabel = `OUT ${formatHex(port, 2)}H`;
          ioOutput = `OUT [${formatHex(port, 2)}H] <- ${formatHex(this.state.A, 2)}H (${this.state.A})`;
          cycles = 10;
          break;
        }
        case 0xdb: { // IN port
          const port = readImm8();
          this.state.A = this.ports[port];
          instructionLabel = `IN ${formatHex(port, 2)}H`;
          cycles = 10;
          break;
        }

        case 0xe3: { // XTHL
          const lo = this.memory.readByte(this.state.SP);
          const hi = this.memory.readByte((this.state.SP + 1) & 0xffff);
          this.memory.writeByte(this.state.SP, this.state.L);
          this.memory.writeByte((this.state.SP + 1) & 0xffff, this.state.H);
          this.state.L = lo;
          this.state.H = hi;
          cycles = 16;
          break;
        }
        case 0xe9: // PCHL
          this.state.PC = this.getHL();
          cycles = 6;
          break;
        case 0xeb: { // XCHG
          const h = this.state.H;
          const l = this.state.L;
          this.state.H = this.state.D;
          this.state.L = this.state.E;
          this.state.D = h;
          this.state.E = l;
          cycles = 4;
          break;
        }
        case 0xf3: // DI
          this.state.interruptsEnabled = false;
          cycles = 4;
          break;
        case 0xf9: // SPHL
          this.state.SP = this.getHL();
          cycles = 6;
          break;
        case 0xfb: // EI
          this.state.interruptsEnabled = true;
          cycles = 4;
          break;
      }
    }

    this.state.cycles += cycles;
    this.state.instructionsExecuted += 1;

    const changedRegisters: string[] = [];
    (['A', 'B', 'C', 'D', 'E', 'H', 'L', 'SP', 'PC'] as const).forEach((reg) => {
      if (this.state[reg] !== prev[reg]) changedRegisters.push(reg);
    });

    const changedFlags: string[] = [];
    (['S', 'Z', 'AC', 'P', 'CY'] as (keyof Flags8085)[]).forEach((fl) => {
      if (this.state.flags[fl] !== prev.flags[fl]) changedFlags.push(fl);
    });

    return {
      executed: true,
      halted: this.state.halted,
      ioOutput,
      historyEntry: {
        step: this.state.instructionsExecuted,
        address: pcBefore,
        addressFormatted: `${formatHex(pcBefore, 4)}H`,
        instruction: instructionLabel,
        bytesHex: fetchedBytes.map((b) => formatHex(b, 2)).join(' '),
        changedRegisters,
        changedFlags,
      },
    };
  }
}
