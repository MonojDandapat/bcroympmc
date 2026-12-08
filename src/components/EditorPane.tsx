import React, { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as monacoType from 'monaco-editor';
import { FileCode, FolderUp, Plus, Save, Trash, X } from 'lucide-react';
import { initMonacoStudio, monaco } from '../core/monacoSetup';
import type { AssemblyDiagnostic, SourceFileTab } from '../types/cpu';
import type { CompilePhase } from './TopBar';

initMonacoStudio();

interface EditorPaneProps {
  tabs: SourceFileTab[];
  activeTab: SourceFileTab;
  onSelectTab: (id: string) => void;
  onCreateTab: () => void;
  onCloseTab: (id: string) => void;
  onChangeCode: (code: string) => void;
  onClearCode: () => void;
  onSaveFile: () => void;
  onLoadFile: (filename: string, content: string) => void;
  currentLine: number | null;
  breakpoints: Set<number>;
  onToggleBreakpoint: (line: number) => void;
  diagnostics: AssemblyDiagnostic[];
  focusLineRequest: { line: number; nonce: number } | null;
  compilePhase?: CompilePhase;
  isRunning?: boolean;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  tabs,
  activeTab,
  onSelectTab,
  onCreateTab,
  onCloseTab,
  onChangeCode,
  onClearCode,
  onSaveFile,
  onLoadFile,
  currentLine,
  breakpoints,
  onToggleBreakpoint,
  diagnostics,
  focusLineRequest,
  compilePhase = 'idle',
  isRunning = false,
}) => {
  const editorRef = useRef<monacoType.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<monacoType.editor.IEditorDecorationsCollection | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onToggleBreakpointRef = useRef(onToggleBreakpoint);
  onToggleBreakpointRef.current = onToggleBreakpoint;

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    decorationsRef.current = editor.createDecorationsCollection([]);

    editor.onMouseDown((e) => {
      if (
        e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN ||
        e.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
      ) {
        const line = e.target.position?.lineNumber;
        if (line) {
          onToggleBreakpointRef.current(line);
        }
      }
    });
  };

  // Sync error/warning markers in Monaco
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;

    const markers: monacoType.editor.IMarkerData[] = diagnostics.map((d) => ({
      severity:
        d.severity === 'error'
          ? monaco.MarkerSeverity.Error
          : d.severity === 'warning'
          ? monaco.MarkerSeverity.Warning
          : monaco.MarkerSeverity.Info,
      startLineNumber: Math.max(1, d.line),
      startColumn: 1,
      endLineNumber: Math.max(1, d.line),
      endColumn: model.getLineMaxColumn(Math.min(Math.max(1, d.line), model.getLineCount())),
      message: d.message,
    }));

    monaco.editor.setModelMarkers(model, 'microlab-asm', markers);
  }, [diagnostics, activeTab.id]);

  // Sync breakpoints, current instruction line, and error line decorations
  useEffect(() => {
    const editor = editorRef.current;
    const coll = decorationsRef.current;
    if (!editor || !coll) return;
    const model = editor.getModel();
    if (!model) return;
    const maxLine = model.getLineCount();

    const decos: monacoType.editor.IModelDeltaDecoration[] = [];

    breakpoints.forEach((line) => {
      if (line >= 1 && line <= maxLine) {
        decos.push({
          range: new monaco.Range(line, 1, line, 1),
          options: {
            isWholeLine: false,
            glyphMarginClassName: 'microlab-breakpoint-glyph',
            glyphMarginHoverMessage: { value: `Breakpoint at line ${line}` },
          },
        });
      }
    });

    if (currentLine !== null && currentLine >= 1 && currentLine <= maxLine) {
      decos.push({
        range: new monaco.Range(currentLine, 1, currentLine, 1),
        options: {
          isWholeLine: true,
          className: 'microlab-current-line',
          glyphMarginClassName: 'microlab-current-glyph',
          glyphMarginHoverMessage: { value: `Next instruction to execute (line ${currentLine})` },
        },
      });
    }

    diagnostics
      .filter((d) => d.severity === 'error' && d.line >= 1 && d.line <= maxLine)
      .forEach((d) => {
        decos.push({
          range: new monaco.Range(d.line, 1, d.line, 1),
          options: {
            isWholeLine: true,
            className: 'microlab-error-line',
          },
        });
      });

    coll.set(decos);
  }, [breakpoints, currentLine, diagnostics, activeTab.id]);

  // Reveal line when user clicks an error or machine-code row
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !focusLineRequest) return;
    editor.revealLineInCenter(focusLineRequest.line);
    editor.setPosition({ lineNumber: focusLineRequest.line, column: 1 });
    editor.focus();
  }, [focusLineRequest]);

  // Reveal current execution line during stepping
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || currentLine === null) return;
    editor.revealLineInCenterIfOutsideViewport(currentLine);
  }, [currentLine]);

  return (
    <section
      aria-label="Assembly Code Editor"
      className="flex flex-1 flex-col min-w-0 min-h-0 bg-white"
    >
      {/* Editor Tab Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100 px-2">
        <div className="flex flex-1 min-w-0 items-center overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                className={`group flex items-center gap-1.5 border-r border-slate-200 px-3 py-2 text-xs transition-colors shrink-0 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-[inset_0_2px_0_#0284C7]'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className="flex items-center gap-1.5 cursor-pointer"
                >
                  <FileCode className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                  <span className="font-medium whitespace-nowrap">
                    {tab.name}
                    {tab.dirty ? ' *' : ''}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {tab.processor}
                  </span>
                </button>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close tab ${tab.name}`}
                    onClick={() => onCloseTab(tab.id)}
                    className="ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={onCreateTab}
            aria-label="New editor tab"
            title="New Assembly File"
            className="flex items-center justify-center px-2.5 py-2 text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Editor File Actions */}
        <div className="flex items-center gap-1 py-1 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".asm,.s,.txt"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  onLoadFile(file.name, reader.result);
                }
              };
              reader.readAsText(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Load .asm source file from disk"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderUp className="h-3 w-3" aria-hidden="true" />
            Load
          </button>
          <button
            type="button"
            onClick={onSaveFile}
            title="Download .asm source file"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3 w-3" aria-hidden="true" />
            Save
          </button>
          <button
            type="button"
            onClick={onClearCode}
            title="Clear current editor buffer"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-rose-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash className="h-3 w-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      {/* Monaco Editor Surface */}
      <div className="relative flex-1 min-h-[240px] bg-white" data-testid="monaco-editor-container">
        {(compilePhase === 'compiling' || isRunning) && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] overflow-hidden bg-slate-100"
          >
            <div
              className={`h-full w-1/2 rounded-full animate-compile-bar ${
                compilePhase === 'compiling' ? 'bg-sky-500' : 'bg-emerald-500'
              }`}
            />
          </div>
        )}
        <Editor
          height="100%"
          language={activeTab.processor === '8085' ? 'asm8085' : 'asm8086'}
          theme="microlab-light"
          value={activeTab.code}
          onChange={(val) => onChangeCode(val ?? '')}
          onMount={handleMount}
          options={{
            fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
            fontSize: 13,
            lineHeight: 21,
            minimap: { enabled: false },
            glyphMargin: true,
            lineNumbers: 'on',
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            insertSpaces: true,
            autoIndent: 'full',
            renderLineHighlight: 'line',
            scrollbar: {
              verticalScrollbarSize: 8,
              horizontalScrollbarSize: 8,
            },
          }}
        />
      </div>
    </section>
  );
};
