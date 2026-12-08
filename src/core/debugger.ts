import type {
  AssemblyResult,
  Cpu8085State,
  Cpu8086State,
  ExecutionHistoryEntry,
  ProcessorType,
} from '../types/cpu';
import { assemble8085 } from './asm8085/assembler8085';
import { assemble8086 } from './asm8086/assembler8086';
import { formatHex, MemoryManager, physical8086Address } from './memory';
import { Emulator8085 } from './sim8085/emulator8085';
import { Emulator8086 } from './sim8086/emulator8086';

export interface RunStepOutcome {
  stepped: boolean;
  halted: boolean;
  hitBreakpoint: boolean;
  error?: string;
  ioOutput?: string;
  historyEntry?: ExecutionHistoryEntry;
}

export interface StackEntry {
  address: number;
  addressLabel: string;
  offsetFromSp: number;
  wordValue: number;
  lowByte: number;
  highByte: number;
  isTop: boolean;
}

export interface StepOverOutcome {
  stepsExecuted: number;
  halted: boolean;
  hitBreakpointAtLine: number | null;
  error?: string;
  outputs: string[];
  lastEntry?: ExecutionHistoryEntry;
}

export class DebuggerSession {
  public processor: ProcessorType;
  public readonly mem8085: MemoryManager;
  public readonly mem8086: MemoryManager;
  public readonly cpu8085: Emulator8085;
  public readonly cpu8086: Emulator8086;
  public lastAssembly: AssemblyResult | null = null;
  public history: ExecutionHistoryEntry[] = [];
  public breakpoints: Set<number> = new Set(); // source line numbers (1-indexed)

  constructor(processor: ProcessorType = '8085') {
    this.processor = processor;
    this.mem8085 = new MemoryManager(0x10000);
    this.mem8086 = new MemoryManager(0x100000);
    this.cpu8085 = new Emulator8085(this.mem8085, 0x2000);
    this.cpu8086 = new Emulator8086(this.mem8086, 0x0100, 0x0700);
  }

  public compile(source: string, processor: ProcessorType = this.processor): AssemblyResult {
    this.processor = processor;
    const result =
      processor === '8085'
        ? assemble8085(source, 0x2000)
        : assemble8086(source, 0x0100, 0x0700);

    this.lastAssembly = result;
    this.history = [];

    if (result.success) {
      if (processor === '8085') {
        this.mem8085.loadProgram(result.entries, true);
        this.cpu8085.reset(result.startAddress);
      } else {
        this.mem8086.loadProgram(result.entries, true);
        this.cpu8086.reset(result.startAddress, result.codeSegment ?? 0x0700);
      }
    }
    return result;
  }

  public reset(): void {
    this.history = [];
    if (!this.lastAssembly || !this.lastAssembly.success) {
      if (this.processor === '8085') {
        this.mem8085.clear();
        this.cpu8085.reset(0x2000);
      } else {
        this.mem8086.clear();
        this.cpu8086.reset(0x0100, 0x0700);
      }
      return;
    }

    if (this.processor === '8085') {
      this.mem8085.loadProgram(this.lastAssembly.entries, true);
      this.cpu8085.reset(this.lastAssembly.startAddress);
    } else {
      this.mem8086.loadProgram(this.lastAssembly.entries, true);
      this.cpu8086.reset(this.lastAssembly.startAddress, this.lastAssembly.codeSegment ?? 0x0700);
    }
  }

  public getCurrentAddress(): number {
    if (this.processor === '8085') {
      return this.cpu8085.state.PC;
    }
    return physical8086Address(this.cpu8086.state.CS, this.cpu8086.state.IP);
  }

  public getCurrentSourceLine(): number | null {
    if (!this.lastAssembly) return null;
    const addr = this.getCurrentAddress();
    return this.lastAssembly.addressToLine[addr] ?? null;
  }

  public isHalted(): boolean {
    return this.processor === '8085'
      ? this.cpu8085.state.halted
      : this.cpu8086.state.halted;
  }

  private getCurrentSp(): number {
    return this.processor === '8085' ? this.cpu8085.state.SP : this.cpu8086.state.SP;
  }

