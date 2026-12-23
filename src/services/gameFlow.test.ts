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

    // Người chơi khác tham gia khi phòng còn chờ
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.joinRoom(code);

    // Chủ phòng bắt đầu ván và chọn số
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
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

    // Người chơi khác trong phòng không được quyền chọn số
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    await expect(gameService.callNumber(code, 34)).rejects.toThrow(/Chỉ chủ phòng/i);
  });

  it('khi 1 player Kinh thì phòng vẫn tiếp tục chơi, cho phép nhiều người Kinh và host bắt đầu lại được', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Kinh Nhiều Người',
      isPublic: true,
      maxPlayers: 8,
      maxWinners: 3,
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
    const chosenMinh = joinedMinh.gameState.myTickets[0]!;

    // Người chơi Cô Tư Bánh Tét cũng vào cùng phòng
    await authService.login({
      email: 'lan@lotophohoi.vn',
      password: '123456',
    });
    const joinedLan = await roomService.joinRoom(code);
    const chosenLan = joinedLan.gameState.myTickets[0]!;

    // Đổi chế độ đánh dấu thủ công/tự động
    const updatedSetup = await roomService.updateSetup(code, {
      ticketCount: 1,
      markMode: 'manual',
    });
    expect(updatedSetup.players.find((p) => p.displayName === 'Cô Tư Bánh Tét')?.markMode).toBe('manual');

    // Chủ phòng Mỹ Linh bắt đầu ván và chọn đủ 5 số hàng đầu tiên trên tờ của Tuấn Minh
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.startMatch(code);

    const minhRowNumbers = chosenMinh.grid[0]!
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);

    for (const num of minhRowNumbers) {
      await gameService.callNumber(code, num);
    }

    // Tuấn Minh báo KINH -> ghi nhận chiến thắng nhưng phòng VẪN playing, Tuấn Minh vẫn ở trong phòng
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const kinhMinh = await gameService.claimKinh(code, { ticketId: chosenMinh.id });
    expect(kinhMinh.valid).toBe(true);
    expect(kinhMinh.winners).toHaveLength(1);
    expect(kinhMinh.winners![0]!.winningNumbers).toEqual(minhRowNumbers);
    expect(kinhMinh.summary?.winners[0]?.winningNumbers).toEqual(minhRowNumbers);

    // Gọi lại claimKinh cho cùng người đã thắng -> idempotent, không nhân đôi
    const kinhMinhAgain = await gameService.claimKinh(code, { ticketId: chosenMinh.id });
    expect(kinhMinhAgain.valid).toBe(true);
    expect(kinhMinhAgain.winners).toHaveLength(1);

    const activeRoomAfterFirstWin = await roomService.getRoom(code);
    expect(activeRoomAfterFirstWin.room.status).toBe('playing');
    expect(activeRoomAfterFirstWin.players.some((p) => p.displayName === 'Tuấn Minh')).toBe(true);
    expect(activeRoomAfterFirstWin.gameState.roundSummary?.winners).toHaveLength(1);

    // Chủ phòng vẫn tiếp tục gọi thêm các số để Cô Tư Bánh Tét đủ hàng KINH
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    const alreadyCalled = new Set(activeRoomAfterFirstWin.gameState.calledNumbers);
    const lanRowNumbers = chosenLan.grid[0]!
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);
    for (const num of lanRowNumbers) {
      if (!alreadyCalled.has(num)) {
        await gameService.callNumber(code, num);
        alreadyCalled.add(num);
      }
    }

    // Cô Tư Bánh Tét báo KINH trong cùng phòng -> cả 2 người thắng đều được giữ lại
    await authService.login({
      email: 'lan@lotophohoi.vn',
      password: '123456',
    });
    const kinhLan = await gameService.claimKinh(code, { ticketId: chosenLan.id });
    expect(kinhLan.valid).toBe(true);
    expect(kinhLan.winners).toHaveLength(2);
    expect(kinhLan.winners!.map((w) => w.displayName)).toEqual([
      'Tuấn Minh',
      'Cô Tư Bánh Tét',
    ]);

    const activeRoomAfterSecondWin = await roomService.getRoom(code);
    expect(activeRoomAfterSecondWin.room.status).toBe('playing');
    expect(activeRoomAfterSecondWin.gameState.roundSummary?.winners).toHaveLength(2);

    // Host chọn Bắt đầu lại -> phòng quay về waiting; Host không có tờ còn player được cấp ngay 1 tờ mới
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await gameService.resetForNewRound(code);
    const hostRestarted = await roomService.getRoom(code);
    expect(hostRestarted.room.status).toBe('waiting');
    expect(hostRestarted.gameState.calledNumbers).toHaveLength(0);
    expect(hostRestarted.gameState.roundSummary).toBeNull();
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

  it('đổi tên chủ phòng/người chơi ở phòng chờ giữ nguyên quyền host và chặn đổi tên khi đang chơi', async () => {
    const guestRes = await authService.loginAsGuest({ displayName: 'Chủ Phòng A' });
    const originalHostId = guestRes.user.id;

    const created = await roomService.createRoom({
      name: 'Phòng Kiểm Tra Đổi Tên',
      isPublic: true,
      maxPlayers: 8,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;

    // Đổi tên khi phòng đang chờ: giữ nguyên hostId, cập nhật hostName & displayName
    const renamedHost = await authService.updateDisplayName('Chủ Phòng Mới', code);
    expect(renamedHost.id).toBe(originalHostId);
    expect(renamedHost.displayName).toBe('Chủ Phòng Mới');

    const lobbyAfterRename = await roomService.getRoom(code);
    expect(lobbyAfterRename.room.hostId).toBe(originalHostId);
    expect(lobbyAfterRename.room.hostName).toBe('Chủ Phòng Mới');
    expect(lobbyAfterRename.players.find((p) => p.isHost)?.displayName).toBe('Chủ Phòng Mới');

    // Khi bắt đầu ván (status === 'playing'): chặn đổi tên
    await roomService.startMatch(code);
    await expect(
      authService.updateDisplayName('Tên Gian Lận', code)
    ).rejects.toThrow(/Không thể đổi tên khi ván đấu đang diễn ra/i);

    // Đổi tên vẫn phải bị chặn kể cả khi không truyền currentRoomCode
    await expect(authService.updateDisplayName('Tên Gian Lận 2')).rejects.toThrow(
      /Không thể đổi tên khi ván đấu đang diễn ra/i
    );

    // Khi phòng đã khóa trong lúc chơi, rời tạm vẫn giữ player cũ để vào lại nên đổi tên vẫn bị khóa
    await roomService.leaveRoom(code);
    await expect(authService.updateDisplayName('Chủ Phòng Tạm Rời')).rejects.toThrow(
      /Không thể đổi tên khi ván đấu đang diễn ra/i
    );

    // Sau khi ván đấu kết thúc / quay về phòng chờ, có thể đổi tên bình thường và giữ nguyên hostId
    await gameService.resetForNewRound(code);
    const afterReset = await authService.updateDisplayName('Chủ Phòng Tự Do', code);
    expect(afterReset.id).toBe(originalHostId);
    expect(afterReset.displayName).toBe('Chủ Phòng Tự Do');
  });

  it('người chơi đã KINH vô tình rời phòng rồi quay lại vẫn giữ nguyên kết quả KINH và đúng tờ vé thắng', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Kiểm Tra Quay Lại',
      isPublic: true,
      maxPlayers: 2,
      maxWinners: 2,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    expect(created.room.maxWinners).toBe(1);
    const code = created.room.code;

    // Người chơi Tuấn Minh vào phòng (phòng đủ 2/2)
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const joinedMinh = await roomService.joinRoom(code);
    const minhTicket = joinedMinh.gameState.myTickets[0]!;
    const minhUserId = joinedMinh.players.find((p) => p.displayName === 'Tuấn Minh')!.userId;

    // Host bắt đầu ván và gọi đủ 5 số hàng đầu của Tuấn Minh
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.startMatch(code);
    const winningRowNums = minhTicket.grid[0]!
      .filter((n): n is number => n !== null)
      .sort((a, b) => a - b);
    for (const num of winningRowNums) {
      await gameService.callNumber(code, num);
    }

    // Tuấn Minh báo KINH thành công
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const winRes = await gameService.claimKinh(code, { ticketId: minhTicket.id });
    expect(winRes.valid).toBe(true);

    // Tuấn Minh vô tình rời phòng
    await roomService.leaveRoom(code);

    // Một người chơi mới (Cô Tư Bánh Tét) không thể chen vào khi phòng đã bắt đầu/đã kết thúc
    await authService.login({
      email: 'lan@lotophohoi.vn',
      password: '123456',
    });
    await expect(roomService.joinRoom(code)).rejects.toThrow(/không thể tham gia mới/i);

    // Tuấn Minh quay lại phòng: vẫn vào lại được, giữ nguyên kết quả KINH & đúng tờ vé thắng!
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const rejoined = await roomService.joinRoom(code);
    expect(rejoined.room.status).toBe('finished');
    expect(rejoined.gameState.roundSummary?.winners.some((w) => w.userId === minhUserId)).toBe(true);
    expect(rejoined.gameState.myTickets[0]?.id).toBe(minhTicket.id);
    expect(rejoined.gameState.roundSummary?.winningTicketsByUser[minhUserId]?.[0]?.id).toBe(
      minhTicket.id
    );
  });

  it('dừng phòng ngay lập tức khi số người KINH đạt giới hạn maxWinners', async () => {
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Giới Hạn 2 Người Kinh',
      isPublic: true,
      maxPlayers: 6,
      maxWinners: 2,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;
    expect(created.room.maxWinners).toBe(2);

    await authService.login({ email: 'minh@lotophohoi.vn', password: '123456' });
    const joinedMinh = await roomService.joinRoom(code);
    const minhTicket = joinedMinh.gameState.myTickets[0]!;

    await authService.login({ email: 'lan@lotophohoi.vn', password: '123456' });
    const joinedLan = await roomService.joinRoom(code);
    const lanTicket = joinedLan.gameState.myTickets[0]!;

    // Chủ phòng bắt đầu ván và gọi đủ 5 số hàng đầu của Tuấn Minh
    await authService.login({ email: 'linh@lotophohoi.vn', password: '123456' });
    await roomService.startMatch(code);
    const called = new Set<number>();
    for (const num of minhTicket.grid[0]!.filter((n): n is number => n !== null)) {
      await gameService.callNumber(code, num);
      called.add(num);
    }

    // Người thứ 1 KINH -> phòng VẪN playing vì maxWinners = 2
    await authService.login({ email: 'minh@lotophohoi.vn', password: '123456' });
    const win1 = await gameService.claimKinh(code, { ticketId: minhTicket.id });
    expect(win1.valid).toBe(true);
    expect((await roomService.getRoom(code)).room.status).toBe('playing');

    // Chủ phòng gọi tiếp đủ 5 số hàng đầu của Cô Tư Bánh Tét
    await authService.login({ email: 'linh@lotophohoi.vn', password: '123456' });
    for (const num of lanTicket.grid[0]!.filter((n): n is number => n !== null)) {
      if (!called.has(num)) {
        await gameService.callNumber(code, num);
        called.add(num);
      }
    }

    // Người thứ 2 KINH -> đủ 2/2, phòng DỪNG NGAY LẬP TỨC (status === 'finished')
    await authService.login({ email: 'lan@lotophohoi.vn', password: '123456' });
    const win2 = await gameService.claimKinh(code, { ticketId: lanTicket.id });
    expect(win2.valid).toBe(true);
    expect(win2.winners).toHaveLength(2);
    expect((await roomService.getRoom(code)).room.status).toBe('finished');

    // Hô thêm số hoặc báo KINH lại sau khi dừng đều không tiếp tục chơi được
    await authService.login({ email: 'linh@lotophohoi.vn', password: '123456' });
    const uncalled = Array.from({ length: 90 }, (_, i) => i + 1).find((n) => !called.has(n))!;
    await expect(gameService.callNumber(code, uncalled)).rejects.toThrow(/chưa diễn ra hoặc đã dừng/i);
  });

  it('khóa phòng khi đã bắt đầu: chặn người mới nhưng vẫn giữ player cũ và playerCount để vào lại', async () => {
    await authService.login({ email: 'linh@lotophohoi.vn', password: '123456' });
    const created = await roomService.createRoom({
      name: 'Phòng Khóa Sau Khi Bắt Đầu',
      isPublic: true,
      maxPlayers: 10,
      maxWinners: 2,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const code = created.room.code;

    await authService.login({ email: 'minh@lotophohoi.vn', password: '123456' });
    const joinedMinh = await roomService.joinRoom(code);
    const minhTicketId = joinedMinh.gameState.myTickets[0]!.id;

    await authService.login({ email: 'linh@lotophohoi.vn', password: '123456' });
    await roomService.startMatch(code);
    const summaryBefore = await roomService.getRoomSummary(code);
    expect(summaryBefore.room.playerCount).toBe(2);

    // Người chơi mới (Cô Tư Bánh Tét) bị chặn vì phòng đã bắt đầu
    await authService.login({ email: 'lan@lotophohoi.vn', password: '123456' });
    await expect(roomService.joinRoom(code)).rejects.toMatchObject({
      code: 'ROOM_LOCKED',
      status: 403,
    });

    // Người chơi cũ (Tuấn Minh) bị thoát vẫn giữ chỗ cũ và vào lại đúng tờ vé
    await authService.login({ email: 'minh@lotophohoi.vn', password: '123456' });
    await roomService.leaveRoom(code);
    const summaryAfterLeave = await roomService.getRoomSummary(code);
    expect(summaryAfterLeave.room.playerCount).toBe(2);

    const rejoinedMinh = await roomService.joinRoom(code);
    expect(rejoinedMinh.gameState.myTickets[0]?.id).toBe(minhTicketId);
  });
});
