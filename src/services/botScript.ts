import { generateUniqueTickets } from '../game/rules';
import type { LotoTicket, RoomPlayer } from '../types';
import type { MockDbState, MockRoomRecord } from './mockDatabase';

const BOT_MODE_STORAGE_KEY = 'loto_pho_hoi_bot_mode_v1';
export const BOT_MODE_CHANGED_EVENT = 'loto:bot-mode-changed';
export const MAX_PLAYER_BOTS_PER_ROOM = 4;

interface BotPersona {
  idSuffix: string;
  displayName: string;
  avatarId: string;
}

const PLAYER_BOT_PERSONAS: BotPersona[] = [
  { idSuffix: 'co_tu', displayName: 'Cô Tư Bánh Ít (Bot)', avatarId: 'apricot' },
  { idSuffix: 'chu_sau', displayName: 'Chú Sáu Đờn Cò (Bot)', avatarId: 'drum' },
  { idSuffix: 'be_ba', displayName: 'Bé Ba Phố Cổ (Bot)', avatarId: 'lantern' },
  { idSuffix: 'cau_ut', displayName: 'Cậu Út Lô Tô (Bot)', avatarId: 'lion' },
  { idSuffix: 'chu_bay', displayName: 'Chú Bảy Kéo Đờn (Bot)', avatarId: 'drum' },
  { idSuffix: 'be_tieu', displayName: 'Bé Tiêu (Bot)', avatarId: 'lantern' },
  { idSuffix: 'bac_nam', displayName: 'Bác Năm Hội Xuân (Bot)', avatarId: 'jade' },
  { idSuffix: 'chi_ba', displayName: 'Chị Ba Trà Sữa (Bot)', avatarId: 'moon' },
  { idSuffix: 'cau_tam', displayName: 'Cậu Tám Đờn Ca (Bot)', avatarId: 'carp' },
  { idSuffix: 'mo_tu', displayName: 'Mợ Tư Hội An (Bot)', avatarId: 'peach' },
];

export function isBotModeEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(BOT_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeBotModeFlag(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BOT_MODE_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Bỏ qua lỗi storage
  }
}

export function notifyBotModeChanged(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ enabled: boolean }>(BOT_MODE_CHANGED_EVENT, {
      detail: { enabled },
    })
  );
}

export function isBotHostedRoom(room: MockRoomRecord): boolean {
  if (room.summary.hostId.startsWith('bot_')) return true;
  const host = room.players.find((p) => p.isHost);
  return Boolean(host?.isBot);
}

/**
 * Loại bỏ toàn bộ phòng do Bot làm chủ và mọi người chơi Bot khỏi các phòng hiện có
 * khi Chế độ Bot đang tắt.
 */
export function stripBotsWhenDisabled(db: MockDbState): boolean {
  let changed = false;
  const keptRooms: MockRoomRecord[] = [];

  for (const room of db.rooms) {
    if (isBotHostedRoom(room)) {
      changed = true;
      continue;
    }

    const botIds = new Set(room.players.filter((p) => p.isBot).map((p) => p.userId));
    if (botIds.size > 0) {
      changed = true;
      room.players = room.players.filter((p) => !p.isBot);
      for (const botId of botIds) {
        delete room.ticketsByUser[botId];
        delete room.candidateTicketsByUser[botId];
        delete room.markedByUser[botId];
        if (room.playerSnapshots) {
          delete room.playerSnapshots[botId];
        }
      }
      room.eliminatedUserIds = room.eliminatedUserIds.filter((id) => !botIds.has(id));
      room.summary.playerCount = room.players.length;
    }

    keptRooms.push(room);
  }

  if (changed) {
    db.rooms = keptRooms;
  }
  return changed;
}

/**
 * Đồng bộ các số đã đánh dấu trên tờ của tất cả Bot người chơi theo danh sách số đã gọi.
 */
export function syncBotMarkedNumbers(room: MockRoomRecord): void {
  if (!isBotModeEnabled()) return;
  const calledSet = new Set(room.calledNumbers);

  for (const player of room.players) {
    if (!player.isBot || player.isHost || player.isEliminated) continue;
    const tickets = room.ticketsByUser[player.userId] ?? [];
    const matched = new Set<number>();
    for (const ticket of tickets) {
      for (const row of ticket.grid) {
        for (const cell of row) {
          if (cell !== null && calledSet.has(cell)) {
            matched.add(cell);
          }
        }
      }
    }
    const nextMarked = Array.from(matched).sort((a, b) => a - b);
    room.markedByUser[player.userId] = nextMarked;
    room.playerSnapshots = room.playerSnapshots ?? {};
    room.playerSnapshots[player.userId] = {
      selectedTicket: tickets[0] ?? null,
      candidateTickets: [],
      markMode: player.markMode,
      markedNumbers: nextMarked,
      isEliminated: player.isEliminated,
    };
  }
}