  private inspectNextCall(): { isCall: boolean; returnAddr: number } {
    if (this.processor === '8085') {
      const pc = this.cpu8085.state.PC;
      const op = this.mem8085.readByte(pc);
      const isCall = op === 0xcd || (op & 0xc7) === 0xc4 || (op & 0xc7) === 0xc7;
      const len = op === 0xc7 ? 1 : 3;
      return { isCall, returnAddr: (pc + len) & 0xffff };
    }

    const cs = this.cpu8086.state.CS;
    let ip = this.cpu8086.state.IP;
    let op = this.mem8086.readByte(physical8086Address(cs, ip));
    for (let p = 0; p < 4; p++) {
      if (op === 0x26 || op === 0x2e || op === 0x36 || op === 0x3e || op === 0xf0 || op === 0xf2 || op === 0xf3) {
        ip = (ip + 1) & 0xffff;
        op = this.mem8086.readByte(physical8086Address(cs, ip));
      } else {
        break;
      }
    }
    if (op === 0xe8) {
      return { isCall: true, returnAddr: physical8086Address(cs, (ip + 3) & 0xffff) };
    }
    if (op === 0x9a) {
      return { isCall: true, returnAddr: physical8086Address(cs, (ip + 5) & 0xffff) };
    }
    if (op === 0xff) {
      const modrm = this.mem8086.readByte(physical8086Address(cs, (ip + 1) & 0xffff));
      const regField = (modrm >> 3) & 7;
      if (regField === 2 || regField === 3) {
        const mod = (modrm >> 6) & 3;
        const rm = modrm & 7;
        const dispLen = mod === 1 ? 1 : mod === 2 || (mod === 0 && rm === 6) ? 2 : 0;
        return { isCall: true, returnAddr: physical8086Address(cs, (ip + 2 + dispLen) & 0xffff) };
      }
    }
    return { isCall: false, returnAddr: 0 };
  }

  public step(ignoreBreakpoint = true): RunStepOutcome {
    if (this.isHalted()) {
      return { stepped: false, halted: true, hitBreakpoint: false };
    }

    const currLine = this.getCurrentSourceLine();
    if (!ignoreBreakpoint && currLine !== null && this.breakpoints.has(currLine)) {
      return { stepped: false, halted: false, hitBreakpoint: true };
    }

    if (this.processor === '8085') {
      const res = this.cpu8085.step();
      if (res.historyEntry) {
        this.history.push(res.historyEntry);
        if (this.history.length > 500) this.history.shift();
      }
      return {
        stepped: res.executed,
        halted: res.halted,
        hitBreakpoint: false,
        error: res.error,
        ioOutput: res.ioOutput,
        historyEntry: res.historyEntry,
      };
    } else {
      const res = this.cpu8086.step();
      if (res.historyEntry) {
        this.history.push(res.historyEntry);
        if (this.history.length > 500) this.history.shift();
      }
      return {
        stepped: res.executed,
        halted: res.halted,
        hitBreakpoint: false,
        error: res.error,
        ioOutput: res.ioOutput,
        historyEntry: res.historyEntry,
      };
    }
  }

  public stepOver(maxSubroutineSteps = 5000): StepOverOutcome {
    if (this.isHalted()) {
      return { stepsExecuted: 0, halted: true, hitBreakpointAtLine: null, outputs: [] };
    }

    const { isCall, returnAddr } = this.inspectNextCall();
    const initialSp = this.getCurrentSp();
    const outputs: string[] = [];

    const first = this.step(true);
    if (first.ioOutput) outputs.push(first.ioOutput);
    const stepsExecuted = first.stepped ? 1 : 0;

    if (!isCall || first.error || first.halted) {
      return {
        stepsExecuted,
        halted: first.halted,
        hitBreakpointAtLine: null,
        error: first.error,
        outputs,
        lastEntry: first.historyEntry,
      };
    }

    // Conditional call not taken: SP unchanged and we stepped right past it
    if (this.getCurrentSp() === initialSp) {
      return {
        stepsExecuted,
        halted: first.halted,
        hitBreakpointAtLine: null,
        outputs,
        lastEntry: first.historyEntry,
      };
    }

    let totalSteps = stepsExecuted;
    let lastEntry = first.historyEntry;

    for (let i = 0; i < maxSubroutineSteps; i++) {
      const line = this.getCurrentSourceLine();
      if (line !== null && this.breakpoints.has(line)) {
        return {
          stepsExecuted: totalSteps,
          halted: false,
          hitBreakpointAtLine: line,
          outputs,
          lastEntry,
        };
      }

      const outcome = this.step(true);
      if (outcome.ioOutput) outputs.push(outcome.ioOutput);
      if (outcome.historyEntry) lastEntry = outcome.historyEntry;
      if (outcome.stepped) totalSteps++;

      if (outcome.error) {
        return {
          stepsExecuted: totalSteps,
          halted: true,
          hitBreakpointAtLine: null,
          error: outcome.error,
          outputs,
          lastEntry,
        };
      }

      if (outcome.halted) {
        return {
          stepsExecuted: totalSteps,
          halted: true,
          hitBreakpointAtLine: null,
          outputs,
          lastEntry,
        };
      }

      const currSp = this.getCurrentSp();
      const spPoppedBack =
        currSp === initialSp ||
        (this.getCurrentAddress() === returnAddr && ((currSp - initialSp) & 0xffff) < 0x1000);
      if (spPoppedBack) {
        return {
          stepsExecuted: totalSteps,
          halted: false,
          hitBreakpointAtLine: null,
          outputs,
          lastEntry,
        };
      }
    }

    return {
      stepsExecuted: totalSteps,
      halted: false,
      hitBreakpointAtLine: null,
      error: `Step Over paused after ${maxSubroutineSteps} subroutine steps.`,
      outputs,
      lastEntry,
    };
  }

