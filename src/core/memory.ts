import type { MachineCodeEntry } from '../types/cpu';

export class MemoryManager {
  public readonly size: number;
  public readonly data: Uint8Array;
  private modifiedAddresses: Set<number> = new Set();
  private lastWrittenAddresses: Set<number> = new Set();

  constructor(size: number = 0x10000) {
    this.size = size;
    this.data = new Uint8Array(size);
  }

  public clear(): void {
    this.data.fill(0);
    this.modifiedAddresses.clear();
    this.lastWrittenAddresses.clear();
  }

  public clearLastWrites(): void {
    this.lastWrittenAddresses.clear();
  }

  public readByte(address: number): number {
    const addr = this.normalizeAddress(address);
    return this.data[addr];
  }

  public writeByte(address: number, value: number, trackWrite = true): void {
    const addr = this.normalizeAddress(address);
    this.data[addr] = value & 0xff;
    if (trackWrite) {
      this.modifiedAddresses.add(addr);
      this.lastWrittenAddresses.add(addr);
    }
  }

  public readWord(address: number): number {
    const lo = this.readByte(address);
    const hi = this.readByte(address + 1);
    return ((hi << 8) | lo) & 0xffff;
  }

  public writeWord(address: number, value: number, trackWrite = true): void {
    this.writeByte(address, value & 0xff, trackWrite);
    this.writeByte(address + 1, (value >> 8) & 0xff, trackWrite);
  }

  public loadProgram(entries: MachineCodeEntry[], clearFirst = true): void {
    if (clearFirst) {
      this.clear();
    }
    for (const entry of entries) {
      let addr = entry.address;
      for (const b of entry.bytes) {
        this.writeByte(addr, b, false);
        this.modifiedAddresses.add(this.normalizeAddress(addr));
        addr++;
      }
    }
  }

  public getSlice(startAddress: number, length: number): number[] {
    const result: number[] = [];
    for (let i = 0; i < length; i++) {
      result.push(this.readByte(startAddress + i));
    }
    return result;
  }

  public isModified(address: number): boolean {
    return this.modifiedAddresses.has(this.normalizeAddress(address));
  }

  public isLastWritten(address: number): boolean {
    return this.lastWrittenAddresses.has(this.normalizeAddress(address));
  }

  public getModifiedAddresses(): number[] {
    return Array.from(this.modifiedAddresses).sort((a, b) => a - b);
  }

  private normalizeAddress(address: number): number {
    const mod = address % this.size;
    return mod < 0 ? mod + this.size : mod;
  }
}

export function formatHex(value: number, width: number): string {
  const mask = width <= 2 ? 0xff : width <= 4 ? 0xffff : 0xfffff;
  return (value & mask).toString(16).toUpperCase().padStart(width, '0');
}

export function physical8086Address(segment: number, offset: number): number {
  return (((segment & 0xffff) << 4) + (offset & 0xffff)) & 0xfffff;
}

/**
 * Generates standard Intel HEX (.hex) file content from assembled machine code entries.
 */
export function generateIntelHex(entries: MachineCodeEntry[]): string {
  const lines: string[] = [];
  let currentExtendedSegment = -1;

  for (const entry of entries) {
    if (entry.bytes.length === 0) continue;

    // Emit Extended Segment Address record (type 02) if address exceeds 64KB
    const upperSeg = (entry.address >> 4) & 0xf000;
    if (entry.address > 0xffff && upperSeg !== currentExtendedSegment) {
      currentExtendedSegment = upperSeg;
      const hi = (upperSeg >> 8) & 0xff;
      const lo = upperSeg & 0xff;
      const sum = (2 + 0 + 0 + 2 + hi + lo) & 0xff;
      const chk = (-sum) & 0xff;
      lines.push(`:02000002${formatHex(upperSeg, 4)}${formatHex(chk, 2)}`);
    }

    // Split into max 16-byte Intel HEX records
    for (let i = 0; i < entry.bytes.length; i += 16) {
      const chunk = entry.bytes.slice(i, i + 16);
      const addr16 = (entry.address + i) & 0xffff;
      const count = chunk.length;
      const addrHi = (addr16 >> 8) & 0xff;
      const addrLo = addr16 & 0xff;
      let sum = count + addrHi + addrLo + 0x00;
      let dataHex = '';
      for (const b of chunk) {
        sum += b & 0xff;
        dataHex += formatHex(b, 2);
      }
      const checksum = (-sum) & 0xff;
      lines.push(`:${formatHex(count, 2)}${formatHex(addr16, 4)}00${dataHex}${formatHex(checksum, 2)}`);
    }
  }

  lines.push(':00000001FF'); // EOF record
  return lines.join('\n');
}

/**
 * Generates raw flat binary Uint8Array spanning from lowest to highest emitted address.
 */
export function generateFlatBinary(entries: MachineCodeEntry[]): Uint8Array {
  const nonEmpty = entries.filter((e) => e.bytes.length > 0);
  if (nonEmpty.length === 0) return new Uint8Array(0);
  const minAddr = Math.min(...nonEmpty.map((e) => e.address));
  const maxAddr = Math.max(...nonEmpty.map((e) => e.address + e.bytes.length));
  const length = maxAddr - minAddr;
  const buffer = new Uint8Array(length);
  for (const entry of nonEmpty) {
    for (let i = 0; i < entry.bytes.length; i++) {
      buffer[entry.address - minAddr + i] = entry.bytes[i] & 0xff;
    }
  }
  return buffer;
}
