# Bcroympmc — Online 8085 & 8086 Assembly Compiler and Simulator

Bcroympmc is a browser-based Intel 8085 and Intel 8086 assembly compiler, real hexadecimal machine code generator, CPU simulator, and interactive debugger built with React, TypeScript, Vite, Tailwind CSS, and Monaco Editor.

## Project Structure

```text
src/
├── components/
│   ├── BottomPanel.tsx         # Machine Code table, Console (+ Program Output filter), Problems, History, Breakpoints
│   ├── CpuInspector.tsx        # 8085/8086 Registers, Flags, Live Stack Viewer, and Hex Memory Viewer
│   ├── EditorPane.tsx          # Multi-tab Monaco Editor with syntax highlighting, .asm Load/Save, & gutter breakpoints
│   ├── ReferenceModal.tsx      # Searchable Instruction Reference, Scope & Setup Guide
│   ├── Sidebar.tsx             # Files, 40 Sample Programs (20 categories per CPU), and Quick Reference
│   └── TopBar.tsx              # Processor switcher (8085/8086), Compile/Run/Step Over/Step/Reset, Speed selector, Export
├── core/
│   ├── asm8085/
│   │   ├── assembler8085.ts    # Two-pass Intel 8085 assembler
│   │   ├── assembler8085.test.ts
│   │   └── instructions8085.ts # Complete 246 documented 8085 opcode metadata & docs
│   ├── asm8086/
│   │   ├── assembler8086.ts    # Multi-pass Intel 8086 assembler with ModR/M & jump relaxation
│   │   ├── assembler8086.test.ts
│   │   └── instructions8086.ts # Intel 8086 register encodings & instruction docs
│   ├── sim8085/
│   │   └── emulator8085.ts     # Intel 8085 CPU emulator (A,B,C,D,E,H,L,SP,PC + 5 flags)
│   ├── sim8086/
│   │   └── emulator8086.ts     # Binary-decoding Intel 8086 CPU emulator (1MB segmented memory)
│   ├── debugger.ts             # DebuggerSession unifying compile, step, stepOver, run, stack view, breakpoints
│   ├── debugger.test.ts
│   ├── flags.ts                # Exact 8-bit and 16-bit flag computations
│   ├── lexer.ts                # Shared assembly lexer (comments, numeric radices, string literals)
│   ├── lexer.test.ts
│   ├── memory.ts               # 64KB / 1MB memory manager, Intel HEX & flat BIN exporters
│   ├── monacoSetup.ts          # Local bundled Monaco Editor language definitions & light theme
│   └── parser.ts               # Recursive-descent expression evaluator (+,-,*,/,%,&,|,^,$,HIGH,LOW,OFFSET)
├── data/
│   ├── examples.ts             # 40 verified sample programs across 20 categories for 8085 & 8086
│   └── examples.test.ts
├── types/
│   └── cpu.ts                  # Shared TypeScript interfaces
└── App.tsx                     # Root IDE workspace
```

## Installation & Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Study PDFs are stored as files in
`storage/reference-pdfs/`. PDFs copied into that folder are picked up automatically; the app
creates a small JSON sidecar for each one with its display name and tag. No database is used for
the PDF library.

## Step-by-Step VS Code Setup

1. Open Visual Studio Code and choose **File -> Open Folder...**, selecting this repository folder.
2. Install recommended extensions: **ESLint**, **Tailwind CSS IntelliSense**, and **TypeScript**.
3. Open the VS Code integrated terminal (`Ctrl + \`` or **Terminal -> New Terminal**).
4. Run `npm install` to install dependencies.
5. Run `npm run dev` to launch the Vite development server on port `3000`.

## Running Tests & Type Checks

```bash
npm run lint
npm test
```

## Building & Deploying Online

The editor runs in the browser. PDF uploads need the included Node server so it can save files
in `storage/reference-pdfs/` and serve them to every visitor. Firebase is used only for Google
sign-in to allow the site owner to manage PDFs.

```bash
npm run build
npm start
```

Deploy the project to a Node.js host that keeps the `storage/reference-pdfs/` folder between
restarts. Set the start command to `npm start` and the build command to `npm run build`. If the
host provides a persistent disk, set `PDF_STORAGE_DIR` to its mounted folder. Static-only hosting
such as GitHub Pages cannot accept uploads or save files. On hosts with temporary filesystems,
uploaded PDFs may disappear when the server restarts.

The PDF list and viewing links are public. Upload, tag editing, and deletion require the verified
site owner Google account. Set `FIREBASE_PROJECT_ID` if deploying with a different Firebase Auth
project.

## Supported Scope & Documented Limitations

- **Intel 8085**: All 246 documented opcodes, 64KB memory, live stack inspection, flags (`S, Z, AC, P, CY`), `IN`/`OUT` virtual ports, arithmetic operand expressions (`+`, `-`, `*`, `/`, `%`, `&`, `|`, `^`, `$`, `HIGH`, `LOW`), and directives (`ORG`, `DB`, `DW`, `DS`, `EQU`, `END [entry]`). Hardware interrupt pins (`TRAP`, `RST 5.5/6.5/7.5`, `INTR`) and physical serial lines (`SID`/`SOD`) are not wired to external hardware peripherals; `RIM`/`SIM` execute safely as no-ops. Undocumented opcodes are rejected explicitly.
- **Intel 8086**: Genuine ModR/M encoding, 8/16-bit registers, segment registers & override prefixes (`ES:/CS:/SS:/DS:`), direct/indirect/based-indexed addressing with 8/16-bit displacements, bracketless and bracketed `LEA`/`LDS`/`LES`, short/near/FAR jumps and calls (`JMP FAR`, `CALL FAR`, `RETF [imm16]`), `PUSH`/`POP`, string operations (`REP`/`REPE`/`REPNE` + `MOVS`/`CMPS`/`SCAS`/`LODS`/`STOS`), `MUL`/`IMUL`/`DIV`/`IDIV`, shifts/rotates (`1` or `CL`), BCD/ASCII adjustments, operand expressions, and `INT 21H` (`AH=02H`, `09H`, `4CH`). Later 80186+/386+ instructions (e.g., `PUSHA`, `SHL AX, 4`, 32-bit registers) and 8087 FPU (`ESC`) instructions are intentionally rejected to preserve authentic Intel 8086 compliance.
