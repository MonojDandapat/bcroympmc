import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import { INSTRUCTION_DOCS_8085 } from '../core/asm8085/instructions8085';
import { INSTRUCTION_DOCS_8086 } from '../core/asm8086/instructions8086';
import type { ProcessorType } from '../types/cpu';
import type { PdfProcessorTag, ReferencePdfRecord } from '../utils/pdfLibrary';
import { PdfReferencePane } from './PdfReferencePane';

export type ReferenceModalTab = 'reference' | 'pdfs' | 'scope' | 'setup';

interface ReferenceModalProps {
  open: boolean;
  onClose: () => void;
  initialProcessor: ProcessorType;
  initialTab?: ReferenceModalTab;
  onInsertExample: (snippet: string, processor: ProcessorType) => void;
  pdfs: ReferencePdfRecord[];
  pdfsLoading: boolean;
  isStaticLibrary: boolean;
  selectedPdfId: string | null;
  onSelectPdf: (id: string | null) => void;
  onLoadPdfBytes: (pdf: ReferencePdfRecord) => Promise<ArrayBuffer>;
  onUploadPdfs: (files: FileList | File[]) => Promise<{ addedIds: string[]; errors: string[] }>;
  onDeletePdf: (id: string) => Promise<void>;
  onUpdatePdfTag: (id: string, tag: PdfProcessorTag) => Promise<void>;
  isOwnerAdmin: boolean;
  authReady: boolean;
  authUserEmail: string | null;
  authLoading: boolean;
  authError: string | null;
  onOwnerSignIn: () => Promise<void>;
  onOwnerSignOut: () => Promise<void>;
}

