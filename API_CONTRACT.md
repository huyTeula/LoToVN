# API CONTRACT — Lô Tô Phố Hội (Frontend ↔ ASP.NET Core .NET 10 + SignalR)

Tài liệu này mô tả chính xác mọi REST API, SignalR Hub, sự kiện realtime và cấu trúc dữ liệu (DTO) mà frontend React (`src/`) yêu cầu từ backend ASP.NET Core (.NET 10).

## 1. Quy ước chung

- **Same-Origin**: Frontend và Backend phục vụ cùng origin (`wwwroot` hoặc Vite proxy `/api` & `/hubs`). Mọi URL là đường dẫn tương đối.
- **Xác thực**: Cookie-based Authentication (`HttpOnly`, `SameSite=Lax` hoặc `Strict`, `credentials: 'same-origin'`). Frontend không lưu token trong `localStorage`.
- **Không trùng tờ Lô Tô trong cùng phòng**: Ngay khi người chơi (không phải Chủ phòng) tham gia phòng (`join`) hoặc khi bắt đầu ván mới, backend tự động cấp cho người chơi **1 tờ Lô Tô duy nhất** (`myTickets`, `candidateTickets = []`) đảm bảo khác biệt hoàn toàn với mọi người chơi khác trong cùng phòng.
- **Vai trò Chủ phòng (Host)**: Chủ phòng chỉ điều phối ván đấu (bắt đầu, chọn/hô số, mời ra, bắt đầu lại, kết thúc phòng), **không nhận tờ Lô Tô và không tham gia báo KINH** (`ticketCount = 0`, `myTickets = []`, `candidateTickets = []`).
- **Tự động sẵn sàng khi vào phòng**: Khi người chơi tham gia phòng (`join`), server mặc định đặt `isReady = true`. Chỉ chủ phòng (`isHost === true`) mới có quyền bấm bắt đầu ván đấu (`POST /api/rooms/{code}/start`).
- **Thứ tự danh sách người chơi**: `players` trong `RoomDetail` ưu tiên đưa Host (`isHost === true`) lên vị trí đầu tiên.
- **Định dạng lỗi chuẩn** (`application/json` cho các mã `4xx`/`5xx`):

```ts
export interface ApiErrorPayload {
  code: string;    // VD: "INVALID_CREDENTIALS", "ROOM_NOT_FOUND", "TICKET_DUPLICATE"
  message: string; // Thông báo tiếng Việt hiển thị trực tiếp cho người dùng
}
```

---

## 2. TypeScript DTOs (khớp với `src/types/index.ts`)

```ts
export type UserRole = 'Player' | 'Admin';
export type AccountStatus = 'Active' | 'Locked';
export type CallSpeed = 'slow' | 'medium' | 'fast';
export type CallMode = 'auto' | 'manual';
export type MarkMode = 'auto' | 'manual';
export type RoomStatus = 'waiting' | 'playing' | 'finished';
export type LeaderboardPeriod = 'day' | 'week' | 'month' | 'all';
export type ReportReason = 'spam' | 'offensive_chat' | 'harassment' | 'cheating' | 'other';
export type ReportStatus = 'Pending' | 'Resolved' | 'Dismissed';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarId: string;
  role: UserRole;
  status: AccountStatus;
  virtualCoins: number;
  joinedAt: string; // ISO 8601
  lastDailyClaimAt?: string | null;
  isGuest?: boolean;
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
  recentMatches: MatchHistoryItem[]; // Tối đa 20 ván gần nhất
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

export type TicketGrid = (number | null)[][]; // 9 hàng x 9 cột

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
  callSpeed: CallSpeed; // slow=6000ms, medium=4000ms, fast=2500ms
  callMode: CallMode;   // auto | manual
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
  markMode: MarkMode;  // auto | manual
  virtualCoins: number;
}

export interface RoundWinner {
  userId: string;
  displayName: string;
  avatarId: string;
  ticketId: string;
  winningRows: number[]; // Chỉ số hàng 0..8
  winningNumbers?: number[]; // 5 số của hàng đã Kinh để hiển thị thông báo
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
  candidateTickets: LotoTicket[]; // 4 lựa chọn riêng biệt cho người chơi hiện tại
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
  maxPlayers: number; // 2..200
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
  reason?: string;
  eliminated: boolean;
  winners?: RoundWinner[];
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
```

---

## 3. REST API Endpoints

### 3.1. Auth (`/api/auth`)

| Method | Đường dẫn | Body | Response (200/201) | Mã lỗi thường gặp |
|---|---|---|---|---|
| `GET` | `/api/auth/me` | — | `AuthResponse` | `401 UNAUTHORIZED` |
| `POST` | `/api/auth/login` | `LoginRequest` | `AuthResponse` + Set-Cookie | `401 INVALID_CREDENTIALS`, `403 ACCOUNT_LOCKED` |
| `POST` | `/api/auth/register` | `RegisterRequest` | `AuthResponse` + Set-Cookie | `400 VALIDATION_ERROR`, `409 EMAIL_EXISTS` |
| `POST` | `/api/auth/guest` | `GuestLoginRequest` | `AuthResponse` + Set-Cookie | `400 INVALID_NAME` |
| `POST` | `/api/auth/logout` | — | `204 No Content` | — |

