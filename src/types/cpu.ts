export type ProcessorType = '8085' | '8086';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface AssemblyDiagnostic {
  line: number;
  column?: number;
  message: string;
  severity: DiagnosticSeverity;
}

export interface MachineCodeEntry {
  address: number;
  segment?: number;
  offset?: number;
  bytes: number[];
  hex: string;
  sourceLine: number;
  instruction: string;
  length: number;
  isDirective?: boolean;
}

export interface SymbolEntry {
  name: string;
  address: number;
  segment?: number;
  offset?: number;
  kind: 'label' | 'equ' | 'var';
  line: number;
}

export interface AssemblyResult {
  processor: ProcessorType;
  success: boolean;
  entries: MachineCodeEntry[];
  symbols: SymbolEntry[];
  diagnostics: AssemblyDiagnostic[];
  startAddress: number;
  codeSegment?: number;
  dataSegment?: number;
  totalBytes: number;
  lineToAddress: Record<number, number>;
  addressToLine: Record<number, number>;
}

export interface Flags8085 {
  S: boolean;  // Sign (bit 7)
  Z: boolean;  // Zero (bit 6)
  AC: boolean; // Auxiliary Carry (bit 4)
  P: boolean;  // Parity (bit 2, 1 = even parity)
  CY: boolean; // Carry (bit 0)
}

export interface Cpu8085State {
  A: number;
  B: number;
  C: number;
  D: number;
  E: number;
  H: number;
  L: number;
  SP: number;
  PC: number;
  flags: Flags8085;
  halted: boolean;
  interruptsEnabled: boolean;
  cycles: number;
  instructionsExecuted: number;
}

export interface Flags8086 {
  CF: boolean; // Bit 0
  PF: boolean; // Bit 2
  AF: boolean; // Bit 4
  ZF: boolean; // Bit 6
  SF: boolean; // Bit 7
  TF: boolean; // Bit 8
  IF: boolean; // Bit 9
  DF: boolean; // Bit 10
  OF: boolean; // Bit 11
}

export interface Cpu8086State {
  AX: number;
  BX: number;
  CX: number;
  DX: number;
  SP: number;
  BP: number;
  SI: number;
  DI: number;
  IP: number;
  CS: number;
  DS: number;
  ES: number;
  SS: number;
  flags: Flags8086;
  halted: boolean;
  cycles: number;
  instructionsExecuted: number;
}

export interface ExecutionHistoryEntry {
  step: number;
  address: number;
  addressFormatted: string;
  instruction: string;
  bytesHex: string;
  changedRegisters: string[];
  changedFlags: string[];
  note?: string;
}

export interface ConsoleLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error' | 'output';
  message: string;
}

export interface SourceFileTab {
  id: string;
  name: string;
  processor: ProcessorType;
  code: string;
  dirty: boolean;
  lastCompiledSuccess?: boolean;
}

export interface InstructionDoc {
  mnemonic: string;
  processor: ProcessorType;
  category:
    | 'Data Transfer'
    | 'Arithmetic'
    | 'Logical'
    | 'Branching'
    | 'Stack & I/O'
    | 'String'
    | 'Control'
    | 'Interrupt';
  syntax: string;
  description: string;
  opcode: string;
  bytes: string;
  cycles: string;
  flagsAffected: string;
  example: string;
}

export type ExecutionSpeed = 'instant' | 'fast' | 'normal' | 'slow';

export type ExampleCategory =
  | 'Addition'
  | 'Subtraction'
  | 'Multiplication'
  | 'Division'
  | 'Largest in Array'
  | 'Smallest in Array'
  | 'Sorting'
  | 'Array Sum'
  | 'Block Transfer'
  | 'Positive & Negative'
  | 'Even & Odd'
  | 'Factorial'
  | 'Fibonacci'
  | 'Array Search'
  | 'Loops & Nested Loops'
  | 'Stack Operations'
  | 'Subroutines'
  | 'Conditional Branching'
  | 'String Operations'
  | 'Memory Operations';

export interface ExampleProgram {
  id: string;
  title: string;
  processor: ProcessorType;
  category: ExampleCategory;
  description: string;
  expectedSummary: string;
  code: string;
}
