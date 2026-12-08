import type { Flags8085, Flags8086 } from '../types/cpu';

/**
 * Computes even parity for an 8-bit value (1 if even number of set bits).
 * Both Intel 8085 P flag and 8086 PF flag check the low 8 bits for even parity.
 */
export function computeEvenParity8(value: number): boolean {
  let v = value & 0xff;
  let ones = 0;
  for (let i = 0; i < 8; i++) {
    ones += v & 1;
    v >>= 1;
  }
  return ones % 2 === 0;
}

export function packFlags8085(flags: Flags8085): number {
  // 8085 PSW flag byte: S Z 0 AC 0 P 1 CY (bit 1 is always 1 or 0; hardware leaves bits 5,3=0, bit 1=0 on 8085)
  let f = 0;
  if (flags.S) f |= 0x80;
  if (flags.Z) f |= 0x40;
  if (flags.AC) f |= 0x10;
  if (flags.P) f |= 0x04;
  if (flags.CY) f |= 0x01;
  return f & 0xd5;
}

export function unpackFlags8085(byteVal: number): Flags8085 {
  return {
    S: (byteVal & 0x80) !== 0,
    Z: (byteVal & 0x40) !== 0,
    AC: (byteVal & 0x10) !== 0,
    P: (byteVal & 0x04) !== 0,
    CY: (byteVal & 0x01) !== 0,
  };
}

export function updateSZP8085(flags: Flags8085, result8: number): Flags8085 {
  const val = result8 & 0xff;
  return {
    ...flags,
    S: (val & 0x80) !== 0,
    Z: val === 0,
    P: computeEvenParity8(val),
  };
}

export function packFlags8086(flags: Flags8086): number {
  let f = 0x0002; // Bit 1 is always 1 on 8086
  if (flags.CF) f |= 0x0001;
  if (flags.PF) f |= 0x0004;
  if (flags.AF) f |= 0x0010;
  if (flags.ZF) f |= 0x0040;
  if (flags.SF) f |= 0x0080;
  if (flags.TF) f |= 0x0100;
  if (flags.IF) f |= 0x0200;
  if (flags.DF) f |= 0x0400;
  if (flags.OF) f |= 0x0800;
  return f;
}

export function unpackFlags8086(wordVal: number): Flags8086 {
  return {
    CF: (wordVal & 0x0001) !== 0,
    PF: (wordVal & 0x0004) !== 0,
    AF: (wordVal & 0x0010) !== 0,
    ZF: (wordVal & 0x0040) !== 0,
    SF: (wordVal & 0x0080) !== 0,
    TF: (wordVal & 0x0100) !== 0,
    IF: (wordVal & 0x0200) !== 0,
    DF: (wordVal & 0x0400) !== 0,
    OF: (wordVal & 0x0800) !== 0,
  };
}

export function updateSZP8086(flags: Flags8086, result: number, isWord: boolean): Flags8086 {
  const mask = isWord ? 0xffff : 0xff;
  const signBit = isWord ? 0x8000 : 0x80;
  const val = result & mask;
  return {
    ...flags,
    SF: (val & signBit) !== 0,
    ZF: val === 0,
    PF: computeEvenParity8(val & 0xff),
  };
}

export function add8WithFlags8086(
  flags: Flags8086,
  a: number,
  b: number,
  carryIn = 0
): { result: number; flags: Flags8086 } {
  const ua = a & 0xff;
  const ub = b & 0xff;
  const sum = ua + ub + carryIn;
  const res = sum & 0xff;
  const cf = sum > 0xff;
  const af = ((ua & 0x0f) + (ub & 0x0f) + carryIn) > 0x0f;
  const of = ((~(ua ^ ub) & (ua ^ res)) & 0x80) !== 0;
  return {
    result: res,
    flags: updateSZP8086({ ...flags, CF: cf, AF: af, OF: of }, res, false),
  };
}

export function add16WithFlags8086(
  flags: Flags8086,
  a: number,
  b: number,
  carryIn = 0
): { result: number; flags: Flags8086 } {
  const ua = a & 0xffff;
  const ub = b & 0xffff;
  const sum = ua + ub + carryIn;
  const res = sum & 0xffff;
  const cf = sum > 0xffff;
  const af = ((ua & 0x0f) + (ub & 0x0f) + carryIn) > 0x0f;
  const of = ((~(ua ^ ub) & (ua ^ res)) & 0x8000) !== 0;
  return {
    result: res,
    flags: updateSZP8086({ ...flags, CF: cf, AF: af, OF: of }, res, true),
  };
}

export function sub8WithFlags8086(
  flags: Flags8086,
  a: number,
  b: number,
  borrowIn = 0
): { result: number; flags: Flags8086 } {
  const ua = a & 0xff;
  const ub = b & 0xff;
  const diff = ua - ub - borrowIn;
  const res = diff & 0xff;
  const cf = diff < 0;
  const af = ((ua & 0x0f) - (ub & 0x0f) - borrowIn) < 0;
  const of = (((ua ^ ub) & (ua ^ res)) & 0x80) !== 0;
  return {
    result: res,
    flags: updateSZP8086({ ...flags, CF: cf, AF: af, OF: of }, res, false),
  };
}

export function sub16WithFlags8086(
  flags: Flags8086,
  a: number,
  b: number,
  borrowIn = 0
): { result: number; flags: Flags8086 } {
  const ua = a & 0xffff;
  const ub = b & 0xffff;
  const diff = ua - ub - borrowIn;
  const res = diff & 0xffff;
  const cf = diff < 0;
  const af = ((ua & 0x0f) - (ub & 0x0f) - borrowIn) < 0;
  const of = (((ua ^ ub) & (ua ^ res)) & 0x8000) !== 0;
  return {
    result: res,
    flags: updateSZP8086({ ...flags, CF: cf, AF: af, OF: of }, res, true),
  };
}
