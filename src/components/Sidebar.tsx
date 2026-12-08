import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  FileCode,
  FileText,
  FileUp,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { INSTRUCTION_DOCS_8085 } from '../core/asm8085/instructions8085';
import { INSTRUCTION_DOCS_8086 } from '../core/asm8086/instructions8086';
import { EXAMPLE_PROGRAMS } from '../data/examples';
import type { ExampleProgram, InstructionDoc, ProcessorType, SourceFileTab } from '../types/cpu';
import type { ReferencePdfRecord } from '../utils/pdfLibrary';

export type SidebarSection = 'files' | 'examples' | 'reference';

interface SidebarProps {
  activeSection: SidebarSection;
  onSelectSection: (section: SidebarSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  processor: ProcessorType;
  tabs: SourceFileTab[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCreateTab: () => void;
  onDeleteTab: (id: string) => void;
  onLoadExample: (example: ExampleProgram) => void;
  onInsertInstruction: (snippet: string) => void;
  onOpenFullReference: () => void;
  referencePdfs: ReferencePdfRecord[];
  onOpenPdfLibrary: (pdfId?: string) => void;
  isOwnerAdmin: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  processor,
  tabs,
  activeTabId,
  onSelectTab,
  onCreateTab,
  onDeleteTab,
  onLoadExample,
  onInsertInstruction,
  onOpenFullReference,
  referencePdfs,
  onOpenPdfLibrary,
  isOwnerAdmin,
}) => {
  const [exampleQuery, setExampleQuery] = useState('');
  const [refQuery, setRefQuery] = useState('');

  const filteredExamples = useMemo(() => {
    const q = exampleQuery.trim().toLowerCase();
    return EXAMPLE_PROGRAMS.filter((ex) => {
      if (ex.processor !== processor) return false;
      if (!q) return true;
      return (
        ex.title.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q)
      );
    });
  }, [processor, exampleQuery]);

