/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BottomPanel, type BottomTab } from './components/BottomPanel';
import { CpuInspector } from './components/CpuInspector';
import { EditorPane } from './components/EditorPane';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReferenceModal, type ReferenceModalTab } from './components/ReferenceModal';
import { Sidebar, type SidebarSection } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DebuggerSession } from './core/debugger';
import { formatHex, generateFlatBinary, generateIntelHex, physical8086Address } from './core/memory';
import { EXAMPLE_PROGRAMS } from './data/examples';
import {
  auth,
  isVerifiedOwnerUser,
  signInWithGooglePopup,
  signOutOwner,
} from './firebase';
import type {
  AssemblyDiagnostic,
  AssemblyResult,
  ConsoleLogEntry,
  Cpu8085State,
  Cpu8086State,
  ExampleProgram,
  ExecutionHistoryEntry,
  ExecutionSpeed,
  ProcessorType,
  SourceFileTab,
} from './types/cpu';
import {
  deleteReferencePdfFromStorage,
  inferProcessorTag,
  loadPdfBinaryFromStorage,
  loadReferencePdfsFromStorage,
  updateReferencePdfTagInStorage,
  uploadReferencePdfToStorage,
  validatePdfFile,
  type PdfProcessorTag,
  type ReferencePdfRecord,
} from './utils/pdfLibrary';

const STORAGE_KEY = 'microlab_studio_workspace_v1';

function createInitialTabs(): SourceFileTab[] {
  const default8085 = EXAMPLE_PROGRAMS.find((e) => e.id === '8085-add')!;
  const default8086 = EXAMPLE_PROGRAMS.find((e) => e.id === '8086-array')!;
  return [
    {
      id: 'tab-8085-main',
      name: 'addition_8085.asm',
      processor: '8085',
      code: default8085.code,
      dirty: false,
    },
    {
      id: 'tab-8086-main',
      name: 'array_sum_8086.asm',
      processor: '8086',
      code: default8086.code,
      dirty: false,
    },
  ];
}

function loadSavedTabs(): { tabs: SourceFileTab[]; activeId: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabs?: SourceFileTab[]; activeId?: string };
      if (Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
        const activeId = parsed.tabs.some((t) => t.id === parsed.activeId)
          ? parsed.activeId!
          : parsed.tabs[0].id;
        return { tabs: parsed.tabs, activeId };
      }
    }
  } catch {
    // Ignore malformed localStorage
  }
  const initial = createInitialTabs();
  return { tabs: initial, activeId: initial[0].id };
}

