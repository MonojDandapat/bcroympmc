import type {
  Cpu8086State,
  ExecutionHistoryEntry,
  Flags8086,
} from '../../types/cpu';
import {
  add16WithFlags8086,
  add8WithFlags8086,
  packFlags8086,
  sub16WithFlags8086,
  sub8WithFlags8086,
  unpackFlags8086,
  updateSZP8086,
} from '../flags';
import {
  REG16_NAMES_8086,
  REG8_NAMES_8086,
  SREG_NAMES_8086,
} from '../asm8086/instructions8086';
import { formatHex, MemoryManager, physical8086Address } from '../memory';

export interface StepResult8086 {
  executed: boolean;
  halted: boolean;
  error?: string;
  historyEntry?: ExecutionHistoryEntry;
  ioOutput?: string;
}

export function createInitial8086State(
  startIp = 0x0100,
  codeSegment = 0x0700
): Cpu8086State {
  return {
    AX: 0,
    BX: 0,
    CX: 0,
    DX: 0,
    SP: 0xfffe,
    BP: 0,
    SI: 0,
    DI: 0,
    IP: startIp & 0xffff,
    CS: codeSegment & 0xffff,
    DS: codeSegment & 0xffff,
    ES: codeSegment & 0xffff,
    SS: codeSegment & 0xffff,
    flags: {
      CF: false,
      PF: false,
      AF: false,
      ZF: false,
      SF: false,
      TF: false,
      IF: true,
      DF: false,
      OF: false,
    },
    halted: false,
    cycles: 0,
    instructionsExecuted: 0,
  };
}

function s8(v: number): number {
  const b = v & 0xff;
  return (b & 0x80) !== 0 ? b - 256 : b;
}

function s16(v: number): number {
  const w = v & 0xffff;
  return (w & 0x8000) !== 0 ? w - 65536 : w;
}

export class Emulator8086 {
  public state: Cpu8086State;
  public readonly memory: MemoryManager;
  public readonly ports: Uint8Array = new Uint8Array(65536);

  constructor(memory?: MemoryManager, startIp = 0x0100, codeSegment = 0x0700) {
    this.memory = memory ?? new MemoryManager(0x100000); // 1 MB address space
    this.state = createInitial8086State(startIp, codeSegment);
  }

  public reset(startIp = 0x0100, codeSegment = 0x0700): void {
    this.state = createInitial8086State(startIp, codeSegment);
    this.ports.fill(0);
    this.memory.clearLastWrites();
  }

  public cloneState(): Cpu8086State {
    return {
      ...this.state,
      flags: { ...this.state.flags },
    };
  }

  private getReg16(idx: number): number {
    switch (idx & 7) {
      case 0: return this.state.AX;
      case 1: return this.state.CX;
      case 2: return this.state.DX;
      case 3: return this.state.BX;
      case 4: return this.state.SP;
      case 5: return this.state.BP;
      case 6: return this.state.SI;
      case 7: return this.state.DI;
      default: return 0;
    }
  }

  private setReg16(idx: number, val: number): void {
    const w = val & 0xffff;
    switch (idx & 7) {
      case 0: this.state.AX = w; break;
      case 1: this.state.CX = w; break;
      case 2: this.state.DX = w; break;
      case 3: this.state.BX = w; break;
      case 4: this.state.SP = w; break;
      case 5: this.state.BP = w; break;
      case 6: this.state.SI = w; break;
      case 7: this.state.DI = w; break;
    }
  }

  private getReg8(idx: number): number {
    switch (idx & 7) {
      case 0: return this.state.AX & 0xff; // AL
      case 1: return this.state.CX & 0xff; // CL
      case 2: return this.state.DX & 0xff; // DL
      case 3: return this.state.BX & 0xff; // BL
      case 4: return (this.state.AX >> 8) & 0xff; // AH
      case 5: return (this.state.CX >> 8) & 0xff; // CH
      case 6: return (this.state.DX >> 8) & 0xff; // DH
      case 7: return (this.state.BX >> 8) & 0xff; // BH
      default: return 0;
    }
  }

  private setReg8(idx: number, val: number): void {
    const b = val & 0xff;
    switch (idx & 7) {
      case 0: this.state.AX = (this.state.AX & 0xff00) | b; break;
      case 1: this.state.CX = (this.state.CX & 0xff00) | b; break;
      case 2: this.state.DX = (this.state.DX & 0xff00) | b; break;
      case 3: this.state.BX = (this.state.BX & 0xff00) | b; break;
      case 4: this.state.AX = (this.state.AX & 0x00ff) | (b << 8); break;
      case 5: this.state.CX = (this.state.CX & 0x00ff) | (b << 8); break;
      case 6: this.state.DX = (this.state.DX & 0x00ff) | (b << 8); break;
      case 7: this.state.BX = (this.state.BX & 0x00ff) | (b << 8); break;
    }
  }

  private getSReg(idx: number): number {
    switch (idx & 3) {
      case 0: return this.state.ES;
      case 1: return this.state.CS;
      case 2: return this.state.SS;
      case 3: return this.state.DS;
      default: return 0;
    }
  }

  private setSReg(idx: number, val: number): void {
    const w = val & 0xffff;
    switch (idx & 3) {
      case 0: this.state.ES = w; break;
      case 1: this.state.CS = w; break;
      case 2: this.state.SS = w; break;
      case 3: this.state.DS = w; break;
    }
  }

  private push16(val: number): void {
    this.state.SP = (this.state.SP - 2) & 0xffff;
    const addr = physical8086Address(this.state.SS, this.state.SP);
    this.memory.writeWord(addr, val & 0xffff);
  }

  private pop16(): number {
    const addr = physical8086Address(this.state.SS, this.state.SP);
    const val = this.memory.readWord(addr);
    this.state.SP = (this.state.SP + 2) & 0xffff;
    return val;
  }

  private fetchByte(fetched: number[]): number {
    const addr = physical8086Address(this.state.CS, this.state.IP);
    const b = this.memory.readByte(addr);
    this.state.IP = (this.state.IP + 1) & 0xffff;
    fetched.push(b);
    return b;
  }

  private fetchWord(fetched: number[]): number {
    const lo = this.fetchByte(fetched);
    const hi = this.fetchByte(fetched);
    return ((hi << 8) | lo) & 0xffff;
  }

