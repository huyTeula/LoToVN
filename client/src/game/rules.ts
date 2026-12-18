import type { LotoTicket, TicketGrid } from '../types';

/**
 * Cấu hình lưới tờ Lô Tô chuẩn Việt Nam (có thể thay đổi dễ dàng).
 */
export const TICKET_CONFIG = {
  ROWS: 9,
  COLS: 9,
  NUMBERS_PER_ROW: 5,
  MIN_NUMBER: 1,
  MAX_NUMBER: 90,
  MIN_TICKETS_PER_PLAYER: 1,
  MAX_TICKETS_PER_PLAYER: 6,
  CANDIDATE_CHOICES_COUNT: 4,
} as const;

export interface ColumnRange {
  min: number;
  max: number;
}

/**
 * Trả về dải số hợp lệ cho từng cột (0..8):
 * Cột 0: 1-9, Cột 1: 10-19, ..., Cột 7: 70-79, Cột 8: 80-90.
 */
export function getColumnRange(colIndex: number): ColumnRange {
  if (colIndex === 0) {
    return { min: 1, max: 9 };
  }
  if (colIndex === TICKET_CONFIG.COLS - 1) {
    return { min: colIndex * 10, max: TICKET_CONFIG.MAX_NUMBER };
  }
  return { min: colIndex * 10, max: colIndex * 10 + 9 };
}

/**
 * Tạo chữ ký duy nhất cho cách sắp xếp số trên một tờ Lô Tô.
 * Dùng để đảm bảo không có 2 tờ nào trong cùng một phòng bị trùng nhau.
 */
export function getTicketSignature(ticket: LotoTicket | TicketGrid): string {
  const grid = Array.isArray(ticket) ? ticket : ticket.grid;
  return grid
    .map((row) => row.map((cell) => (cell === null ? '_' : String(cell))).join(','))
    .join('|');
}

/**
 * Bộ sinh số giả ngẫu nhiên có seed (Mulberry32) để có thể tái lập kết quả khi test.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Sinh một tờ Lô Tô hợp lệ 9 hàng x 9 cột:
 * - Mỗi hàng có đúng 5 số và 4 ô trống (null).
 * - Cột 1 (index 0): 1-9, cột 2: 10-19, ..., cột 9 (index 8): 80-90.
 * - Các số trong cùng một cột tăng dần từ trên xuống dưới và không trùng nhau.
 */
export function generateTicket(seed?: number): LotoTicket {
  const resolvedSeed =
    typeof seed === 'number' && Number.isFinite(seed)
      ? Math.floor(Math.abs(seed)) || 1
      : Math.floor(Math.random() * 2_000_000_000) + 1;

  const rng = createSeededRandom(resolvedSeed);
  const { ROWS, COLS, NUMBERS_PER_ROW } = TICKET_CONFIG;

  // 1. Phân bổ số lượng phần tử cho mỗi cột (tổng = ROWS * NUMBERS_PER_ROW = 45).
  const colCounts: number[] = Array.from({ length: COLS }, () => NUMBERS_PER_ROW);
  for (let step = 0; step < 24; step++) {
    const fromCol = Math.floor(rng() * COLS);
    const toCol = Math.floor(rng() * COLS);
    if (fromCol === toCol) continue;
    const fromCount = colCounts[fromCol]!;
    const toCount = colCounts[toCol]!;
    const toRange = getColumnRange(toCol);
    const maxForTo = Math.min(7, toRange.max - toRange.min + 1, ROWS);
    if (fromCount > 3 && toCount < maxForTo) {
      colCounts[fromCol] = fromCount - 1;
      colCounts[toCol] = toCount + 1;
    }
  }

  // 2. Tạo ma trận đánh dấu vị trí có số (true/false) theo thuật toán Gale-Ryser.
  const remainingColCounts = [...colCounts];
  const mask: boolean[][] = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => false)
  );

  for (let r = 0; r < ROWS; r++) {
    const columnOrder = Array.from({ length: COLS }, (_, c) => ({
      col: c,
      remaining: remainingColCounts[c]!,
      tie: rng(),
    })).sort((a, b) => {
      if (b.remaining !== a.remaining) return b.remaining - a.remaining;
      return a.tie - b.tie;
    });

    for (let k = 0; k < NUMBERS_PER_ROW; k++) {
      const chosen = columnOrder[k]!;
      mask[r]![chosen.col] = true;
      remainingColCounts[chosen.col] = remainingColCounts[chosen.col]! - 1;
    }
  }

  // 3. Điền số ngẫu nhiên theo đúng dải của từng cột và sắp xếp tăng dần từ trên xuống.
  const grid: TicketGrid = Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => null)
  );

  for (let c = 0; c < COLS; c++) {
    const range = getColumnRange(c);
    const pool: number[] = [];
    for (let n = range.min; n <= range.max; n++) {
      pool.push(n);
    }

    const activeRows: number[] = [];
    for (let r = 0; r < ROWS; r++) {
      if (mask[r]![c]) {
        activeRows.push(r);
      }
    }

    const pickedNumbers = shuffleWithRng(pool, rng)
      .slice(0, activeRows.length)
      .sort((a, b) => a - b);

    activeRows.forEach((rowIdx, idx) => {
      grid[rowIdx]![c] = pickedNumbers[idx] ?? null;
    });
  }

  return {
    id: `tkt_${resolvedSeed}_${Math.floor(rng() * 100000)}`,
    seed: resolvedSeed,
    grid,
  };
}