function formatNow(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function triggerDownload(filename: string, content: BlobPart, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function App() {
  const initialWorkspace = useRef(loadSavedTabs());
  const [tabs, setTabs] = useState<SourceFileTab[]>(initialWorkspace.current.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialWorkspace.current.activeId);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const processor = activeTab.processor;

  const debuggerRef = useRef<DebuggerSession>(new DebuggerSession(processor));
  const runTimerRef = useRef<number | null>(null);
  const compileTimerRef = useRef<number | null>(null);
  const compileBadgeTimerRef = useRef<number | null>(null);

  const [assembly, setAssembly] = useState<AssemblyResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<AssemblyDiagnostic[]>([]);
  const [compilePhase, setCompilePhase] = useState<'idle' | 'compiling' | 'success' | 'error'>('idle');
  const [compileNonce, setCompileNonce] = useState(0);
  const [stepNonce, setStepNonce] = useState(0);
  const [resetNonce, setResetNonce] = useState(0);
  const [outputPulseNonce, setOutputPulseNonce] = useState(0);
  const [lastInstruction, setLastInstruction] = useState<string | null>(null);
  const [state8085, setState8085] = useState<Cpu8085State>(() =>
    debuggerRef.current.cpu8085.cloneState()
  );
  const [state8086, setState8086] = useState<Cpu8086State>(() =>
    debuggerRef.current.cpu8086.cloneState()
  );
  const [history, setHistory] = useState<ExecutionHistoryEntry[]>([]);
  const [changedRegisters, setChangedRegisters] = useState<string[]>([]);
  const [changedFlags, setChangedFlags] = useState<string[]>([]);
  const [memoryVersion, setMemoryVersion] = useState(0);

  const [breakpoints, setBreakpoints] = useState<Set<number>>(() => new Set());
  const [isRunning, setIsRunning] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [speed, setSpeed] = useState<ExecutionSpeed>('instant');
  const speedRef = useRef<ExecutionSpeed>(speed);
  speedRef.current = speed;
  const [currentLine, setCurrentLine] = useState<number | null>(null);
  const [currentAddress, setCurrentAddress] = useState<number | null>(null);

  const [sidebarSection, setSidebarSection] = useState<SidebarSection>('examples');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomTab>('machine');
  const [mobileView, setMobileView] = useState<'editor' | 'cpu' | 'sidebar'>('editor');
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [referenceInitialTab, setReferenceInitialTab] = useState<ReferenceModalTab>('reference');
  const [referencePdfs, setReferencePdfs] = useState<ReferencePdfRecord[]>([]);
  const [pdfsLoading, setPdfsLoading] = useState(true);
  const [selectedPdfId, setSelectedPdfId] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [focusLineRequest, setFocusLineRequest] = useState<{ line: number; nonce: number } | null>(
    null
  );

  const isOwnerAdmin = isVerifiedOwnerUser(authUser);

  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([
    {
      id: 'init-1',
      timestamp: formatNow(),
      level: 'info',
      message: 'Bcroympmc initialized. Select 8085 or 8086 and click Compile to assemble.',
    },
  ]);

  const appendLog = useCallback((level: ConsoleLogEntry['level'], message: string) => {
    setConsoleLogs((prev) => [
      ...prev.slice(-199),
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: formatNow(),
        level,
        message,
      },
    ]);
  }, []);

  // Persist tabs to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs, activeId: activeTabId }));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabs, activeTabId]);

  // Track Firebase Auth state for owner-only PDF management
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Load public PDFs and refresh the shared file list for visitors already on the site.
  useEffect(() => {
    let active = true;
    let firstLoad = true;
    setPdfsLoading(true);
    const refreshPdfs = async () => {
      try {
        const loaded = await loadReferencePdfsFromStorage();
        if (!active) return;
        setReferencePdfs((previous) =>
          loaded.map((record) => ({
            ...record,
            data: previous.find((item) => item.id === record.id)?.data,
          }))
        );
        setSelectedPdfId((previous) =>
          previous && loaded.some((record) => record.id === previous)
            ? previous
            : (loaded[0]?.id ?? null)
        );
      } catch {
        if (active && firstLoad) {
          setAuthError('Could not load shared study PDFs right now.');
        }
      } finally {
        if (active && firstLoad) setPdfsLoading(false);
        firstLoad = false;
      }
    };

    void refreshPdfs();
    const refreshTimer = window.setInterval(() => void refreshPdfs(), 15_000);
    return () => {
      active = false;
      window.clearInterval(refreshTimer);
    };
  }, []);

  const syncUiFromDebugger = useCallback((lastEntry?: ExecutionHistoryEntry) => {
    const dbg = debuggerRef.current;
    setState8085(dbg.cpu8085.cloneState());
    setState8086(dbg.cpu8086.cloneState());
    setHistory([...dbg.history]);
    setCurrentAddress(dbg.getCurrentAddress());
    setCurrentLine(dbg.isHalted() ? null : dbg.getCurrentSourceLine());
    setMemoryVersion((v) => v + 1);
    if (lastEntry) {
      setChangedRegisters(lastEntry.changedRegisters);
      setChangedFlags(lastEntry.changedFlags);
      setLastInstruction(lastEntry.instruction);
    } else {
      setChangedRegisters([]);
      setChangedFlags([]);
      setLastInstruction(null);
    }
  }, []);

  const stopRunLoop = useCallback(() => {
    if (runTimerRef.current !== null) {
      window.clearTimeout(runTimerRef.current);
      runTimerRef.current = null;
    }
    setIsRunning(false);
  }, []);

  const clearCompileTimers = useCallback(() => {
    if (compileTimerRef.current !== null) {
      window.clearTimeout(compileTimerRef.current);
      compileTimerRef.current = null;
    }
    if (compileBadgeTimerRef.current !== null) {
      window.clearTimeout(compileBadgeTimerRef.current);
      compileBadgeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (runTimerRef.current !== null) {
        window.clearTimeout(runTimerRef.current);
      }
      clearCompileTimers();
    };
  }, [clearCompileTimers]);

  const executeCompileSync = useCallback(
    (targetCode: string, targetProc: ProcessorType, showFeedbackBadge: boolean): AssemblyResult => {
      const dbg = debuggerRef.current;
      dbg.breakpoints = new Set(breakpoints);

      const res = dbg.compile(targetCode, targetProc);
      setAssembly(res);
      setDiagnostics(res.diagnostics);
      setHasStarted(false);
      setCompileNonce((n) => n + 1);
      syncUiFromDebugger();

      if (res.success) {
        appendLog(
          'success',
          `Compiled ${targetProc} program (${res.totalBytes} bytes, start at ${
            targetProc === '8085'
              ? `${formatHex(res.startAddress, 4)}H`
              : `${formatHex(res.codeSegment ?? 0x0700, 4)}:${formatHex(res.startAddress, 4)}`
          }).`
        );
        setBottomTab('machine');
      } else {
        const errors = res.diagnostics.filter((d) => d.severity === 'error');
        const errCount = errors.length;
        appendLog(
          'error',
          `Compilation failed with ${errCount} error${errCount === 1 ? '' : 's'}. Check Problems panel.`
        );
        setBottomTab('problems');
        if (errors[0]) {
          setFocusLineRequest({ line: errors[0].line, nonce: Date.now() });
        }
      }

      if (showFeedbackBadge) {
        setCompilePhase(res.success ? 'success' : 'error');
        compileBadgeTimerRef.current = window.setTimeout(() => {
          setCompilePhase('idle');
          compileBadgeTimerRef.current = null;
        }, 1800);
      } else {
        setCompilePhase('idle');
      }
      return res;
    },
    [breakpoints, syncUiFromDebugger, appendLog]
  );

  const handleCompile = useCallback(
    (codeOverride?: string, procOverride?: ProcessorType, animated = false): AssemblyResult | null => {
      stopRunLoop();
      clearCompileTimers();
      const targetProc = procOverride ?? activeTab.processor;
      const targetCode = codeOverride ?? activeTab.code;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (animated && !prefersReducedMotion) {
        setCompilePhase('compiling');
        compileTimerRef.current = window.setTimeout(() => {
          compileTimerRef.current = null;
          executeCompileSync(targetCode, targetProc, true);
        }, 160);
        return null;
      }

      return executeCompileSync(targetCode, targetProc, animated);
    },
    [activeTab, stopRunLoop, clearCompileTimers, executeCompileSync]
  );

  // Compile initial program once on mount so Machine Code & PC start ready
  useEffect(() => {
    handleCompile(activeTab.code, activeTab.processor, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectProcessor = (nextProc: ProcessorType) => {
    if (nextProc === processor) return;
    stopRunLoop();

    // Switch to an existing tab for that processor if available, else convert/create
    const existingTab = tabs.find((t) => t.processor === nextProc);
    if (existingTab) {
      setActiveTabId(existingTab.id);
      setBreakpoints(new Set());
      handleCompile(existingTab.code, existingTab.processor);
    } else {
      const sample = EXAMPLE_PROGRAMS.find((e) => e.processor === nextProc)!;
      const newTab: SourceFileTab = {
        id: `tab-${Date.now()}`,
        name: `program_${nextProc}.asm`,
        processor: nextProc,
        code: sample.code,
        dirty: false,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
      setBreakpoints(new Set());
      handleCompile(newTab.code, nextProc);
    }
  };

  const handleStep = () => {
    if (compilePhase === 'compiling') return;
    stopRunLoop();
    const dbg = debuggerRef.current;
    let currentAsm = assembly;
    if (!currentAsm || !currentAsm.success || currentAsm.processor !== processor) {
      currentAsm = handleCompile(undefined, undefined, false);
      if (!currentAsm || !currentAsm.success) return;
    }

    if (dbg.isHalted()) {
      appendLog('info', 'CPU is halted. Click Reset or Compile to run again.');
      return;
    }

    setHasStarted(true);
    const outcome = dbg.step(true);
    if (outcome.ioOutput) {
      appendLog('output', outcome.ioOutput);
      setOutputPulseNonce((n) => n + 1);
    }
    if (outcome.error) {
      appendLog('error', outcome.error);
      setBottomTab('console');
    } else if (outcome.halted) {
      appendLog('success', `CPU halted after ${dbg.history.length} step(s).`);
    }
    setStepNonce((n) => n + 1);
    syncUiFromDebugger(outcome.historyEntry);
  };

  const handleStepOver = () => {
    if (compilePhase === 'compiling') return;
    stopRunLoop();
    const dbg = debuggerRef.current;
    let currentAsm = assembly;
    if (!currentAsm || !currentAsm.success || currentAsm.processor !== processor) {
      currentAsm = handleCompile(undefined, undefined, false);
      if (!currentAsm || !currentAsm.success) return;
    }

    if (dbg.isHalted()) {
      appendLog('info', 'CPU is halted. Click Reset or Compile to run again.');
      return;
    }

    dbg.breakpoints = new Set(breakpoints);
    setHasStarted(true);
    const outcome = dbg.stepOver(5000);
    if (outcome.outputs.length > 0) {
      outcome.outputs.forEach((out) => appendLog('output', out));
      setOutputPulseNonce((n) => n + 1);
    }

    if (outcome.error) {
      appendLog('error', outcome.error);
      setBottomTab('console');
    } else if (outcome.hitBreakpointAtLine !== null) {
      appendLog('warning', `Paused at breakpoint on line ${outcome.hitBreakpointAtLine}.`);
    } else if (outcome.halted) {
      appendLog('success', `CPU halted after ${dbg.history.length} step(s).`);
    }
    setStepNonce((n) => n + 1);
    syncUiFromDebugger(outcome.lastEntry);
  };

  const handleRun = () => {
    if (isRunning || compilePhase === 'compiling') return;
    const dbg = debuggerRef.current;
    let currentAsm = assembly;
    if (!currentAsm || !currentAsm.success || currentAsm.processor !== processor) {
      currentAsm = handleCompile(undefined, undefined, false);
      if (!currentAsm || !currentAsm.success) return;
    }

    if (dbg.isHalted()) {
      dbg.reset();
      syncUiFromDebugger();
    }

    dbg.breakpoints = new Set(breakpoints);
    setIsRunning(true);
    setHasStarted(true);

    const runChunk = () => {
      const currSpeed = speedRef.current;
      const chunkSteps = currSpeed === 'instant' ? 250 : 1;
      const delayMs =
        currSpeed === 'instant'
          ? 12
          : currSpeed === 'fast'
          ? 80
          : currSpeed === 'normal'
          ? 350
          : 850;

      const batch = dbg.runBatch(chunkSteps);
      if (batch.outputs.length > 0) {
        batch.outputs.forEach((out) => appendLog('output', out));
        setOutputPulseNonce((n) => n + 1);
      }
      setStepNonce((n) => n + 1);
      syncUiFromDebugger(dbg.history[dbg.history.length - 1]);

      if (batch.error && currSpeed !== 'instant' && batch.stepsExecuted === chunkSteps && !batch.halted) {
        // Single-step timed mode hits maxSteps=1 per tick without halting; continue scheduling cleanly
      } else if (batch.error) {
        appendLog('error', batch.error);
        setIsRunning(false);
        setBottomTab('console');
        return;
      }

      if (batch.hitBreakpointAtLine !== null) {
        appendLog('warning', `Paused at breakpoint on line ${batch.hitBreakpointAtLine}.`);
        setIsRunning(false);
        return;
      }

      if (batch.halted) {
        appendLog('success', `Program halted cleanly (${dbg.history.length} instructions executed).`);
        setIsRunning(false);
        return;
      }

      runTimerRef.current = window.setTimeout(runChunk, delayMs);
    };

    runTimerRef.current = window.setTimeout(runChunk, 0);
  };

  const handleReset = () => {
    stopRunLoop();
    clearCompileTimers();
    setCompilePhase('idle');
    setHasStarted(false);
    debuggerRef.current.reset();
    setResetNonce((n) => n + 1);
    syncUiFromDebugger();
    appendLog('info', `${processor} CPU reset to initial state.`);
  };

  const handleToggleBreakpoint = (line: number) => {
    setBreakpoints((prev) => {
      const next = new Set(prev);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      debuggerRef.current.breakpoints = next;
      return next;
    });
  };

  const handleClearBreakpoints = () => {
    const empty = new Set<number>();
    setBreakpoints(empty);
    debuggerRef.current.breakpoints = empty;
  };

  const handleSelectTab = (id: string) => {
    stopRunLoop();
    const target = tabs.find((t) => t.id === id);
    if (!target) return;
    setActiveTabId(id);
    setBreakpoints(new Set());
    handleCompile(target.code, target.processor);
  };

  const handleCreateTab = () => {
    stopRunLoop();
    const num = tabs.length + 1;
    const newTab: SourceFileTab = {
      id: `tab-${Date.now()}`,
      name: `untitled_${num}_${processor}.asm`,
      processor,
      code:
        processor === '8085'
          ? `; New 8085 Assembly Program\n        ORG 2000H\n        MVI A, 00H\n        HLT\n        END`
          : `; New 8086 Assembly Program\n        ORG 0100H\n        MOV AX, 0000H\n        HLT\n        END`,
      dirty: false,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setBreakpoints(new Set());
    handleCompile(newTab.code, newTab.processor);
  };

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return;
    stopRunLoop();
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      const next = remaining[0];
      setActiveTabId(next.id);
      setBreakpoints(new Set());
      handleCompile(next.code, next.processor);
    }
  };

  const handleChangeCode = (newCode: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, code: newCode, dirty: true } : t))
    );
  };

  const handleClearCode = () => {
    handleChangeCode('');
    appendLog('info', `Cleared editor buffer "${activeTab.name}".`);
  };

  const handleSaveFile = () => {
    triggerDownload(activeTab.name, activeTab.code, 'text/plain;charset=utf-8');
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, dirty: false } : t))
    );
    appendLog('info', `Saved "${activeTab.name}".`);
  };

  const handleLoadFile = (filename: string, content: string) => {
    stopRunLoop();
    const detectedProc: ProcessorType = /8086/i.test(filename) || /\b(?:AX|BX|CX|DX|SI|DI|INT\s+21H)\b/i.test(content)
      ? '8086'
      : /8085/i.test(filename) || /\b(?:MVI|LXI|LDA|STA|LHLD|SHLD|DAD)\b/i.test(content)
      ? '8085'
      : processor;

    const newTab: SourceFileTab = {
      id: `tab-${Date.now()}`,
      name: filename,
      processor: detectedProc,
      code: content,
      dirty: false,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setBreakpoints(new Set());
    appendLog('info', `Loaded "${filename}" (${detectedProc}).`);
    handleCompile(content, detectedProc);
  };

  const handleLoadExample = (ex: ExampleProgram) => {
    stopRunLoop();
    const updatedName = `${ex.id.replace(/-/g, '_')}.asm`;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, name: updatedName, processor: ex.processor, code: ex.code, dirty: false }
          : t
      )
    );
    setBreakpoints(new Set());
    setMobileView('editor');
    appendLog('info', `Loaded example: ${ex.title} (${ex.processor}).`);
    handleCompile(ex.code, ex.processor);
  };

  const handleInsertSnippet = (snippet: string, targetProc?: ProcessorType) => {
    if (targetProc && targetProc !== processor) {
      handleSelectProcessor(targetProc);
    }
    const nextCode = activeTab.code.trimEnd() + '\n' + snippet + '\n';
    handleChangeCode(nextCode);
  };

  const handleDownloadHex = () => {
    if (!assembly || !assembly.success) return;
    const hexStr = generateIntelHex(assembly.entries);
    const baseName = activeTab.name.replace(/\.asm$/i, '');
    triggerDownload(`${baseName}.hex`, hexStr, 'text/plain;charset=utf-8');
    appendLog('info', `Exported Intel HEX (${baseName}.hex).`);
  };

  const handleDownloadBin = () => {
    if (!assembly || !assembly.success) return;
    const bin = generateFlatBinary(assembly.entries);
    const baseName = activeTab.name.replace(/\.asm$/i, '');
    triggerDownload(`${baseName}.bin`, bin.buffer as ArrayBuffer, 'application/octet-stream');
    appendLog('info', `Exported raw binary (${baseName}.bin, ${bin.length} bytes).`);
  };

  const handleEditMemoryByte = (address: number, value: number) => {
    const mem = debuggerRef.current.getActiveMemory();
    mem.writeByte(address, value, true);
    setMemoryVersion((v) => v + 1);
    appendLog(
      'info',
      `Memory [${formatHex(address, processor === '8085' ? 4 : 5)}H] updated to ${formatHex(value, 2)}H.`
    );
  };

  const handleJumpToLine = (line: number) => {
    setMobileView('editor');
    setFocusLineRequest({ line, nonce: Date.now() });
  };

  const defaultMemAddress =
    processor === '8085'
      ? assembly?.startAddress ?? 0x2000
      : physical8086Address(
          assembly?.codeSegment ?? 0x0700,
          assembly?.startAddress ?? 0x0100
        );

  const handleOwnerSignIn = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await signInWithGooglePopup();
      if (!isVerifiedOwnerUser(user)) {
        setAuthError(
          `Signed in as ${user.email ?? 'guest'}. Only the site owner can upload or manage PDFs.`
        );
      } else {
        appendLog('success', `Verified owner signed in (${user.email}).`);
      }
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.'
      );
    } finally {
      setAuthLoading(false);
    }
  }, [appendLog]);

  const handleOwnerSignOut = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOutOwner();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to sign out.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleLoadPdfBytes = useCallback(async (pdf: ReferencePdfRecord): Promise<ArrayBuffer> => {
    const buffer = await loadPdfBinaryFromStorage(pdf);
    setReferencePdfs((prev) =>
      prev.map((item) => (item.id === pdf.id && !item.data ? { ...item, data: buffer } : item))
    );
    return buffer;
  }, []);

  const handleUploadPdfs = useCallback(
    async (files: FileList | File[]): Promise<{ addedIds: string[]; errors: string[] }> => {
      if (!isVerifiedOwnerUser(auth.currentUser)) {
        return {
          addedIds: [],
          errors: ['Only the verified site owner can upload study PDFs.'],
        };
      }

      const fileArray = Array.from(files);
      const addedRecords: ReferencePdfRecord[] = [];
      const errors: string[] = [];

      for (const file of fileArray) {
        const validation = validatePdfFile(file);
        if (!validation.ok) {
          errors.push(validation.error);
          continue;
        }
        try {
          const data = await file.arrayBuffer();
          const saved = await uploadReferencePdfToStorage({
            name: file.name,
            size: file.size,
            processorTag: inferProcessorTag(file.name),
            addedAt: Date.now(),
            data,
          });
          addedRecords.push(saved);
        } catch (err) {
          errors.push(
            err instanceof Error
              ? `Failed to upload "${file.name}": ${err.message}`
              : `Failed to upload "${file.name}".`
          );
        }
      }

      if (addedRecords.length > 0) {
        setReferencePdfs((prev) => [...addedRecords, ...prev]);
        setSelectedPdfId(addedRecords[0].id);
        appendLog(
          'success',
          `Published ${addedRecords.length} study PDF${addedRecords.length === 1 ? '' : 's'} (${addedRecords.map((r) => r.name).join(', ')}).`
        );
      }

      return { addedIds: addedRecords.map((r) => r.id), errors };
    },
    [appendLog]
  );

  const handleDeletePdf = useCallback(async (id: string) => {
    if (!isVerifiedOwnerUser(auth.currentUser)) {
      setAuthError('Only the verified site owner can delete study PDFs.');
      return;
    }
    try {
      await deleteReferencePdfFromStorage(id);
      setReferencePdfs((prev) => {
        const next = prev.filter((p) => p.id !== id);
        setSelectedPdfId((curr) => (curr === id ? (next[0]?.id ?? null) : curr));
        return next;
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to delete PDF.');
    }
  }, []);

  const handleUpdatePdfTag = useCallback(async (id: string, tag: PdfProcessorTag) => {
    if (!isVerifiedOwnerUser(auth.currentUser)) {
      setAuthError('Only the verified site owner can edit PDF tags.');
      return;
    }
    try {
      await updateReferencePdfTagInStorage(id, tag);
      setReferencePdfs((prev) =>
        prev.map((p) => (p.id === id ? { ...p, processorTag: tag } : p))
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to update PDF tag.');
    }
  }, []);

  const handleOpenReferenceModal = useCallback(
    (tab: ReferenceModalTab = 'reference', pdfId?: string) => {
      setReferenceInitialTab(tab);
      if (pdfId) {
        setSelectedPdfId(pdfId);
      }
      setReferenceOpen(true);
    },
    []
  );

  return (
    <ErrorBoundary>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#F8FAFC] text-slate-900">
      <TopBar
        processor={processor}
        onSelectProcessor={handleSelectProcessor}
        onCompile={() => handleCompile(undefined, undefined, true)}
        onRun={handleRun}
        onStep={handleStep}
        onStepOver={handleStepOver}
        onPause={stopRunLoop}
        onReset={handleReset}
        speed={speed}
        onChangeSpeed={setSpeed}
        onDownloadHex={handleDownloadHex}
        onDownloadBin={handleDownloadBin}
        onOpenReference={() => handleOpenReferenceModal('reference')}
        compilePhase={compilePhase}
        isRunning={isRunning}
        isHalted={debuggerRef.current.isHalted()}
        hasStarted={hasStarted}
        hasCompiledCode={Boolean(assembly?.success)}
      />

      {/* Mobile View Switcher (< lg) */}
      <div className="flex lg:hidden border-b border-slate-200 bg-slate-100 px-2 py-1.5 gap-1">
        <button
          type="button"
          onClick={() => setMobileView('editor')}
          className={`flex-1 rounded py-1 text-xs font-semibold cursor-pointer transition-colors ${
            mobileView === 'editor'
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-600'
          }`}
        >
          Editor & Output
        </button>
        <button
          type="button"
          onClick={() => setMobileView('cpu')}
          className={`flex-1 rounded py-1 text-xs font-semibold cursor-pointer transition-colors ${
            mobileView === 'cpu'
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-600'
          }`}
        >
          CPU & Memory
        </button>
        <button
          type="button"
          onClick={() => {
            setMobileView('sidebar');
            setSidebarCollapsed(false);
          }}
          className={`flex-1 rounded py-1 text-xs font-semibold cursor-pointer transition-colors ${
            mobileView === 'sidebar'
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-600'
          }`}
        >
          Files & Examples
        </button>
      </div>

      {/* Main 3-Column IDE Workspace */}
      <main className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        <div
          className={`${
            mobileView === 'sidebar' ? 'flex w-full lg:w-auto' : 'hidden lg:flex'
          } h-full min-h-0`}
        >
          <Sidebar
            activeSection={sidebarSection}
            onSelectSection={setSidebarSection}
            collapsed={sidebarCollapsed && mobileView !== 'sidebar'}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            processor={processor}
            tabs={tabs}
            activeTabId={activeTab.id}
            onSelectTab={handleSelectTab}
            onCreateTab={handleCreateTab}
            onDeleteTab={handleCloseTab}
            onLoadExample={handleLoadExample}
            onInsertInstruction={(snippet) => handleInsertSnippet(snippet)}
            onOpenFullReference={() => handleOpenReferenceModal('reference')}
            referencePdfs={referencePdfs}
            onOpenPdfLibrary={(pdfId) => handleOpenReferenceModal('pdfs', pdfId)}
            isOwnerAdmin={isOwnerAdmin}
          />
        </div>

        {/* Center Editor + Bottom Panels */}
        <div
          className={`${
            mobileView === 'editor' ? 'flex' : 'hidden lg:flex'
          } flex-1 flex-col min-w-0 min-h-0`}
        >
          <EditorPane
            tabs={tabs}
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onCreateTab={handleCreateTab}
            onCloseTab={handleCloseTab}
            onChangeCode={handleChangeCode}
            onClearCode={handleClearCode}
            onSaveFile={handleSaveFile}
            onLoadFile={handleLoadFile}
            currentLine={currentLine}
            breakpoints={breakpoints}
            onToggleBreakpoint={handleToggleBreakpoint}
            diagnostics={diagnostics}
            focusLineRequest={focusLineRequest}
            compilePhase={compilePhase}
            isRunning={isRunning}
          />

          <BottomPanel
            activeTab={bottomTab}
            onSelectTab={setBottomTab}
            assembly={assembly}
            currentAddress={currentAddress}
            consoleLogs={consoleLogs}
            onClearConsole={() => setConsoleLogs([])}
            diagnostics={diagnostics}
            history={history}
            breakpoints={breakpoints}
            onToggleBreakpoint={handleToggleBreakpoint}
            onClearBreakpoints={handleClearBreakpoints}
            onJumpToLine={handleJumpToLine}
            onDownloadHex={handleDownloadHex}
            onDownloadBin={handleDownloadBin}
            compilePhase={compilePhase}
            compileNonce={compileNonce}
            isRunning={isRunning}
            outputPulseNonce={outputPulseNonce}
          />
        </div>

        {/* Right CPU Registers, Flags & Memory Inspector */}
        <div
          className={`${
            mobileView === 'cpu' ? 'flex w-full lg:w-auto' : 'hidden lg:flex'
          } h-full min-h-0`}
        >
          <CpuInspector
            processor={processor}
            state8085={state8085}
            state8086={state8086}
            memory={debuggerRef.current.getActiveMemory()}
            stackEntries={debuggerRef.current.getStackEntries(16)}
            changedRegisters={changedRegisters}
            changedFlags={changedFlags}
            defaultMemAddress={defaultMemAddress}
            memoryVersion={memoryVersion}
            onEditMemoryByte={handleEditMemoryByte}
            stepNonce={stepNonce}
            resetNonce={resetNonce}
            isRunning={isRunning}
            lastInstruction={lastInstruction}
          />
        </div>
      </main>

      <ReferenceModal
        open={referenceOpen}
        onClose={() => setReferenceOpen(false)}
        initialProcessor={processor}
        initialTab={referenceInitialTab}
        onInsertExample={handleInsertSnippet}
        pdfs={referencePdfs}
        pdfsLoading={pdfsLoading}
        isStaticLibrary={import.meta.env.PROD}
        selectedPdfId={selectedPdfId}
        onSelectPdf={setSelectedPdfId}
        onLoadPdfBytes={handleLoadPdfBytes}
        onUploadPdfs={handleUploadPdfs}
        onDeletePdf={handleDeletePdf}
        onUpdatePdfTag={handleUpdatePdfTag}
        isOwnerAdmin={isOwnerAdmin}
        authReady={authReady}
        authUserEmail={authUser?.email ?? null}
        authLoading={authLoading}
        authError={authError}
        onOwnerSignIn={handleOwnerSignIn}
        onOwnerSignOut={handleOwnerSignOut}
      />
      </div>
    </ErrorBoundary>
  );
}