  private decodeModRM(
    modrm: number,
    segOverride: number | undefined,
    fetched: number[]
  ): {
    isReg: boolean;
    regField: number;
    rmField: number;
    segVal: number;
    offset: number;
    label: string;
  } {
    const mod = (modrm >> 6) & 3;
    const regField = (modrm >> 3) & 7;
    const rmField = modrm & 7;

    if (mod === 3) {
      return {
        isReg: true,
        regField,
        rmField,
        segVal: 0,
        offset: 0,
        label: '',
      };
    }

    let disp = 0;
    let dispStr = '';
    if (mod === 1) {
      const d8 = s8(this.fetchByte(fetched));
      disp = d8;
      dispStr = d8 >= 0 ? `+${formatHex(d8, 2)}H` : `-${formatHex(-d8, 2)}H`;
    } else if (mod === 2 || (mod === 0 && rmField === 6)) {
      const d16 = this.fetchWord(fetched);
      disp = mod === 0 ? d16 : s16(d16);
      if (mod === 0) {
        dispStr = `${formatHex(d16, 4)}H`;
      } else {
        dispStr = disp >= 0 ? `+${formatHex(disp, 4)}H` : `-${formatHex(-disp, 4)}H`;
      }
    }

    let baseOffset = 0;
    let useSS = false;
    let eaDesc = '';

    if (mod === 0 && rmField === 6) {
      baseOffset = 0;
      eaDesc = dispStr;
    } else {
      switch (rmField) {
        case 0: baseOffset = this.state.BX + this.state.SI; eaDesc = 'BX+SI'; break;
        case 1: baseOffset = this.state.BX + this.state.DI; eaDesc = 'BX+DI'; break;
        case 2: baseOffset = this.state.BP + this.state.SI; eaDesc = 'BP+SI'; useSS = true; break;
        case 3: baseOffset = this.state.BP + this.state.DI; eaDesc = 'BP+DI'; useSS = true; break;
        case 4: baseOffset = this.state.SI; eaDesc = 'SI'; break;
        case 5: baseOffset = this.state.DI; eaDesc = 'DI'; break;
        case 6: baseOffset = this.state.BP; eaDesc = 'BP'; useSS = true; break;
        case 7: baseOffset = this.state.BX; eaDesc = 'BX'; break;
      }
      if (dispStr) eaDesc += dispStr;
    }

    const segIdx = segOverride !== undefined ? segOverride : useSS ? 2 : 3;
    const segPrefixText = segOverride !== undefined ? `${SREG_NAMES_8086[segOverride]}:` : '';
    const offset = (baseOffset + disp) & 0xffff;

    return {
      isReg: false,
      regField,
      rmField,
      segVal: this.getSReg(segIdx),
      offset,
      label: `${segPrefixText}[${eaDesc}]`,
    };
  }

  private readRM(
    decoded: ReturnType<Emulator8086['decodeModRM']>,
    isWord: boolean
  ): number {
    if (decoded.isReg) {
      return isWord ? this.getReg16(decoded.rmField) : this.getReg8(decoded.rmField);
    }
    const phys = physical8086Address(decoded.segVal, decoded.offset);
    return isWord ? this.memory.readWord(phys) : this.memory.readByte(phys);
  }

  private writeRM(
    decoded: ReturnType<Emulator8086['decodeModRM']>,
    isWord: boolean,
    val: number
  ): void {
    if (decoded.isReg) {
      if (isWord) this.setReg16(decoded.rmField, val);
      else this.setReg8(decoded.rmField, val);
      return;
    }
    const phys = physical8086Address(decoded.segVal, decoded.offset);
    if (isWord) this.memory.writeWord(phys, val);
    else this.memory.writeByte(phys, val);
  }

  private rmLabel(
    decoded: ReturnType<Emulator8086['decodeModRM']>,
    isWord: boolean
  ): string {
    if (decoded.isReg) {
      return isWord ? REG16_NAMES_8086[decoded.rmField] : REG8_NAMES_8086[decoded.rmField];
    }
    return decoded.label;
  }

  private execAluOp(opIdx: number, dst: number, src: number, isWord: boolean): { res: number; writeBack: boolean } {
    const f = this.state.flags;
    switch (opIdx) {
      case 0: { // ADD
        const r = isWord ? add16WithFlags8086(f, dst, src, 0) : add8WithFlags8086(f, dst, src, 0);
        this.state.flags = r.flags;
        return { res: r.result, writeBack: true };
      }
      case 1: { // OR
        const mask = isWord ? 0xffff : 0xff;
        const res = (dst | src) & mask;
        this.state.flags = updateSZP8086({ ...f, CF: false, OF: false, AF: false }, res, isWord);
        return { res, writeBack: true };
      }
      case 2: { // ADC
        const cin = f.CF ? 1 : 0;
        const r = isWord ? add16WithFlags8086(f, dst, src, cin) : add8WithFlags8086(f, dst, src, cin);
        this.state.flags = r.flags;
        return { res: r.result, writeBack: true };
      }
      case 3: { // SBB
        const bin = f.CF ? 1 : 0;
        const r = isWord ? sub16WithFlags8086(f, dst, src, bin) : sub8WithFlags8086(f, dst, src, bin);
        this.state.flags = r.flags;
        return { res: r.result, writeBack: true };
      }
      case 4: { // AND
        const mask = isWord ? 0xffff : 0xff;
        const res = (dst & src) & mask;
        this.state.flags = updateSZP8086({ ...f, CF: false, OF: false, AF: false }, res, isWord);
        return { res, writeBack: true };
      }
      case 5: { // SUB
        const r = isWord ? sub16WithFlags8086(f, dst, src, 0) : sub8WithFlags8086(f, dst, src, 0);
        this.state.flags = r.flags;
        return { res: r.result, writeBack: true };
      }
      case 6: { // XOR
        const mask = isWord ? 0xffff : 0xff;
        const res = (dst ^ src) & mask;
        this.state.flags = updateSZP8086({ ...f, CF: false, OF: false, AF: false }, res, isWord);
        return { res, writeBack: true };
      }
      case 7: { // CMP
        const r = isWord ? sub16WithFlags8086(f, dst, src, 0) : sub8WithFlags8086(f, dst, src, 0);
        this.state.flags = r.flags;
        return { res: dst, writeBack: false };
      }
      default:
        return { res: dst, writeBack: false };
    }
  }

  private execShiftRotate(opIdx: number, val: number, count: number, isWord: boolean): number {
    const bits = isWord ? 16 : 8;
    const mask = isWord ? 0xffff : 0xff;
    const signBit = isWord ? 0x8000 : 0x80;
    let res = val & mask;
    let cf = this.state.flags.CF;
    let of = this.state.flags.OF;
    const cnt = count & 0xff;
    if (cnt === 0) return res;

    for (let i = 0; i < cnt; i++) {
      switch (opIdx) {
        case 0: { // ROL
          const msb = (res & signBit) !== 0;
          res = ((res << 1) | (msb ? 1 : 0)) & mask;
          cf = msb;
          if (i === 0) of = ((res & signBit) !== 0) !== cf;
          break;
        }
        case 1: { // ROR
          const lsb = (res & 1) !== 0;
          res = ((res >>> 1) | (lsb ? signBit : 0)) & mask;
          cf = lsb;
          if (i === 0) of = ((res & signBit) !== 0) !== ((res & (signBit >> 1)) !== 0);
          break;
        }
        case 2: { // RCL
          const msb = (res & signBit) !== 0;
          res = ((res << 1) | (cf ? 1 : 0)) & mask;
          cf = msb;
          if (i === 0) of = ((res & signBit) !== 0) !== cf;
          break;
        }
        case 3: { // RCR
          const lsb = (res & 1) !== 0;
          res = ((res >>> 1) | (cf ? signBit : 0)) & mask;
          cf = lsb;
          if (i === 0) of = ((res & signBit) !== 0) !== ((res & (signBit >> 1)) !== 0);
          break;
        }
        case 4: { // SHL/SAL
          const msb = (res & signBit) !== 0;
          res = (res << 1) & mask;
          cf = msb;
          if (i === 0) of = ((res & signBit) !== 0) !== cf;
          break;
        }
        case 5: { // SHR
          const msb = (res & signBit) !== 0;
          cf = (res & 1) !== 0;
          res = (res >>> 1) & mask;
          if (i === 0) of = msb;
          break;
        }
        case 7: { // SAR
          const msb = (res & signBit) !== 0;
          cf = (res & 1) !== 0;
          res = ((res >>> 1) | (msb ? signBit : 0)) & mask;
          if (i === 0) of = false;
          break;
        }
        default:
          void bits;
      }
    }

    if (opIdx >= 4) {
      this.state.flags = updateSZP8086({ ...this.state.flags, CF: cf, OF: of }, res, isWord);
    } else {
      this.state.flags = { ...this.state.flags, CF: cf, OF: of };
    }
    return res;
  }