function generateUniqueRoomCode(existingCodes: Set<string>, preferredCode: string): string {
  if (!existingCodes.has(preferredCode)) {
    existingCodes.add(preferredCode);
    return preferredCode;
  }
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)]!;
    }
    if (!existingCodes.has(code)) {
      existingCodes.add(code);
      return code;
    }
  }
  return `BOT${Date.now().toString().slice(-3)}`;
}

function buildBotHostedRoom(options: {
  code: string;
  name: string;
  callSpeed: 'medium' | 'fast';
  hostBot: { userId: string; displayName: string; avatarId: string; virtualCoins: number };
  playerBots: Array<{
    userId: string;
    displayName: string;
    avatarId: string;
    markMode: 'auto' | 'manual';
    virtualCoins: number;
  }>;
  seedBase: number;
  usedSignaturesCollector: (room: MockRoomRecord) => Set<string>;
  syncSnapshot: (room: MockRoomRecord, userId: string) => void;
}): MockRoomRecord {
  const hostPlayer: RoomPlayer = {
    userId: options.hostBot.userId,
    displayName: options.hostBot.displayName,
    avatarId: options.hostBot.avatarId,
    isHost: true,
    isReady: true,
    isBot: true,
    isEliminated: false,
    ticketCount: 0,
    markMode: 'auto',
    virtualCoins: options.hostBot.virtualCoins,
  };

  const botPlayers: RoomPlayer[] = options.playerBots.map((b) => ({
    userId: b.userId,
    displayName: b.displayName,
    avatarId: b.avatarId,
    isHost: false,
    isReady: true,
    isBot: true,
    isEliminated: false,
    ticketCount: 1,
    markMode: b.markMode,
    virtualCoins: b.virtualCoins,
  }));

  const players = [hostPlayer, ...botPlayers];

  const room: MockRoomRecord = {
    summary: {
      code: options.code,
      name: options.name,
      hostId: hostPlayer.userId,
      hostName: hostPlayer.displayName,
      isPublic: true,
      hasPassword: false,
      maxPlayers: 12,
      maxWinners: 2,
      playerCount: players.length,
      status: 'waiting',
      callSpeed: options.callSpeed,
      callMode: 'auto',
      createdAt: new Date().toISOString(),
    },
    kickOnFalseKinh: true,
    players,
    ticketsByUser: {},
    candidateTicketsByUser: {},
    markedByUser: {},
    calledNumbers: [],
    remainingNumbers: [],
    matchId: null,
    startedAt: null,
    eliminatedUserIds: [],
    roundSummary: null,
    playerSnapshots: {},
  };

  room.ticketsByUser[hostPlayer.userId] = [];
  room.candidateTicketsByUser[hostPlayer.userId] = [];
  options.syncSnapshot(room, hostPlayer.userId);

  botPlayers.forEach((bot, idx) => {
    const used = options.usedSignaturesCollector(room);
    const tickets: LotoTicket[] = generateUniqueTickets(1, used, options.seedBase + idx * 101);
    room.ticketsByUser[bot.userId] = tickets;
    room.candidateTicketsByUser[bot.userId] = [];
    options.syncSnapshot(room, bot.userId);
  });

  return room;
}

/**
 * Tạo đúng 2 phòng chơi trống (chưa có người chơi thật) khi bật Chế độ Bot;
 * mỗi phòng có 1 Bot làm Host và 3 Bot khác làm người chơi cùng nhận số & báo KINH.
 */
