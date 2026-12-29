export default function qrcode(typeNumber: number, level: 'L' | 'M' | 'Q' | 'H'): { addData(text: string): void; make(): void; getModuleCount(): number; isDark(row: number, col: number): boolean }
