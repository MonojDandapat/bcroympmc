import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CornerDownRight,
  Download,
  Hammer,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  XCircle,
} from 'lucide-react';
import type { ExecutionSpeed, ProcessorType } from '../types/cpu';

export type CompilePhase = 'idle' | 'compiling' | 'success' | 'error';

interface TopBarProps {
  processor: ProcessorType;
  onSelectProcessor: (p: ProcessorType) => void;
  onCompile: () => void;
  onRun: () => void;
  onStep: () => void;
  onStepOver: () => void;
  onPause: () => void;
  onReset: () => void;
  speed: ExecutionSpeed;
  onChangeSpeed: (speed: ExecutionSpeed) => void;
  onDownloadHex: () => void;
  onDownloadBin: () => void;
  onOpenReference: () => void;
  compilePhase: CompilePhase;
  isRunning: boolean;
  isHalted: boolean;
  hasStarted: boolean;
  hasCompiledCode: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  processor,
  onSelectProcessor,
  onCompile,
  onRun,
  onStep,
  onStepOver,
  onPause,
  onReset,
  speed,
  onChangeSpeed,
  onDownloadHex,
  onDownloadBin,
  onOpenReference,
  compilePhase,
  isRunning,
  isHalted,
  hasStarted,
  hasCompiledCode,
}) => {
  const [resetSpinning, setResetSpinning] = useState(false);
  const showResume = hasStarted && !isRunning && !isHalted && hasCompiledCode;
  const isBusyCompiling = compilePhase === 'compiling';

  const compileBtnClass =
    compilePhase === 'success'
      ? 'bg-emerald-600 hover:bg-emerald-700 shadow-[0_0_0_3px_rgba(16,185,129,0.2)]'
      : compilePhase === 'error'
      ? 'bg-rose-600 hover:bg-rose-700 shadow-[0_0_0_3px_rgba(225,29,72,0.18)] animate-shake'
      : compilePhase === 'compiling'
      ? 'bg-sky-700 cursor-wait'
      : 'bg-sky-600 hover:bg-sky-700 active:bg-sky-800';

  const handleResetClick = () => {
    setResetSpinning(true);
    onReset();
    window.setTimeout(() => setResetSpinning(false), 320);
  };

  return (
    <header className="relative flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-slate-200 bg-white px-3 sm:px-4 py-1.5 sm:py-2.5 shrink-0">
      {/* Brand + Processor Switcher */}
      <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/assets/aistudio/image_2442cf6c.png"
            alt="Bcroympmc logo"
            className="h-7 sm:h-8 w-auto object-contain shrink-0"
          />
          <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Bcroympmc
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Target microprocessor architecture"
          className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={processor === '8085'}
            onClick={() => onSelectProcessor('8085')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              processor === '8085'
                ? 'bg-white text-sky-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Intel 8085
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={processor === '8086'}
            onClick={() => onSelectProcessor('8086')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              processor === '8086'
                ? 'bg-white text-sky-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Intel 8086
          </button>
        </div>
      </div>

      {/* Execution & Export Controls */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onCompile}
          disabled={isBusyCompiling}
          aria-live="polite"
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-white transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${compileBtnClass}`}
        >
          {compilePhase === 'compiling' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : compilePhase === 'success' ? (
            <CheckCircle2 className="h-3.5 w-3.5 animate-value-pop" aria-hidden="true" />
          ) : compilePhase === 'error' ? (
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {compilePhase === 'compiling'
            ? 'Compiling...'
            : compilePhase === 'success'
            ? 'Compiled'
            : compilePhase === 'error'
            ? 'Compile Error'
            : 'Compile'}
        </button>

        {!isRunning ? (
          <button
            type="button"
            onClick={onRun}
            disabled={isBusyCompiling || (isHalted && hasCompiledCode)}
            title={showResume ? 'Resume execution' : 'Run program continuously'}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {showResume ? 'Resume' : 'Run'}
          </button>
        ) : (
          <div className="inline-flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled
              aria-live="polite"
              title="Program execution in progress"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white animate-run-glow cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Executing...
            </button>
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
            >
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              Pause
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onStep}
          disabled={isRunning || isBusyCompiling || (isHalted && hasCompiledCode)}
          title="Step into next instruction"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <StepForward className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
          Step
        </button>

        <button
          type="button"
          onClick={onStepOver}
          disabled={isRunning || isBusyCompiling || (isHalted && hasCompiledCode)}
          title="Step over subroutine calls"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] disabled:opacity-45 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <CornerDownRight className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
          Step Over
        </button>

        <button
          type="button"
          onClick={handleResetClick}
          title="Reset CPU registers, flags, and reload program"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <RotateCcw
            className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-300 ${
              resetSpinning ? '-rotate-180 text-sky-600' : ''
            }`}
            aria-hidden="true"
          />
          Reset
        </button>

        <div className="flex items-center shrink-0">
          <label htmlFor="exec-speed-select" className="sr-only">
            Execution speed
          </label>
          <select
            id="exec-speed-select"
            aria-label="Execution speed"
            value={speed}
            onChange={(e) => onChangeSpeed(e.target.value as ExecutionSpeed)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-sky-600 focus:outline-none transition-colors cursor-pointer"
          >
            <option value="instant">Speed: Instant</option>
            <option value="fast">Speed: Fast</option>
            <option value="normal">Speed: Normal</option>
            <option value="slow">Speed: Slow</option>
          </select>
        </div>

        <div className="hidden sm:block h-5 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={onDownloadHex}
          disabled={!hasCompiledCode}
          title="Download Intel HEX machine code"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          HEX
        </button>

        <button
          type="button"
          onClick={onDownloadBin}
          disabled={!hasCompiledCode}
          title="Download raw binary file"
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          BIN
        </button>

        <button
          type="button"
          onClick={onOpenReference}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <BookOpen className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
          Reference
        </button>
      </div>

      {/* Real-time Compile / Execution Progress Track */}
      {(compilePhase !== 'idle' || isRunning) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-slate-100"
        >
          {compilePhase === 'compiling' ? (
            <div className="h-full w-1/2 rounded-full bg-sky-500 animate-compile-bar" />
          ) : compilePhase === 'success' ? (
            <div className="h-full w-full bg-emerald-500 transition-opacity duration-300" />
          ) : compilePhase === 'error' ? (
            <div className="h-full w-full bg-rose-500 transition-opacity duration-300" />
          ) : isRunning ? (
            <div className="h-full w-1/2 rounded-full bg-emerald-500 animate-compile-bar" />
          ) : null}
        </div>
      )}
    </header>
  );
};