export function ensureTwoBotHostedRooms(
  db: MockDbState,
  usedSignaturesCollector: (room: MockRoomRecord) => Set<string>,
  syncSnapshot: (room: MockRoomRecord, userId: string) => void
): MockRoomRecord[] {
  const existingBotRooms = db.rooms.filter((r) => isBotHostedRoom(r));
  if (existingBotRooms.length >= 2) {
    return existingBotRooms;
  }

  const existingCodes = new Set(db.rooms.map((r) => r.summary.code.toUpperCase()));
  const created: MockRoomRecord[] = [];

  const needed = 2 - existingBotRooms.length;
  const templates = [
    {
      preferredCode: 'HOI88',
      name: 'Đêm Hội Hoa Đăng (Bot)',
      callSpeed: 'medium' as const,
      hostBot: {
        userId: 'bot_co_sau',
        displayName: 'Cô Sáu Chợ Lớn (Bot)',
        avatarId: 'peach',
        virtualCoins: 890,
      },
      playerBots: [
        {
          userId: 'bot_chu_bay',
          displayName: 'Chú Bảy Kéo Đờn (Bot)',
          avatarId: 'drum',
          markMode: 'auto' as const,
          virtualCoins: 640,
        },
        {
          userId: 'bot_be_tieu',
          displayName: 'Bé Tiêu (Bot)',
          avatarId: 'lantern',
          markMode: 'auto' as const,
          virtualCoins: 510,
        },
        {
          userId: 'bot_bac_nam',
          displayName: 'Bác Năm Hội Xuân (Bot)',
          avatarId: 'jade',
          markMode: 'auto' as const,
          virtualCoins: 720,
        },
      ],
      seedBase: 8800,
    },
    {
      preferredCode: 'TET26',
      name: 'Xóm Chợ Quê - Tốc Độ Nhanh (Bot)',
      callSpeed: 'fast' as const,
      hostBot: {
        userId: 'bot_anh_hai',
        displayName: 'Anh Hai Lúa (Bot)',
        avatarId: 'hat',
        virtualCoins: 1120,
      },
      playerBots: [
        {
          userId: 'bot_chi_ba',
          displayName: 'Chị Ba Trà Sữa (Bot)',
          avatarId: 'moon',
          markMode: 'auto' as const,
          virtualCoins: 730,
        },
        {
          userId: 'bot_cau_tam',
          displayName: 'Cậu Tám Đờn Ca (Bot)',
          avatarId: 'carp',
          markMode: 'auto' as const,
          virtualCoins: 610,
        },
        {
          userId: 'bot_mo_tu',
          displayName: 'Mợ Tư Hội An (Bot)',
          avatarId: 'apricot',
          markMode: 'auto' as const,
          virtualCoins: 680,
        },
      ],
      seedBase: 2600,
    },
  ];

  const existingHostIds = new Set(existingBotRooms.map((r) => r.summary.hostId));
  const candidatesToBuild = templates.filter((tpl) => !existingHostIds.has(tpl.hostBot.userId));

  for (let i = 0; i < needed; i++) {
    const tpl = candidatesToBuild[i] ?? templates[i]!;
    const code = generateUniqueRoomCode(existingCodes, tpl.preferredCode);
    const room = buildBotHostedRoom({
      code,
      name: tpl.name,
      callSpeed: tpl.callSpeed,
      hostBot: {
        ...tpl.hostBot,
        userId:
          existingHostIds.has(tpl.hostBot.userId)
            ? `${tpl.hostBot.userId}_${Date.now()}_${i}`
            : tpl.hostBot.userId,
      },
      playerBots: tpl.playerBots.map((b, idx) => ({
        ...b,
        userId:
          existingHostIds.has(tpl.hostBot.userId)
            ? `${b.userId}_${Date.now()}_${idx}`
            : b.userId,
      })),
      seedBase: tpl.seedBase + i * 17,
      usedSignaturesCollector,
      syncSnapshot,
    });
    db.rooms.push(room);
    created.push(room);
  }

  return created;
}

export function pickNextBotPlayerForRoom(room: Pick<MockRoomRecord, 'players'>): RoomPlayer {
  const existingNames = new Set(room.players.map((p) => p.displayName));
  const persona =
    PLAYER_BOT_PERSONAS.find((p) => !existingNames.has(p.displayName)) ??
    PLAYER_BOT_PERSONAS[room.players.length % PLAYER_BOT_PERSONAS.length]!;

  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  return {
    userId: `bot_${persona.idSuffix}_${suffix}`,
    displayName: persona.displayName,
    avatarId: persona.avatarId,
    isHost: false,
    isReady: true,
    isBot: true,
    isEliminated: false,
    ticketCount: 1,
    markMode: 'auto',
    virtualCoins: 500 + Math.floor(Math.random() * 600),
  };
}
