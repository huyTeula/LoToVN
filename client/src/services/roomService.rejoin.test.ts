// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { getTicketSignature } from '../game/rules';
import {
  clearActiveRoomSession,
  clearExplicitRoomLeave,
  readActiveRoomSession,
  readActiveRoomSessionForUser,
  saveActiveRoomSession,
} from '../utils/activeRoomStorage';
import { authService } from './authService';
import { gameService } from './gameService';
import {
  activateBotModeScript,
  deactivateBotModeScript,
  getMockDb,
} from './mockDatabase';
import { roomService } from './roomService';

describe('Room leave & rejoin ticket persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    deactivateBotModeScript();
  });

  it('giữ nguyên tờ Lô Tô đã chọn khi người chơi rời phòng chờ và quay lại', async () => {
    activateBotModeScript();
    const { user } = await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });

    const joined = await roomService.joinRoom('HOI88');
    expect(joined.gameState.candidateTickets).toHaveLength(4);

    const chosen = joined.gameState.candidateTickets[1]!;
    const afterSelect = await roomService.selectTicket('HOI88', chosen.id);
    expect(afterSelect.gameState.myTickets).toHaveLength(1);
    expect(afterSelect.gameState.myTickets[0]!.id).toBe(chosen.id);

    saveActiveRoomSession({
      userId: user.id,
      roomCode: 'HOI88',
      matchId: null,
      roomStatus: 'waiting',
      selectedTicket: chosen,
      candidateTickets: afterSelect.gameState.candidateTickets,
      markMode: 'manual',
      markedNumbers: [],
    });

    await roomService.leaveRoom('HOI88');
    // Gọi leaveRoom lần 2 không được phép xóa snapshot tờ đã chọn
    await roomService.leaveRoom('HOI88');

    const rejoined = await roomService.joinRoom('HOI88');
    expect(rejoined.gameState.myTickets).toHaveLength(1);
    expect(getTicketSignature(rejoined.gameState.myTickets[0]!)).toBe(
      getTicketSignature(chosen)
    );
  });

  it('không để người chơi khác nhận trùng tờ của người chơi đang tạm rời phòng', async () => {
    activateBotModeScript();
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    const joinedLinh = await roomService.joinRoom('HOI88');
    const chosenLinh = joinedLinh.gameState.candidateTickets[0]!;
    await roomService.selectTicket('HOI88', chosenLinh.id);
    await roomService.leaveRoom('HOI88');

    // Người chơi khác vào phòng trong lúc Mỹ Linh tạm rời
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    const joinedMinh = await roomService.joinRoom('HOI88');
    const minhSigs = new Set(
      joinedMinh.gameState.candidateTickets.map((t) => getTicketSignature(t))
    );
    expect(minhSigs.has(getTicketSignature(chosenLinh))).toBe(false);

    // Mỹ Linh quay lại vẫn nhận lại đúng tờ của mình
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    const rejoinedLinh = await roomService.joinRoom('HOI88');
    expect(rejoinedLinh.gameState.myTickets).toHaveLength(1);
    expect(getTicketSignature(rejoinedLinh.gameState.myTickets[0]!)).toBe(
      getTicketSignature(chosenLinh)
    );
  });

  it('giữ nguyên tờ Lô Tô và số đã đánh dấu khi rời phòng đang chơi rồi quay lại', async () => {
    // Chủ phòng (Tuấn Minh) tạo phòng nhưng không chọn tờ Lô Tô
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });

    const created = await roomService.createRoom({
      name: 'Phòng Test Rejoin',
      isPublic: true,
      maxPlayers: 8,
      callSpeed: 'medium',
      callMode: 'manual',
      kickOnFalseKinh: true,
    });
    const roomCode = created.room.code;
    expect(created.gameState.candidateTickets).toHaveLength(0);
    expect(created.gameState.myTickets).toHaveLength(0);

    // Người chơi (Mỹ Linh) vào phòng, chọn tờ và chế độ thủ công
    const { user: linh } = await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    const joinedLinh = await roomService.joinRoom(roomCode);
    const chosen = joinedLinh.gameState.candidateTickets[2]!;
    await roomService.selectTicket(roomCode, chosen.id);
    await roomService.updateSetup(roomCode, { ticketCount: 1, markMode: 'manual' });

    // Chủ phòng bắt đầu ván và hô 1 số
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.startMatch(roomCode);
    const called = await gameService.callNextNumber(roomCode);

    // Mỹ Linh đánh dấu số vừa hô, rời phòng rồi quay lại
    await authService.login({
      email: 'linh@lotophohoi.vn',
      password: '123456',
    });
    await gameService.syncMarkedNumbers(roomCode, [called]);
    const playingState = await roomService.getRoom(roomCode);
    saveActiveRoomSession({
      userId: linh.id,
      roomCode,
      matchId: playingState.gameState.matchId,
      roomStatus: 'playing',
      selectedTicket: chosen,
      candidateTickets: playingState.gameState.candidateTickets,
      markMode: 'manual',
      markedNumbers: [called],
    });

    await roomService.leaveRoom(roomCode);
    const rejoined = await roomService.joinRoom(roomCode);

    expect(rejoined.room.status).toBe('playing');
    expect(rejoined.gameState.myTickets).toHaveLength(1);
    expect(getTicketSignature(rejoined.gameState.myTickets[0]!)).toBe(
      getTicketSignature(chosen)
    );
    expect(rejoined.gameState.myMarkedNumbers).toContain(called);

    // Chủ phòng kết thúc phòng chơi sẽ xóa sạch phòng và localStorage
    await authService.login({
      email: 'minh@lotophohoi.vn',
      password: '123456',
    });
    await roomService.closeRoom(roomCode);
    expect(readActiveRoomSession()).toBeNull();
    const db = getMockDb();
    expect(db.rooms.some((r) => r.summary.code === roomCode)).toBe(false);
  });

  it('localStorage chỉ lưu duy nhất thông tin của 1 player đang hoạt động', () => {
    clearActiveRoomSession();
    clearExplicitRoomLeave();

    saveActiveRoomSession({
      userId: 'usr_linh',
      roomCode: 'HOI88',
      matchId: null,
      roomStatus: 'waiting',
      selectedTicket: null,
      candidateTickets: [],
      markMode: 'auto',
      markedNumbers: [],
    });

    expect(readActiveRoomSessionForUser('usr_linh')?.roomCode).toBe('HOI88');
    // Khi tài khoản khác đọc session trên cùng thiết bị sẽ tự dọn session cũ
    expect(readActiveRoomSessionForUser('usr_minh')).toBeNull();
    expect(readActiveRoomSession()).toBeNull();
  });
});
