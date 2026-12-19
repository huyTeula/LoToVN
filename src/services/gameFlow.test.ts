// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { authService } from './authService';
import { gameService } from './gameService';
import { getMockDb } from './mockDatabase';
import { roomService } from './roomService';

describe('Host number calling, player Kinh pause, and restart/close flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('chủ phòng không nhận tờ Lô Tô, chỉ chọn số trên bảng 1-90 và không chọn trùng số đã gọi', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Host Chọn Số',
      isPublic: true,
      maxPlayers: 8,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;

    expect(created.gameState.candidateTickets).toHaveLength(0);
    expect(created.gameState.myTickets).toHaveLength(0);
    expect(created.players.find((p) => p.isHost)?.ticketCount).toBe(0);
    await expect(roomService.refreshCandidateTickets(code)).rejects.toThrow(
      /tự động cấp tờ/i
    );

    await roomService.startMatch(code);
    await expect(gameService.claimKinh(code, { ticketId: 'any' })).rejects.toThrow(
      /Chủ phòng chỉ điều phối/i
    );

    const picked = await gameService.callNumber(code, 33);
    expect(picked).toBe(33);

    const stateAfterPick = await roomService.getRoom(code);
    expect(stateAfterPick.gameState.calledNumbers).toContain(33);
    expect(stateAfterPick.gameState.myTickets).toHaveLength(0);

    await expect(gameService.callNumber(code, 33)).rejects.toThrow(/đã được chọn/i);

    // Chuyển sang người chơi khác trong phòng -> không được quyền chọn số
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.joinRoom(code);

    await expect(gameService.callNumber(code, 34)).rejects.toThrow(/Chỉ chủ phòng/i);
  });

  it('khi 1 player Kinh thì lập tức dừng phòng chơi, trả về dãy số thắng và host bắt đầu lại được', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Kinh Dừng Ngay',
      isPublic: true,
      maxPlayers: 8,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;

    // Loại bỏ bot ở ván test để chỉ kiểm chứng lượt Kinh của người chơi thật
    const db = getMockDb();
    const roomRecord = db.rooms.find((r) => r.summary.code === code)!;
    roomRecord.players = roomRecord.players.filter((p) => !p.isBot);

    // Người chơi Tuấn Minh vào phòng -> hệ thống tự động cấp 1 tờ Lô Tô riêng
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const joinedMinh = await roomService.joinRoom(code);
    expect(joinedMinh.gameState.candidateTickets).toHaveLength(0);
    expect(joinedMinh.gameState.myTickets).toHaveLength(1);
    const chosen = joinedMinh.gameState.myTickets[0]!;

    // Đổi chế độ đánh dấu thủ công/tự động
    const updatedSetup = await roomService.updateSetup(code, {
      ticketCount: 1,
      markMode: 'manual',
    });
    expect(updatedSetup.players.find((p) => !p.isHost)?.markMode).toBe('manual');

    // Chủ phòng Mỹ Linh bắt đầu ván và chọn đủ 5 số hàng đầu tiên trên tờ của Tuấn Minh
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.startMatch(code);

    const firstRowNumbers = chosen.grid[0]!
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);

    for (const num of firstRowNumbers) {
      await gameService.callNumber(code, num);
    }

    // Tuấn Minh báo KINH -> phòng lập tức dừng và trả về dãy số thắng
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const kinhResult = await gameService.claimKinh(code, { ticketId: chosen.id });
    expect(kinhResult.valid).toBe(true);
    expect(kinhResult.winners).toHaveLength(1);
    expect(kinhResult.winners![0]!.winningNumbers).toEqual(firstRowNumbers);

    const stoppedRoom = await roomService.getRoom(code);
    expect(stoppedRoom.room.status).toBe('finished');
    expect(stoppedRoom.gameState.roundSummary?.winners[0]?.winningNumbers).toEqual(
      firstRowNumbers
    );

    // Sau khi dừng phòng do có người Kinh, chủ phòng không thể gọi thêm số
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await expect(gameService.callNumber(code, 89)).rejects.toThrow();

    // Host chọn Bắt đầu lại -> phòng quay về waiting; Host không có tờ còn player được cấp ngay 1 tờ mới
    await gameService.resetForNewRound(code);
    const hostRestarted = await roomService.getRoom(code);
    expect(hostRestarted.room.status).toBe('waiting');
    expect(hostRestarted.gameState.calledNumbers).toHaveLength(0);
    expect(hostRestarted.gameState.candidateTickets).toHaveLength(0);
    expect(hostRestarted.gameState.myTickets).toHaveLength(0);

    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const playerRestarted = await roomService.getRoom(code);
    expect(playerRestarted.gameState.candidateTickets).toHaveLength(0);
    expect(playerRestarted.gameState.myTickets).toHaveLength(1);
  });

  it('hỗ trợ giới hạn tối đa 200 người chơi trong 1 phòng và giới hạn giá trị vượt quá 200', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const room200 = await roomService.createRoom({
      name: 'Phòng Đại Hội 200 Người',
      isPublic: true,
      maxPlayers: 200,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    expect(room200.room.maxPlayers).toBe(200);

    const roomClamped = await roomService.createRoom({
      name: 'Phòng Vượt Quá 200',
      isPublic: true,
      maxPlayers: 350,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    expect(roomClamped.room.maxPlayers).toBe(200);
  });
});