  private checkJcc(cc: number): boolean {
    const f = this.state.flags;
    switch (cc & 0x0f) {
      case 0x0: return f.OF;
      case 0x1: return !f.OF;
      case 0x2: return f.CF;
      case 0x3: return !f.CF;
      case 0x4: return f.ZF;
      case 0x5: return !f.ZF;
      case 0x6: return f.CF || f.ZF;
      case 0x7: return !f.CF && !f.ZF;
      case 0x8: return f.SF;
      case 0x9: return !f.SF;
      case 0xa: return f.PF;
      case 0xb: return !f.PF;
      case 0xc: return f.SF !== f.OF;
      case 0xd: return f.SF === f.OF;
      case 0xe: return f.ZF || f.SF !== f.OF;
      case 0xf: return !f.ZF && f.SF === f.OF;
      default: return false;
    }
  }

  public step(): StepResult8086 {
    if (this.state.halted) {
      return { executed: false, halted: true };
    }

    this.memory.clearLastWrites();
    const prev = this.cloneState();
    const ipBefore = this.state.IP;
    const csBefore = this.state.CS;
    const physBefore = physical8086Address(csBefore, ipBefore);

    const fetched: number[] = [];
    let segOverride: number | undefined;
    let repPrefix: 'REP' | 'REPNE' | undefined;

    // Decode up to 4 prefixes
    let opcode = this.fetchByte(fetched);
    for (let p = 0; p < 4; p++) {
      if (opcode === 0x26) { segOverride = 0; opcode = this.fetchByte(fetched); }
      else if (opcode === 0x2e) { segOverride = 1; opcode = this.fetchByte(fetched); }
      else if (opcode === 0x36) { segOverride = 2; opcode = this.fetchByte(fetched); }
      else if (opcode === 0x3e) { segOverride = 3; opcode = this.fetchByte(fetched); }
      else if (opcode === 0xf3) { repPrefix = 'REP'; opcode = this.fetchByte(fetched); }
      else if (opcode === 0xf2) { repPrefix = 'REPNE'; opcode = this.fetchByte(fetched); }
      else if (opcode === 0xf0) { opcode = this.fetchByte(fetched); } // LOCK
      else break;
    }

    let instrText = `DB ${formatHex(opcode, 2)}H`;
    let cycles = 4;
    let ioOutput: string | undefined;

    const fail = (msg: string): StepResult8086 => {
      this.state.IP = ipBefore;
      this.state.halted = true;
      return { executed: false, halted: true, error: msg };
    };

    const aluNames = ['ADD', 'OR', 'ADC', 'SBB', 'AND', 'SUB', 'XOR', 'CMP'];
    const condNames = ['JO', 'JNO', 'JC', 'JNC', 'JZ', 'JNZ', 'JBE', 'JA', 'JS', 'JNS', 'JP', 'JNP', 'JL', 'JGE', 'JLE', 'JG'];

    // 1. ALU r/m, r | r, r/m | AL/AX, imm (0x00..0x3F excluding 26,27,2E,2F,36,37,3E,3F)
    if (opcode <= 0x3f && (opcode & 0x07) <= 0x05) {
      const opIdx = (opcode >> 3) & 7;
      const sub = opcode & 0x07;
      const isWord = (opcode & 1) === 1;
      const opName = aluNames[opIdx];

      if (sub === 0 || sub === 1) {
        const modrm = this.fetchByte(fetched);
        const dec = this.decodeModRM(modrm, segOverride, fetched);
        const srcVal = isWord ? this.getReg16(dec.regField) : this.getReg8(dec.regField);
        const dstVal = this.readRM(dec, isWord);
        const { res, writeBack } = this.execAluOp(opIdx, dstVal, srcVal, isWord);
        if (writeBack) this.writeRM(dec, isWord, res);
        const srcName = isWord ? REG16_NAMES_8086[dec.regField] : REG8_NAMES_8086[dec.regField];
        instrText = `${opName} ${this.rmLabel(dec, isWord)}, ${srcName}`;
        cycles = dec.isReg ? 3 : 16;
      } else if (sub === 2 || sub === 3) {
        const modrm = this.fetchByte(fetched);
        const dec = this.decodeModRM(modrm, segOverride, fetched);
        const dstVal = isWord ? this.getReg16(dec.regField) : this.getReg8(dec.regField);
        const srcVal = this.readRM(dec, isWord);
        const { res, writeBack } = this.execAluOp(opIdx, dstVal, srcVal, isWord);
        if (writeBack) {
          if (isWord) this.setReg16(dec.regField, res);
          else this.setReg8(dec.regField, res);
        }
        const dstName = isWord ? REG16_NAMES_8086[dec.regField] : REG8_NAMES_8086[dec.regField];
        instrText = `${opName} ${dstName}, ${this.rmLabel(dec, isWord)}`;
        cycles = dec.isReg ? 3 : 9;
      } else {
        const imm = isWord ? this.fetchWord(fetched) : this.fetchByte(fetched);
        const acc = isWord ? this.state.AX : (this.state.AX & 0xff);
        const { res, writeBack } = this.execAluOp(opIdx, acc, imm, isWord);
        if (writeBack) {
          if (isWord) this.state.AX = res;
          else this.state.AX = (this.state.AX & 0xff00) | (res & 0xff);
        }
        instrText = `${opName} ${isWord ? 'AX' : 'AL'}, ${formatHex(imm, isWord ? 4 : 2)}H`;
        cycles = 4;
      }
    } else if ((opcode & 0xc7) === 0x06 && opcode <= 0x1f) {
      // PUSH sreg (06, 0E, 16, 1E)
      const sreg = (opcode >> 3) & 3;
      this.push16(this.getSReg(sreg));
      instrText = `PUSH ${SREG_NAMES_8086[sreg]}`;
      cycles = 10;
    } else if ((opcode & 0xc7) === 0x07 && opcode <= 0x1f && opcode !== 0x0f) {
      // POP sreg (07, 17, 1F)
      const sreg = (opcode >> 3) & 3;
      this.setSReg(sreg, this.pop16());
      instrText = `POP ${SREG_NAMES_8086[sreg]}`;
      cycles = 8;
    } else if (opcode >= 0x40 && opcode <= 0x4f) {
      // INC / DEC reg16
      const r = opcode & 7;
      const isDec = opcode >= 0x48;
      const prevCF = this.state.flags.CF;
      const oldVal = this.getReg16(r);
      const res = isDec
        ? sub16WithFlags8086(this.state.flags, oldVal, 1, 0)
        : add16WithFlags8086(this.state.flags, oldVal, 1, 0);
      this.setReg16(r, res.result);
      this.state.flags = { ...res.flags, CF: prevCF };
      instrText = `${isDec ? 'DEC' : 'INC'} ${REG16_NAMES_8086[r]}`;
      cycles = 2;
    } else if (opcode >= 0x50 && opcode <= 0x5f) {
      // PUSH / POP reg16
      const r = opcode & 7;
      if (opcode < 0x58) {
        this.push16(this.getReg16(r));
        instrText = `PUSH ${REG16_NAMES_8086[r]}`;
        cycles = 11;
      } else {
        this.setReg16(r, this.pop16());
        instrText = `POP ${REG16_NAMES_8086[r]}`;
        cycles = 8;
      }
    } else if (opcode >= 0x70 && opcode <= 0x7f) {
      // Jcc rel8
      const rel8 = s8(this.fetchByte(fetched));
      const target = (this.state.IP + rel8) & 0xffff;
      const cc = opcode & 0x0f;
      instrText = `${condNames[cc]} ${formatHex(target, 4)}H`;
      if (this.checkJcc(cc)) {
        this.state.IP = target;
        cycles = 16;
      } else {
        cycles = 4;
      }
    } else if (opcode >= 0x80 && opcode <= 0x83) {
      // Immediate Group 1: ALU r/m, imm
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const isWord = (opcode & 1) === 1;
      const imm = opcode === 0x81 ? this.fetchWord(fetched) : opcode === 0x83 ? (s8(this.fetchByte(fetched)) & 0xffff) : this.fetchByte(fetched);
      const dstVal = this.readRM(dec, isWord);
      const { res, writeBack } = this.execAluOp(dec.regField, dstVal, imm, isWord);
      if (writeBack) this.writeRM(dec, isWord, res);
      instrText = `${aluNames[dec.regField]} ${this.rmLabel(dec, isWord)}, ${formatHex(imm, isWord ? 4 : 2)}H`;
      cycles = dec.isReg ? 4 : 17;
    } else if (opcode === 0x84 || opcode === 0x85) {
      // TEST r/m, r
      const isWord = opcode === 0x85;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const v1 = this.readRM(dec, isWord);
      const v2 = isWord ? this.getReg16(dec.regField) : this.getReg8(dec.regField);
      const mask = isWord ? 0xffff : 0xff;
      this.state.flags = updateSZP8086({ ...this.state.flags, CF: false, OF: false, AF: false }, (v1 & v2) & mask, isWord);
      const rName = isWord ? REG16_NAMES_8086[dec.regField] : REG8_NAMES_8086[dec.regField];
      instrText = `TEST ${this.rmLabel(dec, isWord)}, ${rName}`;
      cycles = dec.isReg ? 3 : 9;
    } else if (opcode === 0x86 || opcode === 0x87) {
      // XCHG r/m, r
      const isWord = opcode === 0x87;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const vRm = this.readRM(dec, isWord);
      const vReg = isWord ? this.getReg16(dec.regField) : this.getReg8(dec.regField);
      this.writeRM(dec, isWord, vReg);
      if (isWord) this.setReg16(dec.regField, vRm);
      else this.setReg8(dec.regField, vRm);
      const rName = isWord ? REG16_NAMES_8086[dec.regField] : REG8_NAMES_8086[dec.regField];
      instrText = `XCHG ${this.rmLabel(dec, isWord)}, ${rName}`;
      cycles = dec.isReg ? 4 : 17;
    } else if (opcode >= 0x88 && opcode <= 0x8b) {
      // MOV r/m, r or MOV r, r/m
      const isWord = (opcode & 1) === 1;
      const toReg = (opcode & 2) !== 0;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const rName = isWord ? REG16_NAMES_8086[dec.regField] : REG8_NAMES_8086[dec.regField];
      if (toReg) {
        const val = this.readRM(dec, isWord);
        if (isWord) this.setReg16(dec.regField, val);
        else this.setReg8(dec.regField, val);
        instrText = `MOV ${rName}, ${this.rmLabel(dec, isWord)}`;
      } else {
        const val = isWord ? this.getReg16(dec.regField) : this.getReg8(dec.regField);
        this.writeRM(dec, isWord, val);
        instrText = `MOV ${this.rmLabel(dec, isWord)}, ${rName}`;
      }
      cycles = dec.isReg ? 2 : 9;
    } else if (opcode === 0x8c || opcode === 0x8e) {
      // MOV r/m16, sreg | MOV sreg, r/m16
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const sregIdx = dec.regField & 3;
      if (opcode === 0x8c) {
        this.writeRM(dec, true, this.getSReg(sregIdx));
        instrText = `MOV ${this.rmLabel(dec, true)}, ${SREG_NAMES_8086[sregIdx]}`;
      } else {
        this.setSReg(sregIdx, this.readRM(dec, true));
        instrText = `MOV ${SREG_NAMES_8086[sregIdx]}, ${this.rmLabel(dec, true)}`;
      }
      cycles = 2;
    } else if (opcode === 0x8d) {
      // LEA reg16, mem
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      if (dec.isReg) return fail('LEA source operand must be a memory operand.');
      this.setReg16(dec.regField, dec.offset);
      instrText = `LEA ${REG16_NAMES_8086[dec.regField]}, ${dec.label}`;
      cycles = 2;
    } else if (opcode === 0x8f) {
      // POP r/m16
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      this.writeRM(dec, true, this.pop16());
      instrText = `POP ${this.rmLabel(dec, true)}`;
      cycles = 17;
    } else if (opcode === 0x90) {
      instrText = 'NOP';
      cycles = 3;
    } else if (opcode >= 0x91 && opcode <= 0x97) {
      // XCHG AX, reg16
      const r = opcode & 7;
      const tmp = this.state.AX;
      this.state.AX = this.getReg16(r);
      this.setReg16(r, tmp);
      instrText = `XCHG AX, ${REG16_NAMES_8086[r]}`;
      cycles = 3;
    } else if (opcode >= 0xa0 && opcode <= 0xa3) {
      // MOV AL/AX, [disp16] | MOV [disp16], AL/AX
      const isWord = (opcode & 1) === 1;
      const addr = this.fetchWord(fetched);
      const seg = segOverride !== undefined ? this.getSReg(segOverride) : this.state.DS;
      const phys = physical8086Address(seg, addr);
      if (opcode <= 0xa1) {
        if (isWord) this.state.AX = this.memory.readWord(phys);
        else this.state.AX = (this.state.AX & 0xff00) | this.memory.readByte(phys);
        instrText = `MOV ${isWord ? 'AX' : 'AL'}, [${formatHex(addr, 4)}H]`;
      } else {
        if (isWord) this.memory.writeWord(phys, this.state.AX);
        else this.memory.writeByte(phys, this.state.AX & 0xff);
        instrText = `MOV [${formatHex(addr, 4)}H], ${isWord ? 'AX' : 'AL'}`;
      }
      cycles = 10;
    } else if (opcode >= 0xa4 && opcode <= 0xaf && opcode !== 0xa8 && opcode !== 0xa9) {
      // String instructions
      const isWord = (opcode & 1) === 1;
      const stepDelta = (this.state.flags.DF ? -1 : 1) * (isWord ? 2 : 1);
      const srcSeg = segOverride !== undefined ? this.getSReg(segOverride) : this.state.DS;
      const count = repPrefix ? this.state.CX : 1;

      const opKind = opcode & 0xfe;
      const names: Record<number, string> = {
        0xa4: isWord ? 'MOVSW' : 'MOVSB',
        0xa6: isWord ? 'CMPSW' : 'CMPSB',
        0xaa: isWord ? 'STOSW' : 'STOSB',
        0xac: isWord ? 'LODSW' : 'LODSB',
        0xae: isWord ? 'SCASW' : 'SCASB',
      };
      instrText = (repPrefix ? `${repPrefix} ` : '') + names[opKind];

      for (let i = 0; i < count; i++) {
        if (repPrefix && this.state.CX === 0) break;
        const srcPhys = physical8086Address(srcSeg, this.state.SI);
        const dstPhys = physical8086Address(this.state.ES, this.state.DI);

        if (opKind === 0xa4) { // MOVS
          const v = isWord ? this.memory.readWord(srcPhys) : this.memory.readByte(srcPhys);
          if (isWord) this.memory.writeWord(dstPhys, v);
          else this.memory.writeByte(dstPhys, v);
          this.state.SI = (this.state.SI + stepDelta) & 0xffff;
          this.state.DI = (this.state.DI + stepDelta) & 0xffff;
        } else if (opKind === 0xaa) { // STOS
          const v = isWord ? this.state.AX : (this.state.AX & 0xff);
          if (isWord) this.memory.writeWord(dstPhys, v);
          else this.memory.writeByte(dstPhys, v);
          this.state.DI = (this.state.DI + stepDelta) & 0xffff;
        } else if (opKind === 0xac) { // LODS
          if (isWord) this.state.AX = this.memory.readWord(srcPhys);
          else this.state.AX = (this.state.AX & 0xff00) | this.memory.readByte(srcPhys);
          this.state.SI = (this.state.SI + stepDelta) & 0xffff;
        } else if (opKind === 0xa6) { // CMPS
          const v1 = isWord ? this.memory.readWord(srcPhys) : this.memory.readByte(srcPhys);
          const v2 = isWord ? this.memory.readWord(dstPhys) : this.memory.readByte(dstPhys);
          this.execAluOp(7, v1, v2, isWord);
          this.state.SI = (this.state.SI + stepDelta) & 0xffff;
          this.state.DI = (this.state.DI + stepDelta) & 0xffff;
        } else if (opKind === 0xae) { // SCAS
          const v1 = isWord ? this.state.AX : (this.state.AX & 0xff);
          const v2 = isWord ? this.memory.readWord(dstPhys) : this.memory.readByte(dstPhys);
          this.execAluOp(7, v1, v2, isWord);
          this.state.DI = (this.state.DI + stepDelta) & 0xffff;
        }

        if (repPrefix) {
          this.state.CX = (this.state.CX - 1) & 0xffff;
          if (opKind === 0xa6 || opKind === 0xae) {
            if (repPrefix === 'REP' && !this.state.flags.ZF) break;
            if (repPrefix === 'REPNE' && this.state.flags.ZF) break;
          }
        }
      }
      cycles = repPrefix ? 9 + 17 * count : 15;
    } else if (opcode === 0xa8 || opcode === 0xa9) {
      // TEST AL/AX, imm
      const isWord = opcode === 0xa9;
      const imm = isWord ? this.fetchWord(fetched) : this.fetchByte(fetched);
      const acc = isWord ? this.state.AX : (this.state.AX & 0xff);
      this.state.flags = updateSZP8086({ ...this.state.flags, CF: false, OF: false, AF: false }, acc & imm, isWord);
      instrText = `TEST ${isWord ? 'AX' : 'AL'}, ${formatHex(imm, isWord ? 4 : 2)}H`;
      cycles = 4;
    } else if (opcode >= 0xb0 && opcode <= 0xbf) {
      // MOV reg, imm
      if (opcode < 0xb8) {
        const r = opcode & 7;
        const imm = this.fetchByte(fetched);
        this.setReg8(r, imm);
        instrText = `MOV ${REG8_NAMES_8086[r]}, ${formatHex(imm, 2)}H`;
      } else {
        const r = opcode & 7;
        const imm = this.fetchWord(fetched);
        this.setReg16(r, imm);
        instrText = `MOV ${REG16_NAMES_8086[r]}, ${formatHex(imm, 4)}H`;
      }
      cycles = 4;
    } else if (opcode === 0xc6 || opcode === 0xc7) {
      // MOV r/m, imm
      const isWord = opcode === 0xc7;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const imm = isWord ? this.fetchWord(fetched) : this.fetchByte(fetched);
      this.writeRM(dec, isWord, imm);
      instrText = `MOV ${this.rmLabel(dec, isWord)}, ${formatHex(imm, isWord ? 4 : 2)}H`;
      cycles = 10;
    } else if (opcode >= 0xd0 && opcode <= 0xd3) {
      // Shift / Rotate
      const isWord = (opcode & 1) === 1;
      const useCL = (opcode & 2) !== 0;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const shiftNames = ['ROL', 'ROR', 'RCL', 'RCR', 'SHL', 'SHR', 'SAL', 'SAR'];
      const count = useCL ? (this.state.CX & 0xff) : 1;
      const val = this.readRM(dec, isWord);
      const res = this.execShiftRotate(dec.regField, val, count, isWord);
      this.writeRM(dec, isWord, res);
      instrText = `${shiftNames[dec.regField]} ${this.rmLabel(dec, isWord)}, ${useCL ? 'CL' : '1'}`;
      cycles = 2 + count * 4;
    } else if (opcode === 0xf6 || opcode === 0xf7) {
      // Group 3: TEST, NOT, NEG, MUL, IMUL, DIV, IDIV
      const isWord = opcode === 0xf7;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const val = this.readRM(dec, isWord);
      const targetName = this.rmLabel(dec, isWord);

      switch (dec.regField) {
        case 0: { // TEST r/m, imm
          const imm = isWord ? this.fetchWord(fetched) : this.fetchByte(fetched);
          this.state.flags = updateSZP8086({ ...this.state.flags, CF: false, OF: false, AF: false }, val & imm, isWord);
          instrText = `TEST ${targetName}, ${formatHex(imm, isWord ? 4 : 2)}H`;
          break;
        }
        case 2: { // NOT
          const mask = isWord ? 0xffff : 0xff;
          this.writeRM(dec, isWord, (~val) & mask);
          instrText = `NOT ${targetName}`;
          break;
        }
        case 3: { // NEG
          const r = isWord ? sub16WithFlags8086(this.state.flags, 0, val, 0) : sub8WithFlags8086(this.state.flags, 0, val, 0);
          this.writeRM(dec, isWord, r.result);
          this.state.flags = { ...r.flags, CF: val !== 0 };
          instrText = `NEG ${targetName}`;
          break;
        }
        case 4: { // MUL
          if (!isWord) {
            const al = this.state.AX & 0xff;
            const prod = al * (val & 0xff);
            this.state.AX = prod & 0xffff;
            const highZero = (this.state.AX >> 8) === 0;
            this.state.flags.CF = !highZero;
            this.state.flags.OF = !highZero;
          } else {
            const prod = this.state.AX * (val & 0xffff);
            this.state.AX = prod & 0xffff;
            this.state.DX = (prod >>> 16) & 0xffff;
            const highZero = this.state.DX === 0;
            this.state.flags.CF = !highZero;
            this.state.flags.OF = !highZero;
          }
          instrText = `MUL ${targetName}`;
          cycles = 70;
          break;
        }
        case 5: { // IMUL
          if (!isWord) {
            const prod = s8(this.state.AX & 0xff) * s8(val);
            this.state.AX = prod & 0xffff;
            const fits8 = prod >= -128 && prod <= 127;
            this.state.flags.CF = !fits8;
            this.state.flags.OF = !fits8;
          } else {
            const prod = s16(this.state.AX) * s16(val);
            this.state.AX = prod & 0xffff;
            this.state.DX = (prod >> 16) & 0xffff;
            const fits16 = prod >= -32768 && prod <= 32767;
            this.state.flags.CF = !fits16;
            this.state.flags.OF = !fits16;
          }
          instrText = `IMUL ${targetName}`;
          cycles = 80;
          break;
        }
        case 6: { // DIV
          if (!isWord) {
            const divisor = val & 0xff;
            if (divisor === 0) return fail('Division by zero (INT 0) on 8-bit DIV.');
            const quot = Math.floor(this.state.AX / divisor);
            const rem = this.state.AX % divisor;
            if (quot > 0xff) return fail(`Divide overflow on 8-bit DIV (quotient ${quot} > 255).`);
            this.state.AX = ((rem & 0xff) << 8) | (quot & 0xff);
          } else {
            const divisor = val & 0xffff;
            if (divisor === 0) return fail('Division by zero (INT 0) on 16-bit DIV.');
            const dividend = ((this.state.DX & 0xffff) * 0x10000) + (this.state.AX & 0xffff);
            const quot = Math.floor(dividend / divisor);
            const rem = dividend % divisor;
            if (quot > 0xffff) return fail(`Divide overflow on 16-bit DIV (quotient ${quot} > 65535).`);
            this.state.AX = quot & 0xffff;
            this.state.DX = rem & 0xffff;
          }
          instrText = `DIV ${targetName}`;
          cycles = 80;
          break;
        }
        case 7: { // IDIV
          if (!isWord) {
            const divisor = s8(val);
            if (divisor === 0) return fail('Division by zero (INT 0) on 8-bit IDIV.');
            const dividend = s16(this.state.AX);
            const quot = Math.trunc(dividend / divisor);
            const rem = dividend % divisor;
            if (quot < -128 || quot > 127) return fail(`Divide overflow on 8-bit IDIV (quotient ${quot}).`);
            this.state.AX = ((rem & 0xff) << 8) | (quot & 0xff);
          } else {
            const divisor = s16(val);
            if (divisor === 0) return fail('Division by zero (INT 0) on 16-bit IDIV.');
            const dividend = (s16(this.state.DX) * 0x10000) + (this.state.AX & 0xffff);
            const quot = Math.trunc(dividend / divisor);
            const rem = dividend % divisor;
            if (quot < -32768 || quot > 32767) return fail(`Divide overflow on 16-bit IDIV (quotient ${quot}).`);
            this.state.AX = quot & 0xffff;
            this.state.DX = rem & 0xffff;
          }
          instrText = `IDIV ${targetName}`;
          cycles = 100;
          break;
        }
        default:
          return fail(`Unsupported Group 3 ModR/M reg=${dec.regField} at ${formatHex(csBefore, 4)}:${formatHex(ipBefore, 4)}.`);
      }
    } else if (opcode === 0xfe || opcode === 0xff) {
      // Group 4/5: INC, DEC, CALL, JMP, PUSH
      const isWord = opcode === 0xff;
      const modrm = this.fetchByte(fetched);
      const dec = this.decodeModRM(modrm, segOverride, fetched);
      const targetName = this.rmLabel(dec, isWord);
      if (dec.regField === 0 || dec.regField === 1) {
        const isDec = dec.regField === 1;
        const prevCF = this.state.flags.CF;
        const oldVal = this.readRM(dec, isWord);
        const r = isWord
          ? (isDec ? sub16WithFlags8086(this.state.flags, oldVal, 1, 0) : add16WithFlags8086(this.state.flags, oldVal, 1, 0))
          : (isDec ? sub8WithFlags8086(this.state.flags, oldVal, 1, 0) : add8WithFlags8086(this.state.flags, oldVal, 1, 0));
        this.writeRM(dec, isWord, r.result);
        this.state.flags = { ...r.flags, CF: prevCF };
        instrText = `${isDec ? 'DEC' : 'INC'} ${targetName}`;
      } else if (isWord && dec.regField === 2) {
        const target = this.readRM(dec, true);
        this.push16(this.state.IP);
        this.state.IP = target;
        instrText = `CALL ${targetName}`;
      } else if (isWord && dec.regField === 3) {
        if (dec.isReg) return fail('FAR CALL indirect requires memory operand.');
        const phys = physical8086Address(dec.segVal, dec.offset);
        const newIp = this.memory.readWord(phys);
        const newCs = this.memory.readWord(phys + 2);
        this.push16(this.state.CS);
        this.push16(this.state.IP);
        this.state.CS = newCs;
        this.state.IP = newIp;
        instrText = `CALL FAR ${targetName}`;
      } else if (isWord && dec.regField === 4) {
        const target = this.readRM(dec, true);
        this.state.IP = target;
        instrText = `JMP ${targetName}`;
      } else if (isWord && dec.regField === 5) {
        if (dec.isReg) return fail('FAR JMP indirect requires memory operand.');
        const phys = physical8086Address(dec.segVal, dec.offset);
        const newIp = this.memory.readWord(phys);
        const newCs = this.memory.readWord(phys + 2);
        this.state.CS = newCs;
        this.state.IP = newIp;
        instrText = `JMP FAR ${targetName}`;
      } else if (isWord && dec.regField === 6) {
        this.push16(this.readRM(dec, true));
        instrText = `PUSH ${targetName}`;
      } else {
        return fail(`Unsupported opcode 0x${formatHex(opcode, 2)} /${dec.regField}.`);
      }
    } else {
      switch (opcode) {
        case 0xf4: // HLT
          this.state.halted = true;
          instrText = 'HLT';
          cycles = 2;
          break;
        case 0x98: // CBW
          this.state.AX = ((this.state.AX & 0x80) !== 0 ? 0xff00 : 0x0000) | (this.state.AX & 0xff);
          instrText = 'CBW';
          cycles = 2;
          break;
        case 0x99: // CWD
          this.state.DX = (this.state.AX & 0x8000) !== 0 ? 0xffff : 0x0000;
          instrText = 'CWD';
          cycles = 5;
          break;
        case 0x9c: // PUSHF
          this.push16(packFlags8086(this.state.flags));
          instrText = 'PUSHF';
          cycles = 10;
          break;
        case 0x9d: // POPF
          this.state.flags = unpackFlags8086(this.pop16());
          instrText = 'POPF';
          cycles = 8;
          break;
        case 0x9e: { // SAHF
          const ah = (this.state.AX >> 8) & 0xff;
          this.state.flags = {
            ...this.state.flags,
            CF: (ah & 0x01) !== 0,
            PF: (ah & 0x04) !== 0,
            AF: (ah & 0x10) !== 0,
            ZF: (ah & 0x40) !== 0,
            SF: (ah & 0x80) !== 0,
          };
          instrText = 'SAHF';
          cycles = 4;
          break;
        }
        case 0x9f: { // LAHF
          const f = this.state.flags;
          let ah = 0x02;
          if (f.CF) ah |= 0x01;
          if (f.PF) ah |= 0x04;
          if (f.AF) ah |= 0x10;
          if (f.ZF) ah |= 0x40;
          if (f.SF) ah |= 0x80;
          this.state.AX = (ah << 8) | (this.state.AX & 0xff);
          instrText = 'LAHF';
          cycles = 4;
          break;
        }
        case 0xd7: { // XLAT
          const seg = segOverride !== undefined ? this.getSReg(segOverride) : this.state.DS;
          const addr = physical8086Address(seg, (this.state.BX + (this.state.AX & 0xff)) & 0xffff);
          this.state.AX = (this.state.AX & 0xff00) | this.memory.readByte(addr);
          instrText = 'XLAT';
          cycles = 11;
          break;
        }
        case 0x27: { // DAA
          let al = this.state.AX & 0xff;
          const oldAl = al;
          const oldCf = this.state.flags.CF;
          let af = false;
          let cf = false;
          if ((al & 0x0f) > 9 || this.state.flags.AF) {
            al = (al + 6) & 0xff;
            af = true;
          }
          if (oldAl > 0x99 || oldCf) {
            al = (al + 0x60) & 0xff;
            cf = true;
          }
          this.state.AX = (this.state.AX & 0xff00) | al;
          this.state.flags = updateSZP8086({ ...this.state.flags, AF: af, CF: cf }, al, false);
          instrText = 'DAA';
          break;
        }
        case 0x2f: { // DAS
          let al = this.state.AX & 0xff;
          const oldAl = al;
          const oldCf = this.state.flags.CF;
          let af = false;
          let cf = false;
          if ((al & 0x0f) > 9 || this.state.flags.AF) {
            al = (al - 6) & 0xff;
            af = true;
          }
          if (oldAl > 0x99 || oldCf) {
            al = (al - 0x60) & 0xff;
            cf = true;
          }
          this.state.AX = (this.state.AX & 0xff00) | al;
          this.state.flags = updateSZP8086({ ...this.state.flags, AF: af, CF: cf }, al, false);
          instrText = 'DAS';
          break;
        }
        case 0x37: { // AAA
          let al = this.state.AX & 0xff;
          let ah = (this.state.AX >> 8) & 0xff;
          if ((al & 0x0f) > 9 || this.state.flags.AF) {
            al = (al + 6) & 0x0f;
            ah = (ah + 1) & 0xff;
            this.state.flags.AF = true;
            this.state.flags.CF = true;
          } else {
            al &= 0x0f;
            this.state.flags.AF = false;
            this.state.flags.CF = false;
          }
          this.state.AX = (ah << 8) | al;
          instrText = 'AAA';
          break;
        }
        case 0x3f: { // AAS
          let al = this.state.AX & 0xff;
          let ah = (this.state.AX >> 8) & 0xff;
          if ((al & 0x0f) > 9 || this.state.flags.AF) {
            al = (al - 6) & 0x0f;
            ah = (ah - 1) & 0xff;
            this.state.flags.AF = true;
            this.state.flags.CF = true;
          } else {
            al &= 0x0f;
            this.state.flags.AF = false;
            this.state.flags.CF = false;
          }
          this.state.AX = (ah << 8) | al;
          instrText = 'AAS';
          break;
        }
        case 0xd4: { // AAM
          const base = this.fetchByte(fetched) || 10;
          const al = this.state.AX & 0xff;
          const ah = Math.floor(al / base) & 0xff;
          const newAl = (al % base) & 0xff;
          this.state.AX = (ah << 8) | newAl;
          this.state.flags = updateSZP8086(this.state.flags, newAl, false);
          instrText = 'AAM';
          break;
        }
        case 0xd5: { // AAD
          const base = this.fetchByte(fetched) || 10;
          const al = this.state.AX & 0xff;
          const ah = (this.state.AX >> 8) & 0xff;
          const newAl = (al + ah * base) & 0xff;
          this.state.AX = newAl;
          this.state.flags = updateSZP8086(this.state.flags, newAl, false);
          instrText = 'AAD';
          break;
        }
        case 0xf5: this.state.flags.CF = !this.state.flags.CF; instrText = 'CMC'; break;
        case 0xf8: this.state.flags.CF = false; instrText = 'CLC'; break;
        case 0xf9: this.state.flags.CF = true; instrText = 'STC'; break;
        case 0xfa: this.state.flags.IF = false; instrText = 'CLI'; break;
        case 0xfb: this.state.flags.IF = true; instrText = 'STI'; break;
        case 0xfc: this.state.flags.DF = false; instrText = 'CLD'; break;
        case 0xfd: this.state.flags.DF = true; instrText = 'STD'; break;

        case 0xe0: // LOOPNE
        case 0xe1: // LOOPE
        case 0xe2: { // LOOP
          const rel8 = s8(this.fetchByte(fetched));
          const target = (this.state.IP + rel8) & 0xffff;
          this.state.CX = (this.state.CX - 1) & 0xffff;
          const take =
            opcode === 0xe2
              ? this.state.CX !== 0
              : opcode === 0xe1
              ? this.state.CX !== 0 && this.state.flags.ZF
              : this.state.CX !== 0 && !this.state.flags.ZF;
          instrText = `${opcode === 0xe2 ? 'LOOP' : opcode === 0xe1 ? 'LOOPE' : 'LOOPNE'} ${formatHex(target, 4)}H`;
          if (take) this.state.IP = target;
          cycles = take ? 17 : 5;
          break;
        }
        case 0xe3: { // JCXZ
          const rel8 = s8(this.fetchByte(fetched));
          const target = (this.state.IP + rel8) & 0xffff;
          instrText = `JCXZ ${formatHex(target, 4)}H`;
          if (this.state.CX === 0) this.state.IP = target;
          cycles = this.state.CX === 0 ? 18 : 6;
          break;
        }
        case 0xeb: { // JMP rel8
          const rel8 = s8(this.fetchByte(fetched));
          const target = (this.state.IP + rel8) & 0xffff;
          this.state.IP = target;
          instrText = `JMP ${formatHex(target, 4)}H`;
          cycles = 15;
          break;
        }
        case 0xe9: { // JMP rel16
          const rel16 = s16(this.fetchWord(fetched));
          const target = (this.state.IP + rel16) & 0xffff;
          this.state.IP = target;
          instrText = `JMP ${formatHex(target, 4)}H`;
          cycles = 15;
          break;
        }
        case 0xe8: { // CALL rel16
          const rel16 = s16(this.fetchWord(fetched));
          const target = (this.state.IP + rel16) & 0xffff;
          this.push16(this.state.IP);
          this.state.IP = target;
          instrText = `CALL ${formatHex(target, 4)}H`;
          cycles = 19;
          break;
        }
        case 0xc3: // RET
          this.state.IP = this.pop16();
          instrText = 'RET';
          cycles = 8;
          break;
        case 0xc2: { // RET imm16
          const popBytes = this.fetchWord(fetched);
          this.state.IP = this.pop16();
          this.state.SP = (this.state.SP + popBytes) & 0xffff;
          instrText = `RET ${formatHex(popBytes, 4)}H`;
          cycles = 12;
          break;
        }
        case 0xcb: // RETF
          this.state.IP = this.pop16();
          this.state.CS = this.pop16();
          instrText = 'RETF';
          cycles = 18;
          break;
        case 0xca: { // RETF imm16
          const popBytes = this.fetchWord(fetched);
          this.state.IP = this.pop16();
          this.state.CS = this.pop16();
          this.state.SP = (this.state.SP + popBytes) & 0xffff;
          instrText = `RETF ${formatHex(popBytes, 4)}H`;
          cycles = 17;
          break;
        }
        case 0xcf: // IRET
          this.state.IP = this.pop16();
          this.state.CS = this.pop16();
          this.state.flags = unpackFlags8086(this.pop16());
          instrText = 'IRET';
          cycles = 24;
          break;
        case 0x9a: { // CALL FAR ptr16:16
          const newIp = this.fetchWord(fetched);
          const newCs = this.fetchWord(fetched);
          this.push16(this.state.CS);
          this.push16(this.state.IP);
          this.state.CS = newCs;
          this.state.IP = newIp;
          instrText = `CALL ${formatHex(newCs, 4)}:${formatHex(newIp, 4)}`;
          cycles = 28;
          break;
        }
        case 0xea: { // JMP FAR ptr16:16
          const newIp = this.fetchWord(fetched);
          const newCs = this.fetchWord(fetched);
          this.state.CS = newCs;
          this.state.IP = newIp;
          instrText = `JMP ${formatHex(newCs, 4)}:${formatHex(newIp, 4)}`;
          cycles = 15;
          break;
        }
        case 0x9b: // WAIT
          instrText = 'WAIT';
          cycles = 4;
          break;
        case 0xce: // INTO
          instrText = 'INTO';
          if (this.state.flags.OF) {
            ioOutput = 'INTO triggered (OF=1).';
          }
          cycles = this.state.flags.OF ? 53 : 4;
          break;
        case 0xc4:
        case 0xc5: { // LES / LDS reg16, mem
          const modrm = this.fetchByte(fetched);
          const dec = this.decodeModRM(modrm, segOverride, fetched);
          if (dec.isReg) return fail(`${opcode === 0xc5 ? 'LDS' : 'LES'} requires memory operand.`);
          const phys = physical8086Address(dec.segVal, dec.offset);
          const offVal = this.memory.readWord(phys);
          const segVal = this.memory.readWord(phys + 2);
          this.setReg16(dec.regField, offVal);
          if (opcode === 0xc5) this.state.DS = segVal;
          else this.state.ES = segVal;
          instrText = `${opcode === 0xc5 ? 'LDS' : 'LES'} ${REG16_NAMES_8086[dec.regField]}, ${dec.label}`;
          cycles = 16;
          break;
        }
        case 0xe4:
        case 0xe5: { // IN AL/AX, imm8
          const port = this.fetchByte(fetched);
          const isWord = opcode === 0xe5;
          if (isWord) {
            this.state.AX = this.ports[port] | (this.ports[(port + 1) & 0xffff] << 8);
          } else {
            this.state.AX = (this.state.AX & 0xff00) | this.ports[port];
          }
          instrText = `IN ${isWord ? 'AX' : 'AL'}, ${formatHex(port, 2)}H`;
          cycles = 10;
          break;
        }
        case 0xe6:
        case 0xe7: { // OUT imm8, AL/AX
          const port = this.fetchByte(fetched);
          const isWord = opcode === 0xe7;
          if (isWord) {
            this.ports[port] = this.state.AX & 0xff;
            this.ports[(port + 1) & 0xffff] = (this.state.AX >> 8) & 0xff;
            ioOutput = `OUT [${formatHex(port, 2)}H] <- ${formatHex(this.state.AX, 4)}H`;
          } else {
            this.ports[port] = this.state.AX & 0xff;
            ioOutput = `OUT [${formatHex(port, 2)}H] <- ${formatHex(this.state.AX & 0xff, 2)}H`;
          }
          instrText = `OUT ${formatHex(port, 2)}H, ${isWord ? 'AX' : 'AL'}`;
          cycles = 10;
          break;
        }
        case 0xec:
        case 0xed: { // IN AL/AX, DX
          const port = this.state.DX;
          const isWord = opcode === 0xed;
          if (isWord) {
            this.state.AX = this.ports[port] | (this.ports[(port + 1) & 0xffff] << 8);
          } else {
            this.state.AX = (this.state.AX & 0xff00) | this.ports[port];
          }
          instrText = `IN ${isWord ? 'AX' : 'AL'}, DX`;
          cycles = 8;
          break;
        }
        case 0xee:
        case 0xef: { // OUT DX, AL/AX
          const port = this.state.DX;
          const isWord = opcode === 0xef;
          if (isWord) {
            this.ports[port] = this.state.AX & 0xff;
            this.ports[(port + 1) & 0xffff] = (this.state.AX >> 8) & 0xff;
            ioOutput = `OUT [DX=${formatHex(port, 4)}H] <- ${formatHex(this.state.AX, 4)}H`;
          } else {
            this.ports[port] = this.state.AX & 0xff;
            ioOutput = `OUT [DX=${formatHex(port, 4)}H] <- ${formatHex(this.state.AX & 0xff, 2)}H`;
          }
          instrText = `OUT DX, ${isWord ? 'AX' : 'AL'}`;
          cycles = 8;
          break;
        }
        case 0xcc: // INT 3
          this.state.halted = true;
          instrText = 'INT 3';
          ioOutput = 'Software breakpoint INT 3 triggered.';
          cycles = 52;
          break;
        case 0xcd: { // INT imm8
          const vec = this.fetchByte(fetched);
          instrText = `INT ${formatHex(vec, 2)}H`;
          if (vec === 0x21) {
            const ah = (this.state.AX >> 8) & 0xff;
            if (ah === 0x02) {
              const ch = String.fromCharCode(this.state.DX & 0xff);
              ioOutput = ch;
            } else if (ah === 0x09) {
              let addr = physical8086Address(this.state.DS, this.state.DX);
              let str = '';
              for (let i = 0; i < 1024; i++) {
                const b = this.memory.readByte(addr + i);
                if (b === 0x24) break; // '$'
                str += String.fromCharCode(b);
              }
              ioOutput = str;
            } else if (ah === 0x4c) {
              this.state.halted = true;
              ioOutput = `Program exited with code ${formatHex(this.state.AX & 0xff, 2)}H.`;
            }
          } else if (vec === 0x20) {
            this.state.halted = true;
            ioOutput = 'Program terminated via INT 20H.';
          } else if (vec === 0x03) {
            this.state.halted = true;
            ioOutput = 'Software breakpoint INT 03H triggered.';
          }
          cycles = 51;
          break;
        }
        default:
          return fail(
            `Invalid or unimplemented 8086 opcode 0x${formatHex(opcode, 2)} at ${formatHex(csBefore, 4)}:${formatHex(ipBefore, 4)}H.`
          );
      }
    }

    this.state.cycles += cycles;
    this.state.instructionsExecuted += 1;

    const changedRegisters: string[] = [];
    (['AX', 'BX', 'CX', 'DX', 'SP', 'BP', 'SI', 'DI', 'IP', 'CS', 'DS', 'ES', 'SS'] as const).forEach(
      (reg) => {
        if (this.state[reg] !== prev[reg]) changedRegisters.push(reg);
      }
    );

    const changedFlags: string[] = [];
    (['CF', 'PF', 'AF', 'ZF', 'SF', 'TF', 'IF', 'DF', 'OF'] as (keyof Flags8086)[]).forEach(
      (fl) => {
        if (this.state.flags[fl] !== prev.flags[fl]) changedFlags.push(fl);
      }
    );

    return {
      executed: true,
      halted: this.state.halted,
      ioOutput,
      historyEntry: {
        step: this.state.instructionsExecuted,
        address: physBefore,
        addressFormatted: `${formatHex(csBefore, 4)}:${formatHex(ipBefore, 4)}`,
        instruction: instrText,
        bytesHex: fetched.map((b) => formatHex(b, 2)).join(' '),
        changedRegisters,
        changedFlags,
      },
    };
  }
}