export const ReferenceModal: React.FC<ReferenceModalProps> = ({
  open,
  onClose,
  initialProcessor,
  initialTab = 'reference',
  onInsertExample,
  pdfs,
  pdfsLoading,
  isStaticLibrary,
  selectedPdfId,
  onSelectPdf,
  onLoadPdfBytes,
  onUploadPdfs,
  onDeletePdf,
  onUpdatePdfTag,
  isOwnerAdmin,
  authReady,
  authUserEmail,
  authLoading,
  authError,
  onOwnerSignIn,
  onOwnerSignOut,
}) => {
  const [tab, setTab] = useState<ReferenceModalTab>(initialTab);
  const [procFilter, setProcFilter] = useState<ProcessorType>(initialProcessor);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setProcFilter(initialProcessor);
      setCategoryFilter('All');
      setTab(initialTab);
    }
  }, [open, initialProcessor, initialTab]);

  const docs = useMemo(() => {
    const list = procFilter === '8085' ? INSTRUCTION_DOCS_8085 : INSTRUCTION_DOCS_8086;
    const q = query.trim().toLowerCase();
    return list.filter((d) => {
      if (categoryFilter !== 'All' && d.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.mnemonic.toLowerCase().includes(q) ||
        d.syntax.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
      );
    });
  }, [procFilter, categoryFilter, query]);

  if (!open) return null;

  const categories = [
    'All',
    'Data Transfer',
    'Arithmetic',
    'Logical',
    'Branching',
    'Stack & I/O',
    ...(procFilter === '8086' ? ['String', 'Interrupt'] : []),
    'Control',
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ref-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4"
    >
      <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/image_2442cf6c.png"
              alt="Bcroympmc logo"
              className="h-5 w-auto object-contain shrink-0"
            />
            <h2 id="ref-modal-title" className="text-sm font-bold text-slate-900">
              Bcroympmc — Instruction Reference & Documentation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reference modal"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-5 py-2 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTab('reference')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'reference'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Instruction Reference
          </button>
          <button
            type="button"
            onClick={() => setTab('pdfs')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'pdfs'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            PDF Study Guides
            {pdfs.length > 0 && (
              <span
                className={`font-mono text-[10px] ${
                  tab === 'pdfs' ? 'text-sky-100' : 'text-sky-700'
                }`}
              >
                ({pdfs.length})
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('scope')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'scope'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Architecture & Supported Scope
          </button>
          <button
            type="button"
            onClick={() => setTab('setup')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              tab === 'setup'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Setup, VS Code & Deployment
          </button>
        </div>

        {/* Modal Content */}
        <div
          className={`flex-1 min-h-0 bg-white ${
            tab === 'pdfs' ? 'flex flex-col p-3 sm:p-4 overflow-y-auto md:overflow-hidden' : 'overflow-y-auto p-5'
          }`}
        >
          {tab === 'pdfs' && (
            <PdfReferencePane
              pdfs={pdfs}
              pdfsLoading={pdfsLoading}
              isStaticLibrary={isStaticLibrary}
              selectedPdfId={selectedPdfId}
              onSelectPdf={onSelectPdf}
              onLoadPdfBytes={onLoadPdfBytes}
              onUploadFiles={onUploadPdfs}
              onDeletePdf={onDeletePdf}
              onUpdateTag={onUpdatePdfTag}
              isOwnerAdmin={isOwnerAdmin}
              authReady={authReady}
              authUserEmail={authUserEmail}
              authLoading={authLoading}
              authError={authError}
              onOwnerSignIn={onOwnerSignIn}
              onOwnerSignOut={onOwnerSignOut}
            />
          )}
          {tab === 'reference' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex rounded-md border border-slate-200 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProcFilter('8085');
                      setCategoryFilter('All');
                    }}
                    className={`rounded px-3 py-1 text-xs font-semibold cursor-pointer ${
                      procFilter === '8085'
                        ? 'bg-white text-sky-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Intel 8085
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProcFilter('8086');
                      setCategoryFilter('All');
                    }}
                    className={`rounded px-3 py-1 text-xs font-semibold cursor-pointer ${
                      procFilter === '8086'
                        ? 'bg-white text-sky-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Intel 8086
                  </button>
                </div>

                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search instruction, syntax, or description..."
                    className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      categoryFilter === cat
                        ? 'border-sky-500 bg-sky-50 text-sky-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {docs.map((doc) => (
                  <div
                    key={`${doc.processor}-${doc.mnemonic}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-bold text-sky-700">
                          {doc.mnemonic}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">
                          · {doc.category}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertExample(doc.example, doc.processor);
                          onClose();
                        }}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-sky-600 hover:text-white hover:border-sky-600 transition-colors cursor-pointer shrink-0"
                      >
                        Insert Snippet
                      </button>
                    </div>

                    <div className="font-mono text-xs font-medium text-amber-700">
                      {doc.syntax}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-700">
                      {doc.description}
                    </p>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                      <div>
                        Opcode: <span className="font-mono font-medium text-emerald-700">{doc.opcode}</span>
                      </div>
                      <div>
                        Length: <span className="font-mono font-medium text-slate-900">{doc.bytes}</span>
                      </div>
                      <div>
                        Timing: <span className="font-mono font-medium text-slate-900">{doc.cycles}</span>
                      </div>
                      <div>
                        Flags: <span className="font-mono font-medium text-slate-900">{doc.flagsAffected}</span>
                      </div>
                    </div>
                    <pre className="rounded border border-slate-200 bg-slate-100 p-2 font-mono text-[11px] text-slate-800 overflow-x-auto">
                      {doc.example}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'scope' && (
            <div className="space-y-6 text-xs leading-relaxed text-slate-700 max-w-3xl">
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Intel 8085 Support (Complete 246 Documented Opcodes)
                </h3>
                <p>
                  Bcroympmc assembles and executes the complete documented 8085 instruction set across all 64KB memory addresses, including Data Transfer (MOV, MVI, LXI, LDA, STA, LHLD, SHLD, LDAX, STAX, XCHG), Arithmetic (ADD, ADC, ADI, ACI, SUB, SBB, SUI, SBI, INR, DCR, INX, DCX, DAD, DAA), Logical & Rotate (ANA, ANI, ORA, ORI, XRA, XRI, CMP, CPI, RLC, RRC, RAL, RAR, CMA, CMC, STC), Branching (JMP, Jcc, CALL, Ccc, RET, Rcc, PCHL, RST 0–7), Stack & I/O (PUSH, POP, XTHL, SPHL, IN, OUT), and Control (HLT, NOP, EI, DI, RIM, SIM), plus ORG, DB, DW, DS, EQU, and END directives.
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-900">Known 8085 Scope Boundaries:</strong> Hardware interrupt pins (TRAP, RST5.5/6.5/7.5, INTR) and serial SID/SOD hardware lines are not wired to external physical peripherals; RIM/SIM execute cleanly as state-safe no-ops. Undocumented 8085 opcodes (08H, 10H, 18H, 28H, 38H, CBH, D9H, DDH, EDH, FDH) are explicitly rejected with an invalid opcode error.
                </p>
              </section>

              <section className="space-y-2 border-t border-slate-200 pt-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Intel 8086 Support (Real ModR/M & 16-Bit Segmented Execution)
                </h3>
                <p>
                  The 8086 assembler performs multi-pass iterative label relaxation (up to 10 passes) and generates authentic Intel 8086 machine code bytes including segment override prefixes (26H/2EH/36H/3EH), ModR/M bytes, 8-bit/16-bit signed displacements, short (EBH), near (E9H), and far (EAH) jumps, near/far CALL/RET/RETF [imm16], LEA (with or without brackets), stack operations, string operations with REP/REPE/REPNE prefixes, shift/rotate by 1 or CL, BCD/ASCII adjustments, and MUL/IMUL/DIV/IDIV. The simulator fetches and decodes machine bytes directly from 1MB segmented memory (CS:IP, SS:SP, DS, ES) and supports DOS INT 21H console services (AH=02H, AH=09H, AH=4CH).
                </p>
                <p className="text-slate-600">
                  <strong className="text-slate-900">Known 8086 Scope Boundaries:</strong> ESC/coprocessor 8087 FPU instructions, 80186+/386+ extensions (such as PUSHA, POPA, PUSH imm, or SHL reg, imm != 1), and physical hardware IRQ controllers are unsupported and clearly flagged if encountered. Both assemblers support arithmetic expressions (+, -, *, /, %, &amp;, |, ^, parentheses, $, HIGH, LOW, OFFSET), ORG, EQU, DB (single/double-quoted strings &amp; DUP), DW, DS, and END [entry].
                </p>
              </section>
            </div>
          )}

          {tab === 'setup' && (
            <div className="space-y-5 text-xs leading-relaxed text-slate-700 max-w-3xl">
              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">Local Installation & Commands</h3>
                <pre className="rounded border border-slate-200 bg-slate-100 p-3 font-mono text-[11px] text-emerald-800 overflow-x-auto">
{`npm install
npm run dev      # Start the website at http://localhost:3000
npm run lint     # TypeScript type-check
npm test         # Run automated 8085 & 8086 unit test suites
npm run build    # Build the website into dist/
npm start        # Serve the built website and saved PDFs`}
                </pre>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">Step-by-Step VS Code Setup</h3>
                <ol className="list-decimal pl-5 space-y-1 text-slate-700">
                  <li>Open the project folder in Visual Studio Code (File → Open Folder).</li>
                  <li>Install recommended extensions: ESLint, Tailwind CSS IntelliSense, and TypeScript Vue/JS features.</li>
                  <li>Open the integrated terminal (<code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">Ctrl+`</code>) and run <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">npm install</code>.</li>
                  <li>Run <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">npm run dev</code> and open <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">http://localhost:3000</code>.</li>
                </ol>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">Online Deployment</h3>
                <p>
                  For Firebase Hosting, place public PDFs in <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">public/reference-pdfs/</code>, then run <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">npm run build</code> and <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">firebase deploy --only hosting</code>. Add more PDFs to that folder and deploy again to publish them. The deployed library is read-only; the local development server stores its uploads in <code className="font-mono text-sky-700 bg-sky-50 px-1 rounded">storage/reference-pdfs/</code>.
                </p>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
