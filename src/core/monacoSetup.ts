import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { INSTRUCTION_DOCS_8085 } from './asm8085/instructions8085';
import { INSTRUCTION_DOCS_8086 } from './asm8086/instructions8086';

let initialized = false;

export function initMonacoStudio(): void {
  if (initialized) return;
  initialized = true;

  // Configure local Vite worker without any external CDN dependency
  (self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker() {
      return new editorWorker();
    },
  };

  loader.config({ monaco });

  // Register custom 8085 & 8086 languages
  monaco.languages.register({ id: 'asm8085' });
  monaco.languages.register({ id: 'asm8086' });

  const mnemonics8085 = [
    'MOV', 'MVI', 'LXI', 'LDA', 'STA', 'LHLD', 'SHLD', 'LDAX', 'STAX', 'XCHG',
    'ADD', 'ADC', 'ADI', 'ACI', 'SUB', 'SBB', 'SUI', 'SBI', 'INR', 'DCR', 'INX', 'DCX', 'DAD', 'DAA',
    'ANA', 'ANI', 'ORA', 'ORI', 'XRA', 'XRI', 'CMP', 'CPI', 'RLC', 'RRC', 'RAL', 'RAR', 'CMA', 'CMC', 'STC',
    'JMP', 'JZ', 'JNZ', 'JC', 'JNC', 'JP', 'JM', 'JPE', 'JPO',
    'CALL', 'CZ', 'CNZ', 'CC', 'CNC', 'CP', 'CM', 'CPE', 'CPO',
    'RET', 'RZ', 'RNZ', 'RC', 'RNC', 'RP', 'RM', 'RPE', 'RPO',
    'PCHL', 'RST', 'PUSH', 'POP', 'XTHL', 'SPHL', 'IN', 'OUT', 'EI', 'DI', 'HLT', 'NOP', 'RIM', 'SIM',
  ];

  const mnemonics8086 = [
    'MOV', 'XCHG', 'LEA', 'LDS', 'LES', 'PUSH', 'POP', 'PUSHF', 'POPF', 'LAHF', 'SAHF', 'XLAT', 'IN', 'OUT',
    'ADD', 'ADC', 'INC', 'SUB', 'SBB', 'DEC', 'NEG', 'CMP', 'MUL', 'IMUL', 'DIV', 'IDIV',
    'CBW', 'CWD', 'DAA', 'DAS', 'AAA', 'AAS', 'AAM', 'AAD',
    'NOT', 'AND', 'OR', 'XOR', 'TEST', 'SHL', 'SAL', 'SHR', 'SAR', 'ROL', 'ROR', 'RCL', 'RCR',
    'JMP', 'SHORT', 'NEAR', 'CALL', 'RET', 'RETF', 'IRET', 'INT', 'INTO',
    'JO', 'JNO', 'JB', 'JC', 'JNAE', 'JAE', 'JNB', 'JNC', 'JE', 'JZ', 'JNE', 'JNZ',
    'JBE', 'JNA', 'JA', 'JNBE', 'JS', 'JNS', 'JP', 'JPE', 'JNP', 'JPO', 'JL', 'JNGE', 'JGE', 'JNL', 'JLE', 'JNG', 'JG', 'JNLE',
    'LOOP', 'LOOPE', 'LOOPZ', 'LOOPNE', 'LOOPNZ', 'JCXZ',
    'REP', 'REPE', 'REPZ', 'REPNE', 'REPNZ',
    'MOVSB', 'MOVSW', 'CMPSB', 'CMPSW', 'SCASB', 'SCASW', 'LODSB', 'LODSW', 'STOSB', 'STOSW',
    'CLC', 'STC', 'CMC', 'CLD', 'STD', 'CLI', 'STI', 'HLT', 'NOP', 'WAIT', 'LOCK',
  ];

  const directives = ['ORG', 'DB', 'DW', 'DS', 'EQU', 'END', 'OFFSET', 'BYTE', 'WORD', 'PTR', 'DUP', 'PROC', 'ENDP'];
  const regs8085 = ['A', 'B', 'C', 'D', 'E', 'H', 'L', 'M', 'SP', 'PSW', 'BC', 'DE', 'HL'];
  const regs8086 = [
    'AX', 'BX', 'CX', 'DX', 'AL', 'AH', 'BL', 'BH', 'CL', 'CH', 'DL', 'DH',
    'SP', 'BP', 'SI', 'DI', 'CS', 'DS', 'ES', 'SS', 'IP',
  ];

  const createTokenizer = (mnemonics: string[], registers: string[]): monaco.languages.IMonarchLanguage => ({
    ignoreCase: true,
    keywords: mnemonics,
    directives,
    registers,
    tokenizer: {
      root: [
        [/;.*$/, 'comment'],
        [/^[A-Za-z_.$?][A-Za-z0-9_.$?]*:/, 'type.identifier'],
        [/"[^"]*"/, 'string'],
        [/'[^']*'/, 'string'],
        [/\b0x[0-9A-Fa-f]+\b/, 'number.hex'],
        [/\b[0-9][0-9A-Fa-f]*[Hh]\b/, 'number.hex'],
        [/\b[01]+[Bb]\b/, 'number.binary'],
        [/\b\d+\b/, 'number'],
        [
          /[A-Za-z_.$?][A-Za-z0-9_.$?]*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@directives': 'keyword.directive',
              '@registers': 'variable.predefined',
              '@default': 'identifier',
            },
          },
        ],
        [/[[\],:+\-]/, 'delimiter'],
      ],
    },
  });

  monaco.languages.setMonarchTokensProvider('asm8085', createTokenizer(mnemonics8085, regs8085));
  monaco.languages.setMonarchTokensProvider('asm8086', createTokenizer(mnemonics8086, regs8086));

  // Register autocomplete providers
  monaco.languages.registerCompletionItemProvider('asm8085', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const suggestions: monaco.languages.CompletionItem[] = [
        ...INSTRUCTION_DOCS_8085.map((doc) => ({
          label: doc.mnemonic.split(' / ')[0],
          kind: monaco.languages.CompletionItemKind.Keyword,
          detail: `${doc.syntax} (${doc.opcode})`,
          documentation: doc.description,
          insertText: doc.mnemonic.split(' / ')[0],
          range,
        })),
        ...regs8085.map((r) => ({
          label: r,
          kind: monaco.languages.CompletionItemKind.Variable,
          detail: '8085 Register',
          insertText: r,
          range,
        })),
        ...['ORG', 'DB', 'DW', 'EQU', 'END'].map((d) => ({
          label: d,
          kind: monaco.languages.CompletionItemKind.Module,
          detail: 'Assembler Directive',
          insertText: d,
          range,
        })),
      ];
      return { suggestions };
    },
  });

  monaco.languages.registerCompletionItemProvider('asm8086', {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const suggestions: monaco.languages.CompletionItem[] = [
        ...INSTRUCTION_DOCS_8086.map((doc) => ({
          label: doc.mnemonic.split(' / ')[0],
          kind: monaco.languages.CompletionItemKind.Keyword,
          detail: `${doc.syntax}`,
          documentation: doc.description,
          insertText: doc.mnemonic.split(' / ')[0],
          range,
        })),
        ...regs8086.map((r) => ({
          label: r,
          kind: monaco.languages.CompletionItemKind.Variable,
          detail: '8086 Register',
          insertText: r,
          range,
        })),
        ...['ORG', 'DB', 'DW', 'EQU', 'END', 'OFFSET', 'BYTE PTR', 'WORD PTR'].map((d) => ({
          label: d,
          kind: monaco.languages.CompletionItemKind.Module,
          detail: 'Assembler Directive',
          insertText: d,
          range,
        })),
      ];
      return { suggestions };
    },
  });

  monaco.editor.defineTheme('microlab-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
      { token: 'keyword', foreground: '0369A1', fontStyle: 'bold' },
      { token: 'keyword.directive', foreground: '7C3AED', fontStyle: 'bold' },
      { token: 'variable.predefined', foreground: 'B45309', fontStyle: 'bold' },
      { token: 'type.identifier', foreground: '047857', fontStyle: 'bold' },
      { token: 'number.hex', foreground: 'C2410C' },
      { token: 'number.binary', foreground: 'C2410C' },
      { token: 'number', foreground: 'C2410C' },
      { token: 'string', foreground: '15803D' },
    ],
    colors: {
      'editor.background': '#FFFFFF',
      'editor.foreground': '#0F172A',
      'editor.lineHighlightBackground': '#F8FAFC',
      'editorLineNumber.foreground': '#94A3B8',
      'editorLineNumber.activeForeground': '#334155',
      'editor.selectionBackground': '#DBEAFE',
      'editorCursor.foreground': '#0284C7',
      'editorGutter.background': '#F8FAFC',
    },
  });
}

export { monaco };
