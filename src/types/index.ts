export type UserRole = 'Player' | 'Admin';

export type AccountStatus = 'Active' | 'Locked';

export type LanguageCode = 'vi' | 'en';

export type ThemeMode = 'light' | 'dark';

export type CallSpeed = 'slow' | 'medium' | 'fast';

export type CallMode = 'auto' | 'manual';

export type MarkMode = 'auto' | 'manual';

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export type LeaderboardPeriod = 'day' | 'week' | 'month' | 'all';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarId: string;
  role: UserRole;
  status: AccountStatus;
  virtualCoins: number;
  joinedAt: string;
  lastDailyClaimAt?: string | null;
  isGuest?: boolean;
}

export interface UserStats {
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
}

export interface MatchHistoryItem {
  matchId: string;
  roomCode: string;
  roomName: string;
  playedAt: string;
  playerCount: number;
  ticketsUsed: number;
  calledCount: number;
  isWinner: boolean;
  coinsEarned: number;
}

export interface UserProfileResponse {
  user: User;
  stats: UserStats;
  recentMatches: MatchHistoryItem[];
}

export interface AuthResponse {
  user: User;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface GuestLoginRequest {
  displayName: string;
}

export interface UpdateProfileRequest {
  displayName: string;
  avatarId: string;
}

export interface DailyRewardResponse {
  virtualCoins: number;
  rewardAmount: number;
  claimedAt: string;
}

/**
 * Lưới tờ Lô Tô: 9 hàng x 9 cột, ô trống là null.
 */
export type TicketGrid = (number | null)[][];

export interface LotoTicket {
  id: string;
  seed: number;
  grid: TicketGrid;
}

export interface RoomSummary {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  isPublic: boolean;
  hasPassword: boolean;
  maxPlayers: number;
  playerCount: number;
  status: RoomStatus;
  callSpeed: CallSpeed;
  callMode: CallMode;
  maxWinners?: number;
  createdAt: string;
}

export interface RoomPlayer {
  userId: string;
  displayName: string;
  avatarId: string;
  isHost: boolean;
  isReady: boolean;
  isBot?: boolean;
  isEliminated: boolean;
  ticketCount: number;
  markMode: MarkMode;
  virtualCoins: number;
}

export interface RoundWinner {
  userId: string;
  displayName: string;
  avatarId: string;
  ticketId: string;
  winningRows: number[];
  winningNumbers?: number[];
  coinsRewarded: number;
}

export interface RoundSummary {
  matchId: string;
  roomCode: string;
  endedAt: string;
  totalCalled: number;
  calledNumbers: number[];
  winners: RoundWinner[];
  winningTicketsByUser: Record<string, LotoTicket[]>;
}

export interface GameStateSnapshot {
  roomCode: string;
  status: RoomStatus;
  matchId: string | null;
  calledNumbers: number[];
  lastCalledNumber: number | null;
  startedAt: string | null;
  myTickets: LotoTicket[];
  candidateTickets: LotoTicket[];
  myMarkedNumbers: number[];
  eliminatedUserIds: string[];
  roundSummary: RoundSummary | null;
}

export interface RoomDetail {
  room: RoomSummary;
  kickOnFalseKinh: boolean;
  players: RoomPlayer[];
  gameState: GameStateSnapshot;
}

export interface CreateRoomRequest {
  name: string;
  isPublic: boolean;
  password?: string;
  maxPlayers: number;
  maxWinners?: number;
  callSpeed: CallSpeed;
  callMode: CallMode;
  kickOnFalseKinh: boolean;
}

export interface JoinRoomRequest {
  password?: string;
}

export interface UpdatePlayerSetupRequest {
  ticketCount: number;
  markMode: MarkMode;
}

export interface ClaimKinhRequest {
  ticketId: string;
}

export interface ClaimKinhResult {
  valid: boolean;
  pending?: boolean;
  reason?: string;
  eliminated: boolean;
  winners?: RoundWinner[];
  summary?: RoundSummary;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarId: string;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number;
  virtualCoins: number;
}

export type ReportReason = 'spam' | 'offensive_chat' | 'harassment' | 'cheating' | 'other';

export type ReportStatus = 'Pending' | 'Resolved' | 'Dismissed';

export interface CreateReportRequest {
  targetUserId: string;
  roomCode?: string;
  reason: ReportReason;
  note: string;
}

export interface PlayerReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetUserId: string;
  targetUserName: string;
  targetUserStatus: AccountStatus;
  roomCode?: string;
  reason: ReportReason;
  note: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface AdminUserListQuery {
  search?: string;
  status?: AccountStatus | 'all';
  page: number;
  pageSize: number;
}

export interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface AdminMatchRecord {
  matchId: string;
  roomCode: string;
  roomName: string;
  startedAt: string;
  endedAt: string;
  playerNames: string[];
  winnerNames: string[];
  calledNumbers: number[];
}

export interface AdminDailyStat {
  date: string;
  label: string;
  matches: number;
}

export interface AdminDashboardStats {
  onlineUsers: number;
  activeRooms: number;
  matchesToday: number;
  pendingReports: number;
  totalUsers: number;
  dailyMatches: AdminDailyStat[];
}

export interface ApiErrorPayload {
  code: string;
  message: string;
}

export type HubConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
