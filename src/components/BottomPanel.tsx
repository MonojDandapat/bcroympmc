import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Binary,
  CheckCircle2,
  History,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatHex } from '../core/memory';
import type {
  AssemblyDiagnostic,
  AssemblyResult,
  ConsoleLogEntry,
  ExecutionHistoryEntry,
} from '../types/cpu';
import type { CompilePhase } from './TopBar';

export type BottomTab = 'machine' | 'console' | 'problems' | 'history' | 'breakpoints';

interface BottomPanelProps {
  activeTab: BottomTab;
  onSelectTab: (tab: BottomTab) => void;
  assembly: AssemblyResult | null;
  currentAddress: number | null;
  consoleLogs: ConsoleLogEntry[];
  onClearConsole: () => void;
  diagnostics: AssemblyDiagnostic[];
  history: ExecutionHistoryEntry[];
  breakpoints: Set<number>;
  onToggleBreakpoint: (line: number) => void;
  onClearBreakpoints: () => void;
  onJumpToLine: (line: number) => void;
  onDownloadHex: () => void;
  onDownloadBin: () => void;
  compilePhase?: CompilePhase;
  compileNonce?: number;
  isRunning?: boolean;
  outputPulseNonce?: number;
}

export const BottomPanel: React.FC<BottomPanelProps> = ({
  activeTab,
  onSelectTab,
  assembly,
  currentAddress,
  consoleLogs,
  onClearConsole,
  diagnostics,
  history,
  breakpoints,
  onToggleBreakpoint,
  onClearBreakpoints,
  onJumpToLine,
  onDownloadHex,
  onDownloadBin,
  compilePhase = 'idle',
  compileNonce = 0,
  isRunning = false,
  outputPulseNonce = 0,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [outputOnly, setOutputOnly] = useState(false);
  const [outputFlashing, setOutputFlashing] = useState(false);

  useEffect(() => {
    if (outputPulseNonce === 0) return;
    setOutputFlashing(true);
    const id = window.setTimeout(() => setOutputFlashing(false), 650);
    return () => window.clearTimeout(id);
  }, [outputPulseNonce]);

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const outputCount = consoleLogs.filter((l) => l.level === 'output').length;
  const bpList = Array.from(breakpoints).sort((a, b) => a - b);

  return (
    <section
      aria-label="Compiler Output and Debugger Panels"
      className={`flex flex-col border-t border-slate-200 bg-[#F8FAFC] shrink-0 transition-[height] duration-200 ${
        collapsed ? 'h-9' : 'h-60 sm:h-64'
      }`}
    >
      {/* Tab Header */}
      <div className="flex items-center justify-between gap-1 border-b border-slate-200 bg-slate-100 px-2 h-9 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectTab('machine');
              setCollapsed(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'machine' && !collapsed
                ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Binary className="h-3.5 w-3.5" aria-hidden="true" />
            Machine Code
            {assembly?.success && (
              <span className="font-mono text-[10px] text-slate-500">
                ({assembly.totalBytes}B)
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('console');
              setCollapsed(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'console' && !collapsed
                ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            } ${outputFlashing ? 'animate-pc-pulse' : ''}`}
          >
            <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
            Console
            {outputCount > 0 && (
              <span className="font-mono text-[10px] text-sky-700">({outputCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('problems');
              setCollapsed(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'problems' && !collapsed
                ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Problems
            {(errorCount > 0 || warningCount > 0) && (
              <span
                className={`font-mono text-[10px] ${
                  errorCount > 0 ? 'text-rose-700' : 'text-amber-700'
                }`}
              >
                ({errorCount + warningCount})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('history');
              setCollapsed(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'history' && !collapsed
                ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            History
            {history.length > 0 && (
              <span className="font-mono text-[10px] text-slate-500">
                ({history.length})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('breakpoints');
              setCollapsed(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'breakpoints' && !collapsed
                ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Breakpoints
            {bpList.length > 0 && (
              <span className="font-mono text-[10px] text-rose-700">
                ({bpList.length})
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {activeTab === 'machine' && assembly?.success && !collapsed && (
            <>
              <button
                type="button"
                onClick={onDownloadHex}
                className="text-[11px] font-medium text-sky-700 hover:text-sky-900 cursor-pointer whitespace-nowrap"
              >
                Export .HEX
              </button>
              <button
                type="button"
                onClick={onDownloadBin}
                className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
              >
                Export .BIN
              </button>
            </>
          )}
          {activeTab === 'console' && !collapsed && (
            <>
              <button
                type="button"
                onClick={() => setOutputOnly((v) => !v)}
                aria-label="Filter console to program output"
                className={`px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  outputOnly
                    ? 'bg-sky-100 text-sky-800'
                    : outputFlashing
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {outputOnly ? 'Output Only' : `Output (${outputCount})`}
              </button>
              <button
                type="button"
                onClick={onClearConsole}
                aria-label="Clear console output"
                className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
          >
            {collapsed ? 'Expand' : 'Minimize'}
          </button>
        </div>
      </div>

      {/* Panel Body */}
      {!collapsed && (
        <div className="flex-1 overflow-y-auto min-h-0 bg-white">
          {activeTab === 'machine' && (
            <div key={`machine-${compileNonce}`} className="p-2 overflow-x-auto animate-panel-enter">
              {compilePhase === 'success' && assembly?.success && (
                <div className="mb-2 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 animate-panel-enter">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>
                    Compilation succeeded ({assembly.totalBytes} bytes generated). Click Run or Step to execute.
                  </span>
                </div>
              )}

              {!assembly || assembly.entries.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Click <strong className="text-slate-800">Compile</strong> to assemble your source code and inspect generated hexadecimal machine code.
                </div>
              ) : (
                <table className="w-full min-w-[440px] border-collapse text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 bg-slate-50">
                      <th className="py-1.5 px-2.5 font-semibold">Memory Address</th>
                      <th className="py-1.5 px-2.5 font-semibold">Machine Code (Hex)</th>
                      <th className="py-1.5 px-2.5 font-semibold">Instruction</th>
                      <th className="py-1.5 px-2.5 font-semibold text-right">Length</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assembly.entries.map((entry, idx) => {
                      const isCurrent =
                        currentAddress !== null && entry.address === currentAddress;
                      const addrText =
                        assembly.processor === '8086' && entry.segment !== undefined && entry.offset !== undefined
                          ? `${formatHex(entry.segment, 4)}:${formatHex(entry.offset, 4)}`
                          : `${formatHex(entry.address, 4)}H`;

                      return (
                        <tr
                          key={`${entry.address}-${idx}`}
                          onClick={() => onJumpToLine(entry.sourceLine)}
                          className={`border-b border-slate-100 cursor-pointer transition-colors duration-150 ${
                            isCurrent
                              ? 'bg-amber-50 text-amber-950 font-medium shadow-[inset_3px_0_0_#d97706]'
                              : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <td className="py-1.5 px-2.5 text-sky-700 font-medium whitespace-nowrap">
                            {isCurrent && (
                              <span
                                aria-hidden="true"
                                className="mr-1.5 inline-block text-amber-600"
                              >
                                ▶
                              </span>
                            )}
                            {addrText}
                          </td>
                          <td className="py-1.5 px-2.5 text-emerald-700 font-medium whitespace-nowrap">
                            {entry.hex}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-900">
                            {entry.instruction}
                          </td>
                          <td className="py-1.5 px-2.5 text-right text-slate-500 whitespace-nowrap">
                            {entry.length} {entry.length === 1 ? 'byte' : 'bytes'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'console' && (
            <div className="p-3 font-mono text-xs space-y-1.5" data-testid="console-output">
              {(() => {
                const visibleLogs = outputOnly
                  ? consoleLogs.filter((l) => l.level === 'output')
                  : consoleLogs;
                if (visibleLogs.length === 0) {
                  return (
                    <div className="text-slate-500">
                      {outputOnly ? 'No program I/O output yet.' : 'Console ready.'}
                    </div>
                  );
                }
                return visibleLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`flex items-start gap-2.5 leading-relaxed rounded px-1.5 py-0.5 animate-panel-enter ${
                      log.level === 'output' && outputFlashing ? 'bg-sky-50' : ''
                    }`}
                  >
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                      [{log.timestamp}]
                    </span>
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-rose-700 font-medium'
                          : log.level === 'warning'
                          ? 'text-amber-700 font-medium'
                          : log.level === 'success'
                          ? 'text-emerald-700 font-medium'
                          : log.level === 'output'
                          ? 'text-sky-700 font-semibold'
                          : 'text-slate-700'
                      }
                    >
                      {log.message}
                    </span>
                  </div>
                ));
              })()}
            </div>
          )}

          {activeTab === 'problems' && (
            <div
              key={`problems-${compileNonce}`}
              className="p-2 space-y-1.5 animate-panel-enter"
              data-testid="problems-list"
            >
              {errorCount > 0 && (
                <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-800">
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
                  <span>
                    Compilation failed with {errorCount} error{errorCount === 1 ? '' : 's'}. Click an item to jump to the highlighted line.
                  </span>
                </div>
              )}
              {diagnostics.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No compilation errors or warnings detected.
                </div>
              ) : (
                diagnostics.map((d, i) => (
                  <button
                    key={`${d.line}-${i}`}
                    type="button"
                    onClick={() => onJumpToLine(d.line)}
                    className="flex w-full items-center gap-2.5 rounded border border-transparent hover:border-slate-200 px-2.5 py-1.5 text-left text-xs hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    {d.severity === 'error' ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                    )}
                    <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                      Line {d.line}
                    </span>
                    <span className="text-slate-900">{d.message}</span>
                  </button>
                ))
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="p-2">
              {history.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Step or run a compiled program to record instruction execution history.
                </div>
              ) : (
                <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                      <th className="py-1.5 px-2.5 font-semibold">Step</th>
                      <th className="py-1.5 px-2.5 font-semibold">Address</th>
                      <th className="py-1.5 px-2.5 font-semibold">Instruction</th>
                      <th className="py-1.5 px-2.5 font-semibold">Bytes</th>
                      <th className="py-1.5 px-2.5 font-semibold">Modified State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...history].reverse().map((h) => (
                      <tr key={h.step} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-1 px-2.5 text-slate-500">#{h.step}</td>
                        <td className="py-1 px-2.5 text-sky-700 font-medium">{h.addressFormatted}</td>
                        <td className="py-1 px-2.5 text-slate-900">{h.instruction}</td>
                        <td className="py-1 px-2.5 text-emerald-700">{h.bytesHex}</td>
                        <td className="py-1 px-2.5 text-amber-700 font-medium">
                          {[...h.changedRegisters, ...h.changedFlags].join(', ') || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'breakpoints' && (
            <div className="p-3 space-y-2">
              {bpList.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Click the left line-number gutter in the editor to toggle execution breakpoints.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      Active Line Breakpoints
                    </span>
                    <button
                      type="button"
                      onClick={onClearBreakpoints}
                      className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="space-y-1">
                    {bpList.map((line) => (
                      <div
                        key={line}
                        className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => onJumpToLine(line)}
                          className="font-mono text-slate-900 hover:text-sky-700 cursor-pointer"
                        >
                          Line {line}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleBreakpoint(line)}
                          className="text-xs text-slate-500 hover:text-rose-700 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
