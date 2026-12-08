import React, { useEffect, useState } from 'react';
import { formatHex, MemoryManager, physical8086Address } from '../core/memory';
import type { StackEntry } from '../core/debugger';
import type { Cpu8085State, Cpu8086State, ProcessorType } from '../types/cpu';

interface CpuInspectorProps {
  processor: ProcessorType;
  state8085: Cpu8085State;
  state8086: Cpu8086State;
  memory: MemoryManager;
  stackEntries: StackEntry[];
  changedRegisters: string[];
  changedFlags: string[];
  defaultMemAddress: number;
  memoryVersion: number;
  onEditMemoryByte: (address: number, value: number) => void;
  stepNonce?: number;
  resetNonce?: number;
  isRunning?: boolean;
  lastInstruction?: string | null;
}

export const CpuInspector: React.FC<CpuInspectorProps> = ({
  processor,
  state8085,
  state8086,
  memory,
  stackEntries,
  changedRegisters,
  changedFlags,
  defaultMemAddress,
  memoryVersion,
  onEditMemoryByte,
  stepNonce = 0,
  resetNonce = 0,
  isRunning = false,
  lastInstruction = null,
}) => {
  const [inspectorTab, setInspectorTab] = useState<'registers' | 'stack' | 'memory'>('registers');
  const [memBaseAddr, setMemBaseAddr] = useState<number>(defaultMemAddress);
  const [addrInput, setAddrInput] = useState<string>(
    formatHex(defaultMemAddress, processor === '8085' ? 4 : 5)
  );
  const [editingAddr, setEditingAddr] = useState<number | null>(null);
  const [editHexVal, setEditHexVal] = useState<string>('');
  const [resetAnimating, setResetAnimating] = useState(false);

  useEffect(() => {
    setMemBaseAddr(defaultMemAddress);
    setAddrInput(formatHex(defaultMemAddress, processor === '8085' ? 4 : 5));
  }, [defaultMemAddress, processor]);

  useEffect(() => {
    if (resetNonce === 0) return;
    setResetAnimating(true);
    const id = window.setTimeout(() => setResetAnimating(false), 320);
    return () => window.clearTimeout(id);
  }, [resetNonce]);

  const handleJumpAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = addrInput.trim().replace(/^0x/i, '').replace(/H$/i, '');
    if (cleaned.includes(':')) {
      const [segS, offS] = cleaned.split(':');
      const seg = parseInt(segS, 16);
      const off = parseInt(offS, 16);
      if (!Number.isNaN(seg) && !Number.isNaN(off)) {
        const phys = physical8086Address(seg, off);
        setMemBaseAddr(phys & ~0x7);
      }
      return;
    }
    const parsed = parseInt(cleaned, 16);
    if (!Number.isNaN(parsed)) {
      setMemBaseAddr(Math.max(0, Math.min(memory.size - 128, parsed & ~0x7)));
    }
  };

  const renderStepSummaryBanner = () => {
    if (!lastInstruction || resetAnimating) return null;
    const summaryParts = [...changedRegisters, ...changedFlags];
    return (
      <div
        key={`step-note-${stepNonce}`}
        className="mb-2.5 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] animate-panel-enter"
      >
        <span className="truncate font-mono font-medium text-slate-800" title={lastInstruction}>
          Ran: <span className="text-sky-700">{lastInstruction}</span>
        </span>
        {summaryParts.length > 0 && (
          <span className="shrink-0 font-mono text-[10px] font-semibold text-amber-700">
            Updated: {summaryParts.slice(0, 4).join(', ')}
            {summaryParts.length > 4 ? '…' : ''}
          </span>
        )}
      </div>
    );
  };

  const render8085Registers = () => {
    const regs: { name: string; val: number; width: 2 | 4 }[] = [
      { name: 'A', val: state8085.A, width: 2 },
      { name: 'B', val: state8085.B, width: 2 },
      { name: 'C', val: state8085.C, width: 2 },
      { name: 'D', val: state8085.D, width: 2 },
      { name: 'E', val: state8085.E, width: 2 },
      { name: 'H', val: state8085.H, width: 2 },
      { name: 'L', val: state8085.L, width: 2 },
      { name: 'SP', val: state8085.SP, width: 4 },
      { name: 'PC', val: state8085.PC, width: 4 },
    ];

    const flags: { key: keyof Cpu8085State['flags']; label: string }[] = [
      { key: 'S', label: 'Sign' },
      { key: 'Z', label: 'Zero' },
      { key: 'AC', label: 'Aux Carry' },
      { key: 'P', label: 'Parity' },
      { key: 'CY', label: 'Carry' },
    ];

    const hlAddr = ((state8085.H & 0xff) << 8) | (state8085.L & 0xff);
    const mByte = memory.readByte(hlAddr);
    let changeOrder = 0;

    return (
      <div className={`space-y-4 ${resetAnimating ? 'animate-reset-flash' : ''}`}>
        <div>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-800">CPU Registers (8085)</span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isRunning ? 'font-semibold text-emerald-700' : ''
              }`}
            >
              {isRunning ? 'EXECUTING' : state8085.halted ? 'HALTED' : 'READY'} · {state8085.cycles}T
            </span>
          </div>

          {renderStepSummaryBanner()}

          <div className="grid grid-cols-3 gap-1.5">
            {regs.map((r) => {
              const changed = changedRegisters.includes(r.name);
              const isPc = r.name === 'PC';
              const delayMs = !isRunning && changed ? changeOrder++ * 40 : 0;
              const animKey = changed ? `${r.name}-${stepNonce}` : `${r.name}-idle`;
              const animClass = changed
                ? isPc
                  ? 'animate-pc-pulse'
                  : 'animate-value-pop'
                : '';

              return (
                <div
                  key={animKey}
                  data-testid={`reg-${r.name}`}
                  style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
                  className={`rounded-md border px-2.5 py-1.5 transition-colors duration-200 ${animClass} ${
                    changed
                      ? isPc
                        ? 'border-sky-400 bg-sky-50'
                        : 'border-amber-400 bg-amber-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600">{r.name}</span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">{r.val}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatHex(r.val, r.width)}H
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
            <span>
              HL Ptr:{' '}
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {formatHex(hlAddr, 4)}H
              </span>
            </span>
            <span>
              M=[HL]:{' '}
              <span className="font-mono font-semibold text-sky-700 tabular-nums">
                {formatHex(mByte, 2)}H
              </span>
            </span>
          </div>
        </div>

        {/* 8085 Flags */}
        <div>
          <div className="mb-2 text-xs font-semibold text-slate-800">Flags Register</div>
          <div className="grid grid-cols-5 gap-1.5">
            {flags.map((fl, idx) => {
              const active = state8085.flags[fl.key];
              const changed = changedFlags.includes(fl.key);
              const animKey = changed ? `fl-${fl.key}-${stepNonce}` : `fl-${fl.key}-idle`;
              return (
                <div
                  key={animKey}
                  data-testid={`flag-${fl.key}`}
                  title={fl.label}
                  style={!isRunning && changed ? { animationDelay: `${idx * 25}ms` } : undefined}
                  className={`rounded-md border py-1.5 text-center transition-colors duration-200 ${
                    changed ? 'animate-value-pop' : ''
                  } ${
                    changed
                      ? 'border-amber-400 bg-amber-50'
                      : active
                      ? 'border-sky-400 bg-sky-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[10px] font-semibold text-slate-600">{fl.key}</div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums transition-colors ${
                      active ? 'text-sky-700' : 'text-slate-400'
                    }`}
                  >
                    {active ? '1' : '0'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const render8086Registers = () => {
    const gpRegs: { name: string; val: number; hi?: string; lo?: string }[] = [
      { name: 'AX', val: state8086.AX, hi: 'AH', lo: 'AL' },
      { name: 'BX', val: state8086.BX, hi: 'BH', lo: 'BL' },
      { name: 'CX', val: state8086.CX, hi: 'CH', lo: 'CL' },
      { name: 'DX', val: state8086.DX, hi: 'DH', lo: 'DL' },
    ];
    const ptrRegs: { name: string; val: number }[] = [
      { name: 'SP', val: state8086.SP },
      { name: 'BP', val: state8086.BP },
      { name: 'SI', val: state8086.SI },
      { name: 'DI', val: state8086.DI },
      { name: 'IP', val: state8086.IP },
      { name: 'CS', val: state8086.CS },
      { name: 'DS', val: state8086.DS },
      { name: 'ES', val: state8086.ES },
      { name: 'SS', val: state8086.SS },
    ];
    const flags: { key: keyof Cpu8086State['flags']; label: string }[] = [
      { key: 'OF', label: 'Overflow' },
      { key: 'DF', label: 'Direction' },
      { key: 'IF', label: 'Interrupt' },
      { key: 'TF', label: 'Trap' },
      { key: 'SF', label: 'Sign' },
      { key: 'ZF', label: 'Zero' },
      { key: 'AF', label: 'Aux Carry' },
      { key: 'PF', label: 'Parity' },
      { key: 'CF', label: 'Carry' },
    ];

    let changeOrder = 0;

    return (
      <div className={`space-y-4 ${resetAnimating ? 'animate-reset-flash' : ''}`}>
        <div>
          <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-800">CPU Registers (8086)</span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isRunning ? 'font-semibold text-emerald-700' : ''
              }`}
            >
              {isRunning ? 'EXECUTING' : state8086.halted ? 'HALTED' : 'READY'} · {state8086.cycles} clk
            </span>
          </div>

          {renderStepSummaryBanner()}

          <div className="grid grid-cols-2 gap-1.5">
            {gpRegs.map((r) => {
              const changed = changedRegisters.includes(r.name);
              const hiVal = (r.val >> 8) & 0xff;
              const loVal = r.val & 0xff;
              const delayMs = !isRunning && changed ? changeOrder++ * 40 : 0;
              const animKey = changed ? `${r.name}-${stepNonce}` : `${r.name}-idle`;
              return (
                <div
                  key={animKey}
                  data-testid={`reg-${r.name}`}
                  style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
                  className={`rounded-md border px-2.5 py-1.5 transition-colors duration-200 ${
                    changed ? 'animate-value-pop border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-600">{r.name}</span>
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">{r.val}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatHex(r.val, 4)}H
                  </div>
                  <div className="mt-0.5 flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                    <span>
                      {r.hi}:{formatHex(hiVal, 2)}
                    </span>
                    <span>
                      {r.lo}:{formatHex(loVal, 2)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            {ptrRegs.map((r) => {
              const changed = changedRegisters.includes(r.name);
              const isIp = r.name === 'IP';
              const delayMs = !isRunning && changed ? changeOrder++ * 40 : 0;
              const animKey = changed ? `${r.name}-${stepNonce}` : `${r.name}-idle`;
              const animClass = changed
                ? isIp
                  ? 'animate-pc-pulse'
                  : 'animate-value-pop'
                : '';

              return (
                <div
                  key={animKey}
                  data-testid={`reg-${r.name}`}
                  style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
                  className={`rounded-md border px-2 py-1.5 transition-colors duration-200 ${animClass} ${
                    changed
                      ? isIp
                        ? 'border-sky-400 bg-sky-50'
                        : 'border-amber-400 bg-amber-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-slate-600">{r.name}</span>
                    <span className="font-mono text-slate-500 tabular-nums">{r.val}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {formatHex(r.val, 4)}H
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 8086 Flags */}
        <div>
          <div className="mb-2 text-xs font-semibold text-slate-800">Flags Register (9 Flags)</div>
          <div className="grid grid-cols-5 gap-1.5">
            {flags.map((fl, idx) => {
              const active = state8086.flags[fl.key];
              const changed = changedFlags.includes(fl.key);
              const animKey = changed ? `fl-${fl.key}-${stepNonce}` : `fl-${fl.key}-idle`;
              return (
                <div
                  key={animKey}
                  data-testid={`flag-${fl.key}`}
                  title={fl.label}
                  style={!isRunning && changed ? { animationDelay: `${idx * 25}ms` } : undefined}
                  className={`rounded-md border py-1 text-center transition-colors duration-200 ${
                    changed ? 'animate-value-pop' : ''
                  } ${
                    changed
                      ? 'border-amber-400 bg-amber-50'
                      : active
                      ? 'border-sky-400 bg-sky-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[10px] font-semibold text-slate-600">{fl.key}</div>
                  <div
                    className={`font-mono text-xs font-bold tabular-nums transition-colors ${
                      active ? 'text-sky-700' : 'text-slate-400'
                    }`}
                  >
                    {active ? '1' : '0'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderMemoryViewer = () => {
    void memoryVersion;
    const rows = 16; // 16 rows * 8 bytes = 128 bytes window
    const addrWidth = processor === '8085' ? 4 : 5;

    return (
      <div className="flex flex-col h-full space-y-2.5 animate-panel-enter">
        <form onSubmit={handleJumpAddress} className="flex items-center gap-1.5">
          <label htmlFor="mem-jump-input" className="sr-only">
            Jump to memory address (hex)
          </label>
          <input
            id="mem-jump-input"
            type="text"
            value={addrInput}
            onChange={(e) => setAddrInput(e.target.value)}
            placeholder={processor === '8085' ? '2000H' : '07100H or 0700:0100'}
            className="flex-1 min-w-0 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
          >
            Go
          </button>
        </form>

        {/* Quick Jump Presets */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMemBaseAddr(defaultMemAddress & ~0x7);
              setAddrInput(formatHex(defaultMemAddress, addrWidth));
            }}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
          >
            Code
          </button>
          <button
            type="button"
            onClick={() => {
              const target =
                processor === '8085'
                  ? 0x2400
                  : physical8086Address(state8086.DS, 0x0200);
              setMemBaseAddr(target & ~0x7);
              setAddrInput(formatHex(target, addrWidth));
            }}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
          >
            Data
          </button>
          <button
            type="button"
            onClick={() => {
              const spAddr =
                processor === '8085'
                  ? Math.max(0, (state8085.SP & ~0x7) - 16)
                  : Math.max(0, (physical8086Address(state8086.SS, state8086.SP) & ~0x7) - 16);
              setMemBaseAddr(spAddr);
              setAddrInput(formatHex(spAddr, addrWidth));
            }}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
          >
            Stack (SP)
          </button>
          <button
            type="button"
            onClick={() => setMemBaseAddr((a) => Math.max(0, a - 64))}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
          >
            -64B
          </button>
          <button
            type="button"
            onClick={() => setMemBaseAddr((a) => Math.min(memory.size - 128, a + 64))}
            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 cursor-pointer"
          >
            +64B
          </button>
        </div>

        {/* Hex Grid */}
        <div className="flex-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] tabular-nums">
          <div className="mb-1 flex text-[10px] font-semibold text-slate-500 border-b border-slate-200 pb-1">
            <span className="w-14 shrink-0">Addr</span>
            <span className="flex-1">00 01 02 03 04 05 06 07</span>
            <span className="w-16 text-right shrink-0">ASCII</span>
          </div>
          {Array.from({ length: rows }).map((_, rowIdx) => {
            const rowAddr = (memBaseAddr + rowIdx * 8) % memory.size;
            const bytes = memory.getSlice(rowAddr, 8);
            return (
              <div
                key={rowAddr}
                className="flex items-center py-0.5 hover:bg-slate-50 rounded"
              >
                <span className="w-14 shrink-0 text-slate-500">
                  {formatHex(rowAddr, addrWidth)}
                </span>
                <div className="flex flex-1 gap-1">
                  {bytes.map((b, colIdx) => {
                    const addr = (rowAddr + colIdx) % memory.size;
                    const lastWritten = memory.isLastWritten(addr);
                    const modified = memory.isModified(addr);
                    const isEditing = editingAddr === addr;

                    if (isEditing) {
                      return (
                        <input
                          key={addr}
                          type="text"
                          autoFocus
                          maxLength={2}
                          value={editHexVal}
                          onChange={(e) => setEditHexVal(e.target.value.toUpperCase())}
                          onBlur={() => {
                            const parsed = parseInt(editHexVal, 16);
                            if (!Number.isNaN(parsed)) {
                              onEditMemoryByte(addr, parsed & 0xff);
                            }
                            setEditingAddr(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const parsed = parseInt(editHexVal, 16);
                              if (!Number.isNaN(parsed)) {
                                onEditMemoryByte(addr, parsed & 0xff);
                              }
                              setEditingAddr(null);
                            } else if (e.key === 'Escape') {
                              setEditingAddr(null);
                            }
                          }}
                          className="w-5 bg-sky-100 text-center text-sky-900 font-bold outline-none rounded"
                        />
                      );
                    }

                    return (
                      <button
                        key={lastWritten ? `${addr}-${b}-${stepNonce}` : addr}
                        type="button"
                        title={`Address ${formatHex(addr, addrWidth)}H — Click to edit byte`}
                        onClick={() => {
                          setEditingAddr(addr);
                          setEditHexVal(formatHex(b, 2));
                        }}
                        className={`w-[18px] text-center rounded cursor-pointer transition-colors ${
                          lastWritten
                            ? 'bg-amber-100 text-amber-800 font-bold animate-mem-flash'
                            : modified
                            ? 'text-sky-700 font-medium'
                            : b === 0
                            ? 'text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatHex(b, 2)}
                      </button>
                    );
                  })}
                </div>
                <span className="w-16 text-right text-slate-500 shrink-0 tracking-tight">
                  {bytes
                    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
                    .join('')}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-slate-500">
          Click any memory byte to edit it directly in hexadecimal.
        </p>
      </div>
    );
  };

  const renderStackViewer = () => {
    const spText =
      processor === '8085'
        ? `${formatHex(state8085.SP, 4)}H`
        : `${formatHex(state8086.SS, 4)}:${formatHex(state8086.SP, 4)}`;

    return (
      <div
        className={`space-y-3 ${resetAnimating ? 'animate-reset-flash' : 'animate-panel-enter'}`}
        data-testid="stack-viewer"
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">Call & Data Stack</span>
          <span className="font-mono text-[11px] font-semibold text-sky-700 tabular-nums">
            SP = {spText}
          </span>
        </div>

        {stackEntries.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-5 text-center text-xs text-slate-500">
            Stack is currently empty. Execute <span className="font-mono text-slate-800">PUSH</span> or{' '}
            <span className="font-mono text-slate-800">CALL</span> to inspect stack words.
          </div>
        ) : (
          <div className="space-y-1.5">
            {stackEntries.map((entry) => (
              <div
                key={`${entry.address}-${entry.offsetFromSp}`}
                className={`flex items-center justify-between rounded-md border px-2.5 py-2 font-mono text-xs tabular-nums transition-colors ${
                  entry.isTop
                    ? 'border-sky-400 bg-sky-50/70 animate-panel-enter'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-700">
                      {entry.addressLabel}
                    </span>
                    {entry.isTop && (
                      <span className="text-[10px] font-bold text-sky-700">
                        ← SP
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    [SP+{entry.offsetFromSp}] · Hi:{formatHex(entry.highByte, 2)}H Lo:
                    {formatHex(entry.lowByte, 2)}H
                  </div>
                </div>
                <div className="text-sm font-bold text-slate-900">
                  {formatHex(entry.wordValue, 4)}H
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="CPU State and Memory Inspector"
      className="flex w-full lg:w-[340px] xl:w-[360px] flex-col shrink-0 border-l border-slate-200 bg-[#F8FAFC] min-h-0"
    >
      {/* Inspector Mode Tabs */}
      <div className="flex border-b border-slate-200 bg-slate-100 px-2 pt-1.5 gap-1">
        <button
          type="button"
          onClick={() => setInspectorTab('registers')}
          className={`px-2.5 py-1.5 text-xs font-semibold rounded-t-md transition-colors cursor-pointer whitespace-nowrap ${
            inspectorTab === 'registers'
              ? 'bg-[#F8FAFC] text-sky-700 border-t border-x border-slate-200'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Registers & Flags
        </button>
        <button
          type="button"
          onClick={() => setInspectorTab('stack')}
          className={`px-2.5 py-1.5 text-xs font-semibold rounded-t-md transition-colors cursor-pointer whitespace-nowrap ${
            inspectorTab === 'stack'
              ? 'bg-[#F8FAFC] text-sky-700 border-t border-x border-slate-200'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Stack{stackEntries.length > 0 ? ` (${stackEntries.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setInspectorTab('memory')}
          className={`px-2.5 py-1.5 text-xs font-semibold rounded-t-md transition-colors cursor-pointer whitespace-nowrap ${
            inspectorTab === 'memory'
              ? 'bg-[#F8FAFC] text-sky-700 border-t border-x border-slate-200'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Memory
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 min-h-0">
        {inspectorTab === 'registers'
          ? processor === '8085'
            ? render8085Registers()
            : render8086Registers()
          : inspectorTab === 'stack'
          ? renderStackViewer()
          : renderMemoryViewer()}

        {/* Also show compact Memory peek below registers on tall viewports when in registers tab */}
        {inspectorTab === 'registers' && (
          <div className="mt-5 pt-4 border-t border-slate-200">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Quick Memory Snapshot
              </span>
              <button
                type="button"
                onClick={() => setInspectorTab('memory')}
                className="text-[11px] font-medium text-sky-700 hover:underline cursor-pointer"
              >
                Open Full Viewer
              </button>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2 font-mono text-[11px] tabular-nums">
              {[0, 1, 2, 3].map((rowIdx) => {
                const rowAddr = (memBaseAddr + rowIdx * 8) % memory.size;
                const bytes = memory.getSlice(rowAddr, 8);
                return (
                  <div key={rowAddr} className="flex items-center py-0.5">
                    <span className="w-14 shrink-0 text-slate-500">
                      {formatHex(rowAddr, processor === '8085' ? 4 : 5)}
                    </span>
                    <div className="flex flex-1 gap-1.5">
                      {bytes.map((b, c) => {
                        const a = (rowAddr + c) % memory.size;
                        const lastW = memory.isLastWritten(a);
                        return (
                          <span
                            key={lastW ? `${a}-${b}-${stepNonce}` : a}
                            className={
                              lastW
                                ? 'text-amber-800 bg-amber-100 rounded px-0.5 font-bold animate-mem-flash'
                                : b === 0
                                ? 'text-slate-400'
                                : 'text-slate-900'
                            }
                          >
                            {formatHex(b, 2)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
