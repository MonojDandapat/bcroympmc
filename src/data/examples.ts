import type { ExampleProgram } from '../types/cpu';

export const EXAMPLE_PROGRAMS: ExampleProgram[] = [
  // ===================== 8085 EXAMPLES (ALL 20 CATEGORIES) =====================
  {
    id: '8085-add',
    title: 'Addition of Two 8-Bit Numbers',
    processor: '8085',
    category: 'Addition',
    description: 'Loads two bytes from memory, adds them, and stores both the 8-bit sum and carry bit.',
    expectedSummary: 'A = 00H (after save), [2502H] = 81H, [2503H] = 00H',
    code: `; 8085: Addition of Two Numbers with Carry
        ORG 2000H
        LXI H, 2500H    ; Point HL to first operand
        MOV A, M        ; A <- [2500H] (3AH)
        INX H           ; Point HL to 2501H
        ADD M           ; A <- A + [2501H] (3AH + 47H = 81H)
        MVI C, 00H      ; Clear carry counter
        JNC SAVE        ; Skip if no carry
        INR C           ; C <- 01H on carry
SAVE:   STA 2502H       ; Store sum at 2502H
        MOV A, C
        STA 2503H       ; Store carry at 2503H
        HLT

        ORG 2500H
        DB 3AH, 47H
        END`,
  },
  {
    id: '8085-sub',
    title: 'Subtraction of Two 8-Bit Numbers',
    processor: '8085',
    category: 'Subtraction',
    description: 'Subtracts two 8-bit values and records borrow flag state in register B.',
    expectedSummary: 'A = 34H, B = 00H, [2502H] = 34H',
    code: `; 8085: Subtraction of Two Numbers
        ORG 2000H
        MVI A, 52H      ; Minuend = 52H (82)
        MVI C, 1EH      ; Subtrahend = 1EH (30)
        MVI B, 00H      ; Borrow flag indicator
        SUB C           ; A <- 52H - 1EH = 34H
        JNC STORE
        INR B           ; Set B=1 if borrow occurred
        CMA             ; Two's complement magnitude
        ADI 01H
STORE:  STA 2502H       ; Save difference at 2502H
        HLT
        END`,
  },
  {
    id: '8085-mul',
    title: 'Multiplication (Repeated Addition)',
    processor: '8085',
    category: 'Multiplication',
    description: 'Multiplies two 8-bit unsigned integers (12 x 5 = 60) with 16-bit accumulation.',
    expectedSummary: 'HL = 003CH (60), [2502H..2503H] = 3CH, 00H',
    code: `; 8085: Multiplication via Repeated Addition
        ORG 2000H
        MVI D, 00H
        MVI E, 0CH      ; Multiplicand = 12 (0CH)
        MVI C, 05H      ; Multiplier = 5 (05H)
        LXI H, 0000H    ; 16-bit product accumulator
LOOP:   MOV A, C
        CPI 00H
        JZ DONE
        DAD D           ; HL <- HL + DE
        DCR C
        JMP LOOP
DONE:   SHLD 2502H      ; Store 16-bit product at 2502H
        HLT
        END`,
  },
  {
    id: '8085-div',
    title: 'Division (Repeated Subtraction)',
    processor: '8085',
    category: 'Division',
    description: 'Divides 41 (29H) by 6 (06H) producing Quotient = 6 and Remainder = 5.',
    expectedSummary: '[2502H] = 06H (Quotient), [2503H] = 05H (Remainder)',
    code: `; 8085: Division (41 / 6 = 6 rem 5)
        ORG 2000H
        MVI A, 29H      ; Dividend = 41
        MVI B, 06H      ; Divisor = 6
        MVI C, 00H      ; Quotient = 0
DIVLP:  CMP B           ; Compare A with divisor B
        JC DONE         ; If A < B, division complete
        SUB B           ; A <- A - B
        INR C           ; Increment quotient
        JMP DIVLP
DONE:   STA 2503H       ; Store remainder at 2503H
        MOV A, C
        STA 2502H       ; Store quotient at 2502H
        HLT
        END`,
  },
  {
    id: '8085-largest',
    title: 'Largest Number in Array',
    processor: '8085',
    category: 'Largest in Array',
    description: 'Scans a 5-element byte array at 2400H and stores the largest element at 2410H.',
    expectedSummary: 'A = 9AH, [2410H] = 9AH',
    code: `; 8085: Largest Number in Array
        ORG 2000H
        LXI H, 2400H    ; Array base address
        MVI C, 04H      ; Remaining comparisons = N - 1
        MOV A, M        ; Initial max = arr[0]
SCAN:   INX H
        CMP M           ; Compare max with arr[i]
        JNC SKIP        ; Keep max if A >= M
        MOV A, M        ; Update max
SKIP:   DCR C
        JNZ SCAN
        STA 2410H       ; Store largest at 2410H
        HLT

        ORG 2400H
        DB 12H, 7BH, 34H, 9AH, 45H
        END`,
  },
  {
    id: '8085-smallest',
    title: 'Smallest Number in Array',
    processor: '8085',
    category: 'Smallest in Array',
    description: 'Scans a 5-element byte array at 2400H and stores the smallest value at 2410H.',
    expectedSummary: 'A = 09H, [2410H] = 09H',
    code: `; 8085: Smallest Number in Array
        ORG 2000H
        LXI H, 2400H    ; Array base address
        MVI C, 04H      ; N - 1 comparisons
        MOV A, M        ; Initial min = arr[0]
SCAN:   INX H
        CMP M           ; Compare min with arr[i]
        JC KEEP         ; Keep min if A < M
        MOV A, M        ; Update min
KEEP:   DCR C
        JNZ SCAN
        STA 2410H       ; Store smallest at 2410H
        HLT

        ORG 2400H
        DB 42H, 15H, 09H, 31H, 22H
        END`,
  },
  {
    id: '8085-sort',
    title: 'Sorting Numbers (Bubble Sort)',
    processor: '8085',
    category: 'Sorting',
    description: 'Sorts a 5-byte array at 2400H in ascending order using nested Bubble Sort.',
    expectedSummary: 'Memory [2400H..2404H] = 09H, 15H, 22H, 31H, 42H',
    code: `; 8085: Bubble Sort (5 bytes ascending)
        ORG 2000H
        MVI B, 04H      ; Outer pass count = N - 1
OUTER:  LXI H, 2400H    ; Reset array pointer
        MVI C, 04H      ; Inner comparisons = 4
INNER:  MOV A, M        ; A <- arr[i]
        INX H
        CMP M           ; Compare arr[i] with arr[i+1]
        JC NOSWAP       ; If arr[i] < arr[i+1], no swap
        JZ NOSWAP
        MOV D, M        ; Swap arr[i] and arr[i+1]
        MOV M, A
        DCX H
        MOV M, D
        INX H
NOSWAP: DCR C
        JNZ INNER
        DCR B
        JNZ OUTER
        HLT

        ORG 2400H
        DB 42H, 15H, 09H, 31H, 22H
        END`,
  },
  {
    id: '8085-array-sum',
    title: 'Sum of an Array',
    processor: '8085',
    category: 'Array Sum',
    description: 'Sums a 5-byte array [10, 20, 30, 40, 50] into A and saves the result at 2410H.',
    expectedSummary: 'A = 96H (150), [2410H] = 96H',
    code: `; 8085: Sum of 5-Byte Array
        ORG 2000H
        LXI H, 2400H    ; Point to array
        MVI C, 05H      ; Element count
        MVI A, 00H      ; Running sum
SUMLP:  ADD M           ; A <- A + arr[i]
        INX H
        DCR C
        JNZ SUMLP
        STA 2410H       ; Store sum = 150 (96H)
        HLT

        ORG 2400H
        DB 10, 20, 30, 40, 50
        END`,
  },
  {
    id: '8085-xfer',
    title: 'Block Data Transfer',
    processor: '8085',
    category: 'Block Transfer',
    description: 'Copies a 5-byte block from 2200H to 2300H using HL and DE pointers.',
    expectedSummary: 'Memory [2300H..2304H] = 11H, 22H, 33H, 44H, 55H',
    code: `; 8085: Block Data Transfer (5 bytes)
        ORG 2000H
        LXI H, 2200H    ; Source pointer
        LXI D, 2300H    ; Destination pointer
        MVI C, 05H      ; Byte count = 5
NEXT:   MOV A, M        ; Read byte from [HL]
        STAX D          ; Write byte to [DE]
        INX H
        INX D
        DCR C
        JNZ NEXT
        HLT

        ORG 2200H
        DB 11H, 22H, 33H, 44H, 55H
        END`,
  },
  {
    id: '8085-pos-neg',
    title: 'Count Positive and Negative Numbers',
    processor: '8085',
    category: 'Positive & Negative',
    description: 'Inspects sign bit of 5 signed bytes and counts non-negative (B) vs negative (D).',
    expectedSummary: 'B = 03H (Pos), D = 02H (Neg), [2410H..2411H] = 03H, 02H',
    code: `; 8085: Count Positive and Negative Numbers
        ORG 2000H
        LXI H, 2400H
        MVI C, 05H      ; 5 signed bytes
        MVI B, 00H      ; Positive counter
        MVI D, 00H      ; Negative counter
NEXT:   MOV A, M
        ORA A           ; Set Sign flag S from bit 7
        JM ISNEG
        INR B
        JMP CONT
ISNEG:  INR D
CONT:   INX H
        DCR C
        JNZ NEXT
        MOV A, B
        STA 2410H
        MOV A, D
        STA 2411H
        HLT

        ORG 2400H
        DB 05H, 0F8H, 12H, 0FEH, 00H
        END`,
  },
  {
    id: '8085-even-odd',
    title: 'Find Even and Odd Numbers',
    processor: '8085',
    category: 'Even & Odd',
    description: 'Tests LSB of each byte in array and tallies even count (B) and odd count (D).',
    expectedSummary: 'B = 02H (Even), D = 03H (Odd), [2410H..2411H] = 02H, 03H',
    code: `; 8085: Count Even and Odd Numbers
        ORG 2000H
        LXI H, 2400H
        MVI C, 05H      ; 5 bytes
        MVI B, 00H      ; Even counter
        MVI D, 00H      ; Odd counter
NEXT:   MOV A, M
        ANI 01H         ; Mask bit 0
        JZ ISEVEN
        INR D           ; Bit 0 == 1 -> odd
        JMP CONT
ISEVEN: INR B           ; Bit 0 == 0 -> even
CONT:   INX H
        DCR C
        JNZ NEXT
        MOV A, B
        STA 2410H
        MOV A, D
        STA 2411H
        HLT

        ORG 2400H
        DB 11H, 22H, 33H, 44H, 55H
        END`,
  },
  {
    id: '8085-factorial',
    title: 'Factorial of 5 (5! = 120)',
    processor: '8085',
    category: 'Factorial',
    description: 'Computes 5! = 120 (78H) using nested multiplication loops.',
    expectedSummary: 'A = 78H (120), [2500H] = 78H',
    code: `; 8085: Factorial (5! = 120 = 78H)
        ORG 2000H
        MVI B, 05H      ; N = 5
        MVI A, 01H      ; Result = 1
OUTER:  MOV D, A        ; Save current product in D
        MVI A, 00H      ; Accumulator for D * B
        MOV C, B
MUL_LP: ADD D
        DCR C
        JNZ MUL_LP
        DCR B
        JNZ OUTER
        STA 2500H       ; Store 78H (120) at 2500H
        HLT
        END`,
  },
  {
    id: '8085-fibonacci',
    title: 'Fibonacci Series (First 7 Terms)',
    processor: '8085',
    category: 'Fibonacci',
    description: 'Generates the first 7 Fibonacci numbers (0, 1, 1, 2, 3, 5, 8) starting at 2400H.',
    expectedSummary: 'Memory [2400H..2406H] = 00, 01, 01, 02, 03, 05, 08',
    code: `; 8085: Fibonacci Series (7 terms)
        ORG 2000H
        LXI H, 2400H
        MVI B, 00H      ; F(0) = 0
        MVI C, 01H      ; F(1) = 1
        MOV M, B
        INX H
        MOV M, C
        MVI D, 05H      ; Remaining 5 terms
FIB_LP: INX H
        MOV A, B
        ADD C           ; F(n) = F(n-2) + F(n-1)
        MOV M, A
        MOV B, C
        MOV C, A
        DCR D
        JNZ FIB_LP
        HLT
        END`,
  },
  {
    id: '8085-search',
    title: 'Linear Search in Array',
    processor: '8085',
    category: 'Array Search',
    description: 'Searches for key 34H in 5-byte array at 2400H and saves 0-based index (or FFH).',
    expectedSummary: 'B = 01H (Found), [2410H] = 02H (Index 2)',
    code: `; 8085: Linear Search for Key 34H
        ORG 2000H
        LXI H, 2400H    ; Array start
        MVI C, 05H      ; Length = 5
        MVI D, 00H      ; Current index
        MVI B, 00H      ; Found flag = 0
        MVI E, 34H      ; Key to find
SEARCH: MOV A, M
        CMP E
        JZ FOUND
        INX H
        INR D
        DCR C
        JNZ SEARCH
        MVI D, 0FFH     ; Not found marker
        JMP DONE
FOUND:  MVI B, 01H      ; Set found flag
DONE:   MOV A, D
        STA 2410H       ; Store index at 2410H
        HLT

        ORG 2400H
        DB 12H, 7BH, 34H, 9AH, 45H
        END`,
  },
  {
    id: '8085-loop',
    title: 'Nested Loops (4 x 5 Matrix Counter)',
    processor: '8085',
    category: 'Loops & Nested Loops',
    description: 'Executes nested outer (4) and inner (5) counter loops totaling 20 iterations.',
    expectedSummary: 'A = 14H (20), [2500H] = 14H',
    code: `; 8085: Nested Loop Counter (4 x 5 = 20)
        ORG 2000H
        MVI A, 00H      ; Total iteration count
        MVI B, 04H      ; Outer loop = 4
OUTER:  MVI C, 05H      ; Inner loop = 5
INNER:  INR A
        DCR C
        JNZ INNER
        DCR B
        JNZ OUTER
        STA 2500H       ; Store 20 (14H) at 2500H
        HLT
        END`,
  },
  {
    id: '8085-stack',
    title: 'Stack Push, Pop & Pair Swap',
    processor: '8085',
    category: 'Stack Operations',
    description: 'Uses PUSH and POP with a custom Stack Pointer (3FFFH) to swap BC and DE pairs.',
    expectedSummary: 'HL = 5678H, DE = 1234H, SP = 3FFFH',
    code: `; 8085: Stack PUSH & POP Demonstration
        ORG 2000H
        LXI SP, 3FFFH   ; Initialize stack top at 3FFFH
        LXI B, 1234H
        LXI D, 5678H
        PUSH B          ; Push 1234H
        PUSH D          ; Push 5678H
        POP H           ; HL <- 5678H
        POP D           ; DE <- 1234H
        HLT
        END`,
  },
  {
    id: '8085-subroutine',
    title: 'Subroutine Calls (CALL & RET)',
    processor: '8085',
    category: 'Subroutines',
    description: 'Calls two modular subroutines (ADD_TEN and DOUBLE) using CALL and RET.',
    expectedSummary: 'A = 32H (50), [2500H] = 32H',
    code: `; 8085: Subroutines with CALL and RET
        ORG 2000H
        MVI A, 0FH      ; Start with 15
        CALL ADD_TEN    ; A <- 25 (19H)
        CALL DOUBLE     ; A <- 50 (32H)
        STA 2500H
        HLT

ADD_TEN:
        ADI 0AH
        RET

DOUBLE:
        ADD A
        RET
        END`,
  },
  {
    id: '8085-branch',
    title: 'Threshold & Parity Branching',
    processor: '8085',
    category: 'Conditional Branching',
    description: 'Tests accumulator against threshold and even parity, storing status code in B.',
    expectedSummary: 'A = 28H, B = 01H',
    code: `; 8085: Conditional Branching & Parity Check
        ORG 2000H
        MVI A, 28H      ; Input byte (0010 1000b -> even parity)
        CPI 20H         ; Compare with threshold 20H
        JC BELOW        ; Branch if A < 20H
        ORA A           ; Refresh parity flag
        JPE EVENOK      ; Branch if even parity
        MVI B, 02H      ; Above threshold, odd parity
        JMP DONE
EVENOK: MVI B, 01H      ; Above threshold, even parity
        JMP DONE
BELOW:  MVI B, 00H      ; Below threshold
DONE:   HLT
        END`,
  },
  {
    id: '8085-string',
    title: 'Null-Terminated String Copy & Length',
    processor: '8085',
    category: 'String Operations',
    description: 'Copies an ASCII string "BCROY" from 2400H to 2450H and stores its length (5) in C.',
    expectedSummary: 'C = 05H, [2450H..2454H] = "BCROY"',
    code: `; 8085: ASCII String Copy & Length
        ORG 2000H
        LXI H, 2400H    ; Source string
        LXI D, 2450H    ; Destination buffer
        MVI C, 00H      ; Length counter
CPY_LP: MOV A, M
        STAX D
        CPI 00H         ; End on null terminator
        JZ DONE
        INR C
        INX H
        INX D
        JMP CPY_LP
DONE:   HLT

        ORG 2400H
        DB 'BCROY', 0
        END`,
  },
  {
    id: '8085-memory',
    title: 'Direct & Indirect Memory Operations',
    processor: '8085',
    category: 'Memory Operations',
    description: 'Demonstrates LHLD, SHLD, indirect M=[HL] masking, and LDA/STA transfers.',
    expectedSummary: 'HL = 1234H, [2402H..2403H] = 34H, 12H, [2410H] = 0AH',
    code: `; 8085: Memory Load/Store & Indirect Masking
        ORG 2000H
        LHLD 2400H      ; Load HL <- [2400H..2401H] (1234H)
        SHLD 2402H      ; Copy 16-bit word to 2402H
        LXI H, 2405H
        MOV A, M        ; Read M=[2405H] (5AH)
        ANI 0FH         ; Mask lower nibble -> 0AH
        STA 2410H       ; Store masked byte at 2410H
        LHLD 2402H
        HLT

        ORG 2400H
        DW 1234H
        ORG 2405H
        DB 5AH
        END`,
  },

  // ===================== 8086 EXAMPLES (ALL 20 CATEGORIES) =====================
  {
    id: '8086-add',
    title: '16-Bit Addition with Carry',
    processor: '8086',
    category: 'Addition',
    description: 'Adds two 16-bit numbers with ADC into DX:AX and writes result to memory.',
    expectedSummary: 'AX = 1C75H, DX = 0001H, [0200H] = 1C75H',
    code: `; 8086: 16-Bit Addition with Carry
        ORG 0100H
        MOV AX, 8A40H   ; First 16-bit operand
        MOV BX, 9235H   ; Second 16-bit operand
        XOR DX, DX      ; Clear DX for carry word
        ADD AX, BX      ; AX = 1C75H, CF = 1
        ADC DX, 0       ; DX = 0001H
        MOV [0200H], AX ; Store low word
        MOV [0202H], DX ; Store carry word
        HLT
        END`,
  },
  {
    id: '8086-sub',
    title: '16-Bit Subtraction',
    processor: '8086',
    category: 'Subtraction',
    description: 'Subtracts 16-bit values using SUB and stores the difference in memory.',
    expectedSummary: 'AX = 3650H, [0200H] = 3650H, CF = 0',
    code: `; 8086: 16-Bit Subtraction
        ORG 0100H
        MOV AX, 48A0H   ; Minuend
        MOV BX, 1250H   ; Subtrahend
        SUB AX, BX      ; AX = 3650H
        MOV [0200H], AX ; Save difference
        HLT
        END`,
  },
  {
    id: '8086-mul',
    title: '16-Bit Unsigned Multiplication',
    processor: '8086',
    category: 'Multiplication',
    description: 'Multiplies AX (0120H = 288) by BX (0015H = 21) producing DX:AX = 0000:17A0H (6048).',
    expectedSummary: 'AX = 17A0H (6048), DX = 0000H',
    code: `; 8086: 16-Bit Unsigned Multiplication
        ORG 0100H
        MOV AX, 0120H   ; 288 decimal
        MOV BX, 0015H   ; 21 decimal
        MUL BX          ; DX:AX = AX * BX = 0000:17A0H
        MOV [0200H], AX
        MOV [0202H], DX
        HLT
        END`,
  },
  {
    id: '8086-div',
    title: '16-Bit Unsigned Division',
    processor: '8086',
    category: 'Division',
    description: 'Divides 100 (0064H) by 7 (0007H), storing quotient in AX and remainder in DX.',
    expectedSummary: 'AX = 000EH (14), DX = 0002H (2)',
    code: `; 8086: 16-Bit Division (100 / 7 = 14 rem 2)
        ORG 0100H
        XOR DX, DX      ; High word of dividend = 0
        MOV AX, 0064H   ; Dividend = 100
        MOV BX, 0007H   ; Divisor = 7
        DIV BX          ; AX = quotient (14), DX = remainder (2)
        HLT
        END`,
  },
  {
    id: '8086-largest',
    title: 'Largest Word in Array',
    processor: '8086',
    category: 'Largest in Array',
    description: 'Scans a 5-word array using LEA and indexed addressing to find the maximum (108).',
    expectedSummary: 'AX = 006CH (108), [0200H] = 006CH',
    code: `; 8086: Largest Number in 16-Bit Array
        ORG 0100H
        LEA SI, ARR         ; Point SI to ARR
        MOV AX, [SI]        ; Initial max = ARR[0]
        ADD SI, 2
        MOV CX, 4           ; Remaining 4 words
SCAN:   CMP AX, [SI]
        JAE KEEP
        MOV AX, [SI]
KEEP:   ADD SI, 2
        LOOP SCAN
        MOV [0200H], AX
        HLT

ARR:    DW 24, 91, 15, 108, 42
        END`,
  },
  {
    id: '8086-smallest',
    title: 'Smallest Word in Array',
    processor: '8086',
    category: 'Smallest in Array',
    description: 'Scans a 5-word array using LEA and finds the minimum element (15).',
    expectedSummary: 'AX = 000FH (15), [0200H] = 000FH',
    code: `; 8086: Smallest Number in 16-Bit Array
        ORG 0100H
        LEA SI, ARR         ; Point SI to ARR
        MOV AX, [SI]        ; Initial min = ARR[0]
        ADD SI, 2
        MOV CX, 4           ; Remaining 4 words
SCAN:   CMP AX, [SI]
        JBE KEEP
        MOV AX, [SI]
KEEP:   ADD SI, 2
        LOOP SCAN
        MOV [0200H], AX
        HLT

ARR:    DW 24, 91, 15, 108, 42
        END`,
  },
  {
    id: '8086-sort',
    title: 'Bubble Sort (Byte Array)',
    processor: '8086',
    category: 'Sorting',
    description: 'Sorts a 5-byte array in ascending order using indexed addressing and CMP/JBE.',
    expectedSummary: 'ARR sorted in memory = 10H, 20H, 30H, 40H, 50H',
    code: `; 8086: Bubble Sort (5 bytes ascending)
        ORG 0100H
        MOV DX, 4           ; Outer pass counter
OUTER:  MOV CX, 4           ; Inner comparisons
        LEA SI, ARR         ; Point SI to start of ARR
INNER:  MOV AL, [SI]
        MOV BL, [SI+1]
        CMP AL, BL
        JBE NOSWAP
        MOV [SI], BL
        MOV [SI+1], AL
NOSWAP: INC SI
        LOOP INNER
        DEC DX
        JNZ OUTER
        HLT

ARR:    DB 50H, 10H, 40H, 20H, 30H
        END`,
  },
  {
    id: '8086-array',
    title: 'Sum of 16-Bit Array',
    processor: '8086',
    category: 'Array Sum',
    description: 'Sums a 5-word array using base-indexed addressing [ARR+BX] and LOOP.',
    expectedSummary: 'AX = 0096H (150)',
    code: `; 8086: Sum of 16-Bit Array (10+20+30+40+50 = 150)
        ORG 0100H
        XOR AX, AX          ; Accumulator = 0
        XOR BX, BX          ; Byte index = 0
        MOV CX, 5           ; 5 words
SUM_LP: ADD AX, [ARR+BX]    ; Add 16-bit element
        ADD BX, 2           ; Advance by 2 bytes (word size)
        LOOP SUM_LP
        HLT

ARR:    DW 10, 20, 30, 40, 50
        END`,
  },
  {
    id: '8086-block-xfer',
    title: 'Block Data Transfer (REP MOVSB)',
    processor: '8086',
    category: 'Block Transfer',
    description: 'Transfers 6 bytes from SRC to DST using hardware string repeat REP MOVSB.',
    expectedSummary: 'DST = 11H, 22H, 33H, 44H, 55H, 66H; CX = 0',
    code: `; 8086: Block Data Transfer with REP MOVSB
        ORG 0100H
        CLD
        LEA SI, SRC
        LEA DI, DST
        MOV CX, 6
        REP MOVSB
        HLT

SRC:    DB 11H, 22H, 33H, 44H, 55H, 66H
DST:    DB 6 DUP(0)
        END`,
  },
  {
    id: '8086-pos-neg',
    title: 'Count Positive and Negative Numbers',
    processor: '8086',
    category: 'Positive & Negative',
    description: 'Counts signed 8-bit positive (BX=3) and negative (DX=3) values using JS.',
    expectedSummary: 'BX = 0003H (Pos), DX = 0003H (Neg)',
    code: `; 8086: Count Positive and Negative Signed Bytes
        ORG 0100H
        LEA SI, ARR
        MOV CX, 6
        XOR BX, BX          ; Positive count
        XOR DX, DX          ; Negative count
NEXT:   MOV AL, [SI]
        OR AL, AL           ; Update SF from bit 7
        JS ISNEG
        INC BX
        JMP CONT
ISNEG:  INC DX
CONT:   INC SI
        LOOP NEXT
        HLT

ARR:    DB 10, -5, 25, -12, -1, 40
        END`,
  },
  {
    id: '8086-even-odd',
    title: 'Find Even and Odd Numbers',
    processor: '8086',
    category: 'Even & Odd',
    description: 'Uses TEST AL, 1 to classify 6 bytes into even count (BX=3) and odd count (DX=3).',
    expectedSummary: 'BX = 0003H (Even), DX = 0003H (Odd)',
    code: `; 8086: Count Even and Odd Numbers
        ORG 0100H
        LEA SI, ARR
        MOV CX, 6
        XOR BX, BX          ; Even counter
        XOR DX, DX          ; Odd counter
NEXT:   MOV AL, [SI]
        TEST AL, 01H        ; Check bit 0
        JZ ISEVEN
        INC DX
        JMP CONT
ISEVEN: INC BX
CONT:   INC SI
        LOOP NEXT
        HLT

ARR:    DB 11, 22, 33, 44, 55, 66
        END`,
  },
  {
    id: '8086-loop',
    title: 'Factorial Calculation (LOOP)',
    processor: '8086',
    category: 'Factorial',
    description: 'Computes 5! = 120 (0078H) using the CX-controlled LOOP instruction and MUL.',
    expectedSummary: 'AX = 0078H (120), CX = 0000H',
    code: `; 8086: Factorial (5! = 120 = 0078H)
        ORG 0100H
        MOV CX, 5           ; N = 5
        MOV AX, 1           ; Result = 1
FACT:   MUL CX              ; AX = AX * CX
        LOOP FACT           ; Decrement CX and loop if CX != 0
        HLT
        END`,
  },
  {
    id: '8086-fibonacci',
    title: 'Fibonacci Series (First 8 Words)',
    processor: '8086',
    category: 'Fibonacci',
    description: 'Computes the first 8 Fibonacci words [0, 1, 1, 2, 3, 5, 8, 13] into FIB.',
    expectedSummary: 'AX = 13 (000DH), FIB = [0, 1, 1, 2, 3, 5, 8, 13]',
    code: `; 8086: Fibonacci Series (8 terms)
        ORG 0100H
        LEA DI, FIB
        XOR AX, AX          ; F(0) = 0
        MOV BX, 1           ; F(1) = 1
        MOV [DI], AX
        MOV [DI+2], BX
        ADD DI, 4
        MOV CX, 6           ; Remaining 6 terms
FIB_LP: MOV DX, AX
        ADD DX, BX          ; DX = F(n-2) + F(n-1)
        MOV [DI], DX
        MOV AX, BX
        MOV BX, DX
        ADD DI, 2
        LOOP FIB_LP
        MOV AX, BX          ; Last term = 13
        HLT

FIB:    DW 8 DUP(0)
        END`,
  },
  {
    id: '8086-search',
    title: 'Linear Search in Word Array',
    processor: '8086',
    category: 'Array Search',
    description: 'Searches ARR for word 0033H using SCASW / indexed loop, returning index in BX.',
    expectedSummary: 'AX = 0001H (Found), BX = 0002H (Index 2)',
    code: `; 8086: Linear Search for 0033H
        ORG 0100H
        LEA SI, ARR
        MOV CX, 5
        XOR BX, BX          ; Index counter
        XOR AX, AX          ; Found flag = 0
FIND:   CMP WORD PTR [SI], 0033H
        JE FOUND
        ADD SI, 2
        INC BX
        LOOP FIND
        MOV BX, 0FFFFH
        JMP DONE
FOUND:  MOV AX, 1
DONE:   HLT

ARR:    DW 11H, 22H, 33H, 44H, 55H
        END`,
  },
  {
    id: '8086-nested-loop',
    title: 'Nested Loops (Using Stack for CX)',
    processor: '8086',
    category: 'Loops & Nested Loops',
    description: 'Demonstrates nested LOOP constructs by saving outer CX on the stack (3 x 4 = 12).',
    expectedSummary: 'AX = 000CH (12), SP = FFFEH',
    code: `; 8086: Nested LOOP via PUSH CX / POP CX
        ORG 0100H
        XOR AX, AX          ; Total counter
        MOV CX, 3           ; Outer iterations
OUTER:  PUSH CX             ; Save outer CX
        MOV CX, 4           ; Inner iterations
INNER:  INC AX
        LOOP INNER
        POP CX              ; Restore outer CX
        LOOP OUTER
        HLT
        END`,
  },
  {
    id: '8086-stack',
    title: 'Stack Push, Pop & Flags Preservation',
    processor: '8086',
    category: 'Stack Operations',
    description: 'Swaps AX and BX through the 8086 SS:SP stack and verifies SP returns to FFFEH.',
    expectedSummary: 'AX = 2222H, BX = 1111H, SP = FFFEH',
    code: `; 8086: Stack Operations (PUSH, POP, PUSHF, POPF)
        ORG 0100H
        MOV AX, 1111H
        MOV BX, 2222H
        PUSH AX
        PUSH BX
        POP AX              ; AX <- 2222H
        POP BX              ; BX <- 1111H
        STC
        PUSHF
        CLC
        POPF                ; Restores CF=1
        HLT
        END`,
  },
  {
    id: '8086-subroutine',
    title: 'Procedure Call & Return (CALL / RET)',
    processor: '8086',
    category: 'Subroutines',
    description: 'Computes 9^2 + 5 = 86 using modular CALL / RET procedures.',
    expectedSummary: 'AX = 0056H (86), SP = FFFEH',
    code: `; 8086: Subroutines with CALL and RET
        ORG 0100H
        MOV AX, 9
        CALL SQUARE         ; AX <- 81
        CALL ADD_FIVE       ; AX <- 86 (56H)
        HLT

SQUARE:
        MUL AX
        RET

ADD_FIVE:
        ADD AX, 5
        RET
        END`,
  },
  {
    id: '8086-branch',
    title: 'Absolute Difference & Branching',
    processor: '8086',
    category: 'Conditional Branching',
    description: 'Computes |AX - BX| using signed conditional branching (JGE) and prints status.',
    expectedSummary: '[0200H] = 000FH (15), Prints "OK"',
    code: `; 8086: Signed Comparison & Branching
        ORG 0100H
        MOV AX, -5          ; FFFBH (-5)
        MOV BX, 10          ; 000AH (+10)
        SUB AX, BX          ; AX = -15 (FFF1H)
        JGE POS             ; Jump if AX >= 0 (signed)
        NEG AX              ; AX = +15 (000FH)
POS:    MOV [0200H], AX
        MOV AH, 02H
        MOV DL, 'O'
        INT 21H
        MOV DL, 'K'
        INT 21H
        HLT
        END`,
  },
  {
    id: '8086-xfer',
    title: 'String Copy & DOS Console Print (REP MOVSB)',
    processor: '8086',
    category: 'String Operations',
    description: 'Copies a string using REP MOVSB and prints it to the execution console via INT 21H.',
    expectedSummary: 'Prints "BCROYMPMC" to Console; CX = 0',
    code: `; 8086: String Transfer with REP MOVSB + INT 21H Output
        ORG 0100H
        CLD                 ; Auto-increment SI and DI
        LEA SI, SRC         ; Source string offset
        LEA DI, DST         ; Destination buffer offset
        MOV CX, 10          ; 10 bytes including '$'
        REP MOVSB           ; Copy DS:SI -> ES:DI
        LEA DX, DST
        MOV AH, 09H         ; DOS print $-terminated string
        INT 21H
        HLT

SRC:    DB "BCROYMPMC$"
DST:    DB 10 DUP(0)
        END`,
  },
  {
    id: '8086-memory',
    title: 'Based-Indexed Memory & Segment Override',
    processor: '8086',
    category: 'Memory Operations',
    description: 'Demonstrates [BX+SI+disp], ES: override, XCHG, and REP STOSW buffer fill.',
    expectedSummary: 'AX = 0A5A5H, BUF = [0A5A5H, 0A5A5H, 1234H, 0A5A5H]',
    code: `; 8086: Memory Addressing Modes & STOSW
        ORG 0100H
        CLD
        LEA DI, BUF
        MOV AX, 0A5A5H
        MOV CX, 4
        REP STOSW           ; Fill 4 words with A5A5H
        LEA BX, BUF
        MOV SI, 2
        MOV WORD PTR ES:[BX+SI+2], 1234H
        MOV AX, [BX+SI+2]   ; AX <- 1234H
        MOV DX, [BX]        ; DX <- A5A5H
        XCHG AX, DX         ; AX = A5A5H, DX = 1234H
        HLT

BUF:    DW 4 DUP(0)
        END`,
  },
];
