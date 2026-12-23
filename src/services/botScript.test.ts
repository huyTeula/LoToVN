// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { getTicketSignature } from '../game/rules';
import { authService } from './authService';
import { isBotModeEnabled } from './botScript';
import { gameService } from './gameService';
import {
  activateBotModeScript,
  deactivateBotModeScript,
  getMockDb,
  resetMockDbCache,
} from './mockDatabase';
import { roomService } from './roomService';

describe('Chế độ Bot script & bot gameplay', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetMockDbCache();
    deactivateBotModeScript();
  });

  it('khi Chế độ Bot tắt thì không có phòng Bot và không tự thêm Bot khi tạo phòng', async () => {
    expect(isBotModeEnabled()).toBe(false);
    const rooms = await roomService.listPublicRooms();
    expect(rooms).toHaveLength(0);

    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Thuần Người Chơi',
      isPublic: true,
      maxPlayers: 10,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });

    expect(created.players).toHaveLength(1);
    expect(created.players.some((p) => p.isBot)).toBe(false);
    await expect(roomService.addBotPlayers(created.room.code, 1)).rejects.toThrow(
      /Chế độ Bot đang tắt/i
    );
  });

  it('khi bật Chế độ Bot sẽ tự tạo 2 phòng chơi, mỗi phòng gồm 1 Bot Host và 3 Bot Player', async () => {
    activateBotModeScript();
    expect(isBotModeEnabled()).toBe(true);

    const publicRooms = await roomService.listPublicRooms();
    expect(publicRooms).toHaveLength(2);

    for (const summary of publicRooms) {
      const detail = await roomService.getRoom(summary.code);
      const hosts = detail.players.filter((p) => p.isHost);
      const botPlayers = detail.players.filter((p) => !p.isHost && p.isBot);
      expect(hosts).toHaveLength(1);
      expect(hosts[0]!.isBot).toBe(true);
      expect(hosts[0]!.ticketCount).toBe(0);
      expect(botPlayers).toHaveLength(3);
      for (const b of botPlayers) {
        expect(b.ticketCount).toBe(1);
      }

      const db = getMockDb();
      const record = db.rooms.find((r) => r.summary.code === summary.code)!;
      const botTicketSigs = botPlayers.map((b) =>
        getTicketSignature(record.ticketsByUser[b.userId]![0]!)
      );
      expect(new Set(botTicketSigs).size).toBe(3);
    }
  });

  it('host tự tạo phòng khi bật Chế độ Bot có thể thêm tối đa 4 Bot, Bot nhận số và tự Kinh khi đủ hàng', async () => {
    activateBotModeScript();
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Host Test 4 Bot',
      isPublic: true,
      maxPlayers: 10,
      maxWinners: 2,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;

    // Ban đầu chưa có Bot
    expect(created.players).toHaveLength(1);

    // Thêm từng Bot đến tối đa 4 Bot
    const afterOne = await roomService.addBotPlayers(code, 1);
    expect(afterOne.players.filter((p) => p.isBot && !p.isHost)).toHaveLength(1);

    const afterFour = await roomService.addBotPlayers(code, 3);
    const bots = afterFour.players.filter((p) => p.isBot && !p.isHost);
    expect(bots).toHaveLength(4);

    // Không cho phép thêm quá 4 Bot
    await expect(roomService.addBotPlayers(code, 1)).rejects.toThrow(/tối đa 4 Bot/i);

    await roomService.startMatch(code);

    const db = getMockDb();
    const roomRecord = db.rooms.find((r) => r.summary.code === code)!;
    const firstBot = bots[0]!;
    const botTicket = roomRecord.ticketsByUser[firstBot.userId]![0]!;
    const winningRow = botTicket.grid[0]!.filter((n): n is number => n !== null);

    // Gọi 4 số đầu tiên của hàng 1 trên tờ của Bot -> Bot phải đánh dấu nhận các số đó
    for (let i = 0; i < 4; i++) {
      await gameService.callNumber(code, winningRow[i]!);
    }
    expect(roomRecord.markedByUser[firstBot.userId]).toEqual(
      expect.arrayContaining(winningRow.slice(0, 4))
    );
    expect(roomRecord.summary.status).toBe('playing');

    // Gọi số thứ 5 -> Bot đủ hàng ngang và tự Kinh, phòng vẫn tiếp tục chơi
    await gameService.callNumber(code, winningRow[4]!);
    const activeAfterBotWin = await roomService.getRoom(code);
    expect(activeAfterBotWin.room.status).toBe('playing');
    expect(
      activeAfterBotWin.gameState.roundSummary?.winners.some((w) => w.userId === firstBot.userId)
    ).toBe(true);

    // Tắt Chế độ Bot -> toàn bộ phòng Bot và Bot trong phòng tự tạo bị dọn sạch
    deactivateBotModeScript();
    expect(isBotModeEnabled()).toBe(false);
    expect(await roomService.listPublicRooms()).toHaveLength(1);
    const cleanedRoom = await roomService.getRoom(code);
    expect(cleanedRoom.players.some((p) => p.isBot)).toBe(false);
  });
});