### 3.2. Rooms & Chọn Tờ Lô Tô (`/api/rooms`)

| Method | Đường dẫn | Body | Response | Mã lỗi thường gặp |
|---|---|---|---|---|
| `GET` | `/api/rooms` | — | `RoomSummary[]` (chỉ phòng công khai) | — |
| `GET` | `/api/rooms/{code}` | — | `RoomDetail` | `404 ROOM_NOT_FOUND` |
| `POST` | `/api/rooms` | `CreateRoomRequest` | `RoomDetail` | `401 UNAUTHORIZED`, `400 VALIDATION_ERROR` |
| `POST` | `/api/rooms/{code}/join` | `JoinRoomRequest` | `RoomDetail` (khôi phục `myTickets`, `markMode`, `myMarkedNumbers` nếu người chơi đã chọn trước đó; hoặc kèm 4 `candidateTickets` không trùng ai trong phòng) | `401 UNAUTHORIZED`, `403 INVALID_ROOM_PASSWORD`, `404 ROOM_NOT_FOUND`, `409 ROOM_FULL` |
| `POST` | `/api/rooms/{code}/leave` | — | `204 No Content` (tạm rời phòng nhưng server giữ snapshot tờ Lô Tô & số đã đánh dấu của người chơi cho đến khi đóng phòng hoặc sang ván mới) | `401 UNAUTHORIZED` |
| `PUT` | `/api/rooms/{code}/setup` | `UpdatePlayerSetupRequest` | `RoomDetail` (cho phép đổi `markMode` `auto`/`manual` cả khi đang chờ và đang chơi) | `403 NOT_IN_ROOM` |
| `POST` | `/api/rooms/{code}/tickets/select` | `{ ticketId: string }` | `RoomDetail` (chỉ cho phép người chơi không phải Host khi `status === 'waiting'`) | `400 MATCH_IN_PROGRESS`, `403 HOST_CANNOT_PLAY`, `404 TICKET_NOT_FOUND`, `409 TICKET_DUPLICATE` |
| `POST` | `/api/rooms/{code}/tickets/candidates/refresh` | — | `LotoTicket[]` (4 lựa chọn mới không trùng ai trong phòng, chỉ cho người chơi thường khi `waiting`) | `400 MATCH_IN_PROGRESS`, `403 HOST_CANNOT_PLAY` |
| `POST` | `/api/rooms/{code}/kick` | `{ targetUserId: string }` | `204 No Content` | `403 FORBIDDEN` (chỉ chủ phòng) |
| `POST` | `/api/rooms/{code}/close` | — | `204 No Content` (chủ phòng kết thúc & đóng phòng) | `403 FORBIDDEN` (chỉ chủ phòng) |
| `POST` | `/api/rooms/{code}/start` | — | `204 No Content` | `403 FORBIDDEN` (chỉ chủ phòng), `400 NOT_ENOUGH_PLAYERS` |

### 3.3. Gameplay (`/api/rooms/{code}/game`)

> Lưu ý: Ở chế độ thật, **server** hoàn toàn giữ dãy 1..90 đã xáo trộn, phát từng số, và chấm thắng/thua khi người chơi gửi yêu cầu KINH.

| Method | Đường dẫn | Body | Response | Mã lỗi thường gặp |
|---|---|---|---|---|
| `GET` | `/api/rooms/{code}/game` | — | `GameStateSnapshot` | `404 ROOM_NOT_FOUND`, `403 NOT_IN_ROOM` |
| `POST` | `/api/rooms/{code}/game/kinh` | `ClaimKinhRequest` | `ClaimKinhResult` (chỉ người chơi thường; khi hợp lệ lập tức dừng ván và broadcast `RoundEnded` kèm `winningNumbers`) | `400 INVALID_STATE`, `403 HOST_CANNOT_CLAIM_KINH`, `403 PLAYER_ELIMINATED`, `404 TICKET_NOT_FOUND` |
| `PUT` | `/api/rooms/{code}/game/marks` | `{ markedNumbers: number[] }` | `204 No Content` (lưu tạm các số đã đánh dấu vào trạng thái phòng để khôi phục khi quay lại) | `403 NOT_IN_ROOM` |
| `POST` | `/api/rooms/{code}/game/call-number` | `{ number: number }` | `number` (1..90, chủ phòng chọn số trực tiếp trên bảng 1–90, broadcast `NumberCalled`) | `403 FORBIDDEN`, `409 NUMBER_ALREADY_CALLED`, `400 INVALID_STATE` |
| `POST` | `/api/rooms/{code}/game/call-next` | — | `number` (1..90, chủ phòng gọi ngẫu nhiên 1 số còn lại) | `403 FORBIDDEN`, `400 POOL_EXHAUSTED` |
| `POST` | `/api/rooms/{code}/game/new-round` | — | `204 No Content` (chủ phòng reset sang trạng thái chờ ván mới, cấp lại 4 `candidateTickets` cho mỗi người chơi thường) | `403 FORBIDDEN` |