  public runBatch(maxSteps = 5000): {
    stepsExecuted: number;
    halted: boolean;
    hitBreakpointAtLine: number | null;
    error?: string;
    outputs: string[];
  } {
    let stepsExecuted = 0;
    const outputs: string[] = [];

    for (let i = 0; i < maxSteps; i++) {
      if (this.isHalted()) {
        return { stepsExecuted, halted: true, hitBreakpointAtLine: null, outputs };
      }

      // Check breakpoint before executing step (allow stepping past initial line on i === 0)
      if (i > 0) {
        const line = this.getCurrentSourceLine();
        if (line !== null && this.breakpoints.has(line)) {
          return {
            stepsExecuted,
            halted: false,
            hitBreakpointAtLine: line,
            outputs,
          };
        }
      }

      const outcome = this.step(true);
      if (outcome.ioOutput) outputs.push(outcome.ioOutput);
      if (outcome.error) {
        return {
          stepsExecuted,
          halted: true,
          hitBreakpointAtLine: null,
          error: outcome.error,
          outputs,
        };
      }
      if (outcome.stepped) stepsExecuted++;
      if (outcome.halted) {
        return { stepsExecuted, halted: true, hitBreakpointAtLine: null, outputs };
      }
    }

    return {
      stepsExecuted,
      halted: false,
      hitBreakpointAtLine: null,
      error: `Execution paused after ${maxSteps} steps (possible infinite loop).`,
      outputs,
    };
  }

  public getStackEntries(maxEntries = 16): StackEntry[] {
    const entries: StackEntry[] = [];
    if (this.processor === '8085') {
      const sp = this.cpu8085.state.SP;
      for (let i = 0; i < maxEntries; i++) {
        const addr = (sp + i * 2) & 0xffff;
        if (addr === 0xffff) break;
        const addrHi = (addr + 1) & 0xffff;
        if (!this.mem8085.isModified(addr) && !this.mem8085.isModified(addrHi)) {
          break;
        }
        const lo = this.mem8085.readByte(addr);
        const hi = this.mem8085.readByte(addrHi);
        entries.push({
          address: addr,
          addressLabel: `${formatHex(addr, 4)}H`,
          offsetFromSp: i * 2,
          wordValue: ((hi << 8) | lo) & 0xffff,
          lowByte: lo,
          highByte: hi,
          isTop: entries.length === 0,
        });
      }
      return entries;
    }

    const sp = this.cpu8086.state.SP;
    const ss = this.cpu8086.state.SS;
    for (let i = 0; i < maxEntries; i++) {
      const off = (sp + i * 2) & 0xffff;
      if (off === 0xffff) break;
      const physLo = physical8086Address(ss, off);
      const physHi = physical8086Address(ss, (off + 1) & 0xffff);
      if (!this.mem8086.isModified(physLo) && !this.mem8086.isModified(physHi)) {
        break;
      }
      const lo = this.mem8086.readByte(physLo);
      const hi = this.mem8086.readByte(physHi);
      entries.push({
        address: physLo,
        addressLabel: `${formatHex(ss, 4)}:${formatHex(off, 4)}`,
        offsetFromSp: i * 2,
        wordValue: ((hi << 8) | lo) & 0xffff,
        lowByte: lo,
        highByte: hi,
        isTop: entries.length === 0,
      });
    }
    return entries;
  }

  public getActiveMemory(): MemoryManager {
    return this.processor === '8085' ? this.mem8085 : this.mem8086;
  }

  public get8085State(): Cpu8085State {
    return this.cpu8085.state;
  }

  public get8086State(): Cpu8086State {
    return this.cpu8086.state;
  }

  public getFormattedPc(): string {
    if (this.processor === '8085') {
      return `${formatHex(this.cpu8085.state.PC, 4)}H`;
    }
    return `${formatHex(this.cpu8086.state.CS, 4)}:${formatHex(this.cpu8086.state.IP, 4)}`;
  }
}
