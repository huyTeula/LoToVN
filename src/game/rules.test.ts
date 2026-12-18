import { describe, expect, it } from 'vitest';
import {
  TICKET_CONFIG,
  checkRowWin,
  generateTicket,
  generateTickets,
  generateUniqueTickets,
  getColumnRange,
  getNearWinRows,
  getTicketSignature,
} from './rules';

describe('Lô Tô rules - generateTicket', () => {
  it('tạo lưới đúng 9 hàng x 9 cột và mỗi hàng có đúng 5 số, 4 ô trống', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const ticket = generateTicket(seed * 137);
      expect(ticket.grid).toHaveLength(TICKET_CONFIG.ROWS);

      for (const row of ticket.grid) {
        expect(row).toHaveLength(TICKET_CONFIG.COLS);
        const numbers = row.filter((n): n is number => n !== null);
        const blanks = row.filter((n) => n === null);
        expect(numbers).toHaveLength(TICKET_CONFIG.NUMBERS_PER_ROW);
        expect(blanks).toHaveLength(TICKET_CONFIG.COLS - TICKET_CONFIG.NUMBERS_PER_ROW);
      }
    }
  });

  it('mỗi cột nằm đúng dải số (1-9, 10-19, ..., 80-90) và tăng dần từ trên xuống', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const ticket = generateTicket(seed * 991);

      for (let col = 0; col < TICKET_CONFIG.COLS; col++) {
        const range = getColumnRange(col);
        const colNumbers: number[] = [];

        for (let row = 0; row < TICKET_CONFIG.ROWS; row++) {
          const val = ticket.grid[row]?.[col] ?? null;
          if (val !== null) {
            expect(val).toBeGreaterThanOrEqual(range.min);
            expect(val).toBeLessThanOrEqual(range.max);
            colNumbers.push(val);
          }
        }

        for (let i = 1; i < colNumbers.length; i++) {
          expect(colNumbers[i]!).toBeGreaterThan(colNumbers[i - 1]!);
        }
      }
    }
  });

  it('không có số trùng nhau trong cùng một tờ', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const ticket = generateTicket(seed * 41);
      const allNumbers = ticket.grid
        .flat()
        .filter((n): n is number => n !== null);

      expect(allNumbers).toHaveLength(TICKET_CONFIG.ROWS * TICKET_CONFIG.NUMBERS_PER_ROW);
      expect(new Set(allNumbers).size).toBe(allNumbers.length);
    }
  });

  it('tạo kết quả giống hệt nhau khi dùng cùng một seed', () => {
    const a = generateTicket(2026);
    const b = generateTicket(2026);
    expect(a.grid).toEqual(b.grid);
    expect(getTicketSignature(a)).toBe(getTicketSignature(b));
  });

  it('generateUniqueTickets đảm bảo các tờ sinh ra không trùng với danh sách loại trừ và không trùng nhau', () => {
    const excluded = new Set<string>();
    const player1Choices = generateUniqueTickets(4, excluded, 1000);
    const player2Choices = generateUniqueTickets(4, excluded, 1000);

    expect(player1Choices).toHaveLength(4);
    expect(player2Choices).toHaveLength(4);

    const allSigs = [...player1Choices, ...player2Choices].map((t) =>
      getTicketSignature(t)
    );
    expect(new Set(allSigs).size).toBe(8);
  });

  it('generateTickets giới hạn từ 1 đến 6 tờ', () => {
    expect(generateTickets(0, 100)).toHaveLength(1);
    expect(generateTickets(4, 100)).toHaveLength(4);
    expect(generateTickets(10, 100)).toHaveLength(6);
  });
});

describe('Lô Tô rules - checkRowWin & getNearWinRows', () => {
  it('phát hiện đúng hàng thắng khi đủ 5 số trên hàng đã được hô', () => {
    const ticket = generateTicket(777);
    const targetRow = 3;
    const rowNumbers = ticket.grid[targetRow]!.filter((n): n is number => n !== null);

    expect(checkRowWin(ticket, rowNumbers.slice(0, 4))).toEqual({
      hasWin: false,
      winningRows: [],
    });

    expect(getNearWinRows(ticket, rowNumbers.slice(0, 4))).toContain(targetRow);

    expect(checkRowWin(ticket, rowNumbers)).toEqual({
      hasWin: true,
      winningRows: [targetRow],
    });
  });

  it('trả về nhiều hàng thắng nếu cùng lúc hoàn thành nhiều hàng', () => {
    const ticket = generateTicket(555);
    const row0 = ticket.grid[0]!.filter((n): n is number => n !== null);
    const row8 = ticket.grid[8]!.filter((n): n is number => n !== null);

    const result = checkRowWin(ticket, [...row0, ...row8]);
    expect(result.hasWin).toBe(true);
    expect(result.winningRows).toEqual([0, 8]);
  });
});