### 3.4. Profile, Report & Leaderboard

| Method | Đường dẫn | Body | Response | Mã lỗi thường gặp |
|---|---|---|---|---|
| `GET` | `/api/profile` | — | `UserProfileResponse` | `401 UNAUTHORIZED` |
| `PUT` | `/api/profile` | `UpdateProfileRequest` | `User` | `401 UNAUTHORIZED`, `403 FORBIDDEN` (khách) |
| `POST` | `/api/profile/daily-reward` | — | `DailyRewardResponse` | `403 FORBIDDEN`, `409 ALREADY_CLAIMED` |
| `POST` | `/api/reports` | `CreateReportRequest` | `204 No Content` | `401 UNAUTHORIZED`, `400 VALIDATION_ERROR` |
| `GET` | `/api/leaderboard?period={day\|week\|month\|all}` | — | `LeaderboardEntry[]` | — |

### 3.5. Admin (`/api/admin`) — Yêu cầu role `Admin`

| Method | Đường dẫn | Body / Query | Response | Mã lỗi thường gặp |
|---|---|---|---|---|
| `GET` | `/api/admin/stats` | — | `AdminDashboardStats` | `403 FORBIDDEN` |
| `GET` | `/api/admin/users` | `?search=&status=&page=1&pageSize=10` | `PagedResult<User>` | `403 FORBIDDEN` |
| `POST` | `/api/admin/users/{id}/lock` | `{ lock: boolean }` | `User` | `403 FORBIDDEN`, `404 NOT_FOUND` |
| `GET` | `/api/admin/matches` | — | `AdminMatchRecord[]` | `403 FORBIDDEN` |
| `GET` | `/api/admin/matches/{id}` | — | `AdminMatchRecord` | `403 FORBIDDEN`, `404 NOT_FOUND` |
| `GET` | `/api/admin/reports` | — | `PlayerReport[]` | `403 FORBIDDEN` |
| `POST` | `/api/admin/reports/{id}/resolve` | `{ status: 'Resolved' \| 'Dismissed', lockTargetUser?: boolean }` | `PlayerReport` | `403 FORBIDDEN`, `404 NOT_FOUND` |
| `GET` | `/api/admin/rooms` | — | `RoomSummary[]` | `403 FORBIDDEN` |
| `POST` | `/api/admin/rooms/{code}/close` | — | `204 No Content` | `403 FORBIDDEN`, `404 ROOM_NOT_FOUND` |

---

## 4. SignalR Hub (`/hubs/game`)

Kết nối sử dụng cookie xác thực cùng origin (`withCredentials: true`), tự động reconnect ở client.

### 4.1. Phương thức Client gọi lên Server (`connection.invoke`)

| Tên phương thức | Tham số | Mô tả |
|---|---|---|
| `JoinRoomGroup` | `(roomCode: string)` | Tham gia SignalR group của phòng (cũng được gọi lại tự động sau khi reconnect). |
| `LeaveRoomGroup` | `(roomCode: string)` | Rời khỏi SignalR group của phòng. |

### 4.2. Sự kiện Server đẩy xuống Client (`connection.on`)

| Tên sự kiện | Payload TypeScript | Mô tả |
|---|---|---|
| `RoomUpdated` | `RoomDetail` | Đẩy khi có người vào/ra, chọn/đổi tờ, bắt đầu ván mới hoặc reset phòng. |
| `NumberCalled` | `{ roomCode: string; number: number; calledNumbers: number[] }` | Đẩy mỗi khi hệ thống (hoặc chủ phòng) hô một số mới từ 1..90. |
| `PlayerKinhFailed` | `{ roomCode: string; userId: string; displayName: string; eliminated: boolean }` | Thông báo có người báo KINH sai và trạng thái có bị loại khỏi ván hay không. |
| `RoundEnded` | `RoundSummary` | Kết thúc ván, kèm danh sách tất cả người thắng (hỗ trợ nhiều người thắng cùng lúc) và tờ thắng để highlight hàng. |
| `PlayerKicked` | `reason: string` | Đẩy riêng tới người chơi bị chủ phòng mời ra hoặc khi phòng bị Admin đóng. |
| `RoomClosed` | `reason: string` | Đẩy tới tất cả người chơi khi chủ phòng kết thúc/đóng phòng chơi. |