  const filteredDocs = useMemo(() => {
    const list: InstructionDoc[] =
      processor === '8085' ? INSTRUCTION_DOCS_8085 : INSTRUCTION_DOCS_8086;
    const q = refQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (d) =>
        d.mnemonic.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
    );
  }, [processor, refQuery]);

  const handleNavClick = (section: SidebarSection) => {
    if (activeSection === section && !collapsed) {
      onToggleCollapse();
    } else {
      onSelectSection(section);
      if (collapsed) onToggleCollapse();
    }
  };

  return (
    <aside className="flex h-full shrink-0 border-r border-slate-200 bg-[#F8FAFC]">
      {/* Activity Bar */}
      <nav
        aria-label="IDE sidebar navigation"
        className="flex w-12 flex-col items-center gap-2 border-r border-slate-200 bg-slate-100 py-3"
      >
        <button
          type="button"
          aria-label="Workspace Files"
          title="Workspace Files"
          onClick={() => handleNavClick('files')}
          className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
            activeSection === 'files' && !collapsed
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-500 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <FolderOpen className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Example Programs"
          title="Example Programs"
          onClick={() => handleNavClick('examples')}
          className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
            activeSection === 'examples' && !collapsed
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-500 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <Code2 className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Instruction Reference"
          title="Instruction Quick Reference"
          onClick={() => handleNavClick('reference')}
          className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
            activeSection === 'reference' && !collapsed
              ? 'bg-white text-sky-700 shadow-xs border border-slate-200'
              : 'text-slate-500 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
        </button>
      </nav>

      {/* Collapsible Drawer Content */}
      {!collapsed && (
        <div className="flex w-64 flex-col h-full overflow-hidden">
          {activeSection === 'files' && (
            <>
              <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 bg-white/60">
                <h2 className="text-xs font-semibold tracking-wide text-slate-700">
                  Workspace Files
                </h2>
                <button
                  type="button"
                  onClick={onCreateTab}
                  aria-label="Create new assembly file"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {tabs.map((tab) => {
                  const isActive = tab.id === activeTabId;
                  return (
                    <div
                      key={tab.id}
                      className={`group flex items-center justify-between rounded-md px-2.5 py-2 text-xs transition-colors ${
                        isActive
                          ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                          : 'text-slate-600 hover:bg-white/80 hover:text-slate-900 border border-transparent'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectTab(tab.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <FileCode className="h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                        <span className="truncate font-medium">
                          {tab.name}
                          {tab.dirty ? ' *' : ''}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] text-slate-500">
                          {tab.processor}
                        </span>
                        {tabs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteTab(tab.id)}
                            aria-label={`Close ${tab.name}`}
                            className="rounded p-0.5 text-slate-400 hover:text-rose-600 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {activeSection === 'examples' && (
            <>
              <div className="border-b border-slate-200 px-3 py-2.5 space-y-2 bg-white/60">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold tracking-wide text-slate-700">
                    {processor} Sample Programs
                  </h2>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {filteredExamples.length}
                  </span>
                </div>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={exampleQuery}
                    onChange={(e) => setExampleQuery(e.target.value)}
                    placeholder="Filter examples..."
                    aria-label="Filter sample programs"
                    className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {filteredExamples.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => onLoadExample(ex)}
                    className="w-full rounded-md border border-slate-200 bg-white p-2.5 text-left hover:border-sky-400 hover:bg-sky-50/40 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-900">
                      {ex.title}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-sky-700">
                      {ex.category}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                      {ex.description}
                    </p>
                    <div className="mt-1.5 font-mono text-[10px] text-emerald-700">
                      {ex.expectedSummary}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {activeSection === 'reference' && (
            <>
              <div className="border-b border-slate-200 px-3 py-2.5 space-y-2 bg-white/60">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold tracking-wide text-slate-700">
                    {processor} Instructions
                  </h2>
                  <button
                    type="button"
                    onClick={onOpenFullReference}
                    className="text-[11px] font-medium text-sky-700 hover:underline cursor-pointer"
                  >
                    Expand
                  </button>
                </div>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={refQuery}
                    onChange={(e) => setRefQuery(e.target.value)}
                    placeholder="Search mnemonic..."
                    aria-label="Search instruction reference"
                    className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div className="rounded-md border border-slate-200 bg-white p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                      <FileText className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                      Study PDFs ({referencePdfs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenPdfLibrary()}
                      className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 transition-colors cursor-pointer"
                    >
                      {isOwnerAdmin ? (
                        <FileUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                      )}
                      {isOwnerAdmin
                        ? referencePdfs.length === 0
                          ? 'Upload PDF'
                          : 'Manage'
                        : referencePdfs.length === 0
                        ? 'Open Library'
                        : 'Browse'}
                    </button>
                  </div>
                  {referencePdfs.slice(0, 2).map((pdf) => (
                    <button
                      key={pdf.id}
                      type="button"
                      onClick={() => onOpenPdfLibrary(pdf.id)}
                      className="flex w-full items-center gap-1.5 truncate rounded px-1.5 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-50 hover:text-sky-700 cursor-pointer"
                    >
                      <FileText className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate">{pdf.name}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {filteredDocs.map((doc) => (
                  <div
                    key={`${doc.processor}-${doc.mnemonic}`}
                    className="rounded-md border border-slate-200 bg-white p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-sky-700">
                        {doc.mnemonic}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {doc.bytes} · {doc.cycles}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-amber-700">
                      {doc.syntax}
                    </div>
                    <p className="text-[11px] leading-snug text-slate-600">
                      {doc.description}
                    </p>
                    <div className="pt-1 flex items-center justify-between text-[10px] text-slate-500">
                      <span>Flags: {doc.flagsAffected}</span>
                      <button
                        type="button"
                        onClick={() => onInsertInstruction(doc.example)}
                        className="font-medium text-sky-700 hover:text-sky-900 cursor-pointer"
                      >
                        Insert
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