/**
 * Sinh danh sách tờ Lô Tô đảm bảo không trùng cách sắp xếp với bất kỳ tờ nào
 * trong tập `excludedSignatures` (cũng như không trùng lẫn nhau).
 */
export function generateUniqueTickets(
  count: number,
  excludedSignatures: Set<string> = new Set(),
  baseSeed?: number
): LotoTicket[] {
  const result: LotoTicket[] = [];
  let cursor =
    typeof baseSeed === 'number'
      ? Math.floor(Math.abs(baseSeed)) || 1
      : Math.floor(Math.random() * 1_000_000_000) + 1;

  let attempts = 0;
  const maxAttempts = Math.max(50, count * 30);

  while (result.length < count && attempts < maxAttempts) {
    attempts++;
    const candidate = generateTicket(cursor);
    cursor += 7919 + attempts;
    const sig = getTicketSignature(candidate);
    if (!excludedSignatures.has(sig)) {
      excludedSignatures.add(sig);
      result.push(candidate);
    }
  }

  return result;
}

/**
 * Sinh nhiều tờ Lô Tô khác nhau cho một người chơi.
 */
export function generateTickets(count: number, baseSeed?: number): LotoTicket[] {
  const clamped = Math.max(
    TICKET_CONFIG.MIN_TICKETS_PER_PLAYER,
    Math.min(TICKET_CONFIG.MAX_TICKETS_PER_PLAYER, count)
  );
  return generateUniqueTickets(clamped, new Set(), baseSeed);
}

export interface RowWinResult {
  hasWin: boolean;
  winningRows: number[];
}

function toCalledSet(calledNumbers: ReadonlySet<number> | readonly number[]): ReadonlySet<number> {
  return calledNumbers instanceof Set ? calledNumbers : new Set(calledNumbers);
}

/**
 * Kiểm tra một tờ Lô Tô đã "KINH" hay chưa:
 * Thắng khi có ít nhất 1 hàng mà cả 5 số trên hàng đó đều nằm trong danh sách số đã hô.
 */
export function checkRowWin(
  ticket: LotoTicket | TicketGrid,
  calledNumbers: ReadonlySet<number> | readonly number[]
): RowWinResult {
  const grid = Array.isArray(ticket) ? ticket : ticket.grid;
  const calledSet = toCalledSet(calledNumbers);
  const winningRows: number[] = [];

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;

    const numbersInRow = row.filter((cell): cell is number => cell !== null);
    if (
      numbersInRow.length === TICKET_CONFIG.NUMBERS_PER_ROW &&
      numbersInRow.every((num) => calledSet.has(num))
    ) {
      winningRows.push(r);
    }
  }

  return {
    hasWin: winningRows.length > 0,
    winningRows,
  };
}

/**
 * Trả về các chỉ số hàng "gần kinh" (còn thiếu đúng 1 số nữa là đủ 5 số).
 */
export function getNearWinRows(
  ticket: LotoTicket | TicketGrid,
  calledNumbers: ReadonlySet<number> | readonly number[]
): number[] {
  const grid = Array.isArray(ticket) ? ticket : ticket.grid;
  const calledSet = toCalledSet(calledNumbers);
  const nearRows: number[] = [];

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    if (!row) continue;
    const numbersInRow = row.filter((cell): cell is number => cell !== null);
    const matchedCount = numbersInRow.filter((num) => calledSet.has(num)).length;
    if (
      numbersInRow.length === TICKET_CONFIG.NUMBERS_PER_ROW &&
      matchedCount === TICKET_CONFIG.NUMBERS_PER_ROW - 1
    ) {
      nearRows.push(r);
    }
  }

  return nearRows;
}
