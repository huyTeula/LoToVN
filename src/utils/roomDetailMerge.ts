import type { RoomDetail, RoomPlayer } from '../types';
import type { FirestoreRoomLiteUpdate } from '../services/firebaseRoomStore';

/**
 * Hợp nhất bản cập nhật siêu nhẹ từ Firestore (chỉ `rooms/{code}` + `players/{uid}`)
 * vào state RoomDetail hiện có mà không cần tải lại toàn bộ 200 players.
 */
export function mergeRoomLiteUpdate(
  prev: RoomDetail,
  lite: FirestoreRoomLiteUpdate
): RoomDetail {
  const eliminatedSet = new Set(lite.eliminatedUserIds);
  let players: RoomPlayer[] = prev.players.map((p) => {
    const isMe = lite.myPlayer && p.userId === lite.myPlayer.userId;
    if (isMe && lite.myPlayer) {
      return {
        ...lite.myPlayer,
        isEliminated: lite.myPlayer.isHost
          ? false
          : eliminatedSet.has(lite.myPlayer.userId) || lite.myPlayer.isEliminated,
      };
    }
    return {
      ...p,
      isEliminated: p.isHost ? false : eliminatedSet.has(p.userId),
    };
  });

  if (lite.myPlayer && !players.some((p) => p.userId === lite.myPlayer!.userId)) {
    players = [...players, lite.myPlayer];
  }

  players.sort((a, b) => {
    if (a.isHost && !b.isHost) return -1;
    if (!a.isHost && b.isHost) return 1;
    return 0;
  });

  const nextTickets = lite.hasMyPlayerSnapshot
    ? lite.myTicket
      ? [lite.myTicket]
      : []
    : prev.gameState.myTickets;

  const called = lite.calledNumbers;

  return {
    ...prev,
    room: lite.room,
    kickOnFalseKinh: lite.kickOnFalseKinh,
    players,
    gameState: {
      ...prev.gameState,
      roomCode: lite.room.code,
      status: lite.room.status,
      matchId: lite.matchId,
      calledNumbers: called,
      lastCalledNumber: called.length > 0 ? called[called.length - 1] ?? null : null,
      startedAt: lite.startedAt,
      myTickets: nextTickets,
      myMarkedNumbers: lite.hasMyPlayerSnapshot
        ? lite.myMarkedNumbers
        : prev.gameState.myMarkedNumbers,
      eliminatedUserIds: lite.eliminatedUserIds,
      roundSummary: lite.roundSummary,
    },
  };
}
