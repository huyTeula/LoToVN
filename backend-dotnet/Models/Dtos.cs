namespace LoToPhoHoi.Api.Models;

public sealed record ApiErrorPayload(string Code, string Message);

public sealed record UserDto(
    string Id,
    string Email,
    string DisplayName,
    string AvatarId,
    string Role,
    string Status,
    int VirtualCoins,
    string JoinedAt,
    string? LastDailyClaimAt,
    bool IsGuest
);

public sealed record AuthResponse(UserDto User);
public sealed record LoginRequest(string Email, string Password);
public sealed record RegisterRequest(string Email, string Password, string DisplayName);
public sealed record GuestLoginRequest(string DisplayName);
public sealed record UpdateProfileRequest(string DisplayName, string? AvatarId, string? CurrentRoomCode);

public sealed record UserStatsDto(int GamesPlayed, int GamesWon, double WinRate);

public sealed record MatchHistoryItemDto(
    string MatchId,
    string RoomCode,
    string RoomName,
    string PlayedAt,
    int PlayerCount,
    int TicketsUsed,
    int CalledCount,
    bool IsWinner,
    int CoinsEarned
);

public sealed record UserProfileResponse(
    UserDto User,
    UserStatsDto Stats,
    List<MatchHistoryItemDto> RecentMatches
);

public sealed record DailyRewardResponse(
    int VirtualCoins,
    int RewardAmount,
    string ClaimedAt
);

public sealed record LotoTicketDto(
    string Id,
    int Seed,
    List<List<int?>> Grid
);

public sealed record RoomSummaryDto(
    string Code,
    string Name,
    string HostId,
    string HostName,
    bool IsPublic,
    bool HasPassword,
    int MaxPlayers,
    int MaxWinners,
    int PlayerCount,
    string Status,
    string CallSpeed,
    string CallMode,
    string CreatedAt
);

public sealed record RoomPlayerDto(
    string UserId,
    string DisplayName,
    string AvatarId,
    bool IsHost,
    bool IsReady,
    bool IsBot,
    bool IsEliminated,
    int TicketCount,
    string MarkMode,
    int VirtualCoins
);

public sealed record RoundWinnerDto(
    string UserId,
    string DisplayName,
    string AvatarId,
    string TicketId,
    List<int> WinningRows,
    List<int> WinningNumbers,
    int CoinsRewarded
);

public sealed record RoundSummaryDto(
    string MatchId,
    string RoomCode,
    string EndedAt,
    int TotalCalled,
    List<int> CalledNumbers,
    List<RoundWinnerDto> Winners,
    Dictionary<string, List<LotoTicketDto>> WinningTicketsByUser
);

public sealed record GameStateSnapshotDto(
    string RoomCode,
    string Status,
    string? MatchId,
    List<int> CalledNumbers,
    int? LastCalledNumber,
    string? StartedAt,
    List<LotoTicketDto> MyTickets,
    List<LotoTicketDto> CandidateTickets,
    List<int> MyMarkedNumbers,
    List<string> EliminatedUserIds,
    RoundSummaryDto? RoundSummary
);

public sealed record RoomDetailDto(
    RoomSummaryDto Room,
    bool KickOnFalseKinh,
    List<RoomPlayerDto> Players,
    GameStateSnapshotDto GameState
);

public sealed record CreateRoomRequest(
    string Name,
    bool IsPublic,
    string? Password,
    int MaxPlayers,
    int? MaxWinners,
    string CallSpeed,
    string CallMode,
    bool KickOnFalseKinh
);

public sealed record JoinRoomRequest(string? Password);
public sealed record UpdatePlayerSetupRequest(int TicketCount, string MarkMode);
public sealed record SelectTicketRequest(string TicketId);
public sealed record KickPlayerRequest(string TargetUserId);
public sealed record CallNumberRequest(int Number);
public sealed record UpdateMarksRequest(List<int> MarkedNumbers);
public sealed record ClaimKinhRequest(string TicketId);

public sealed record ClaimKinhResultDto(
    bool Valid,
    string? Reason,
    bool Eliminated,
    List<RoundWinnerDto>? Winners,
    RoundSummaryDto? Summary
);

public sealed record NumberCalledEvent(
    string RoomCode,
    int Number,
    List<int> CalledNumbers
);

public sealed record PlayerKinhFailedEvent(
    string RoomCode,
    string UserId,
    string DisplayName,
    bool Eliminated
);

public sealed record LeaderboardEntryDto(
    int Rank,
    string UserId,
    string DisplayName,
    string AvatarId,
    int GamesPlayed,
    int GamesWon,
    double WinRate,
    int VirtualCoins
);

public sealed record CreateReportRequest(
    string TargetUserId,
    string? RoomCode,
    string Reason,
    string Note
);

public sealed record PlayerReportDto(
    string Id,
    string ReporterId,
    string ReporterName,
    string TargetUserId,
    string TargetUserName,
    string TargetUserStatus,
    string? RoomCode,
    string Reason,
    string Note,
    string Status,
    string CreatedAt,
    string? ResolvedAt
);

public sealed record PagedResultDto<T>(
    List<T> Items,
    int TotalCount,
    int Page,
    int PageSize
);

public sealed record LockUserRequest(bool Lock);
public sealed record ResolveReportRequest(string Status, bool? LockTargetUser);

public sealed record AdminMatchRecordDto(
    string MatchId,
    string RoomCode,
    string RoomName,
    string StartedAt,
    string EndedAt,
    List<string> PlayerNames,
    List<string> WinnerNames,
    List<int> CalledNumbers
);

public sealed record AdminDailyStatDto(string Date, string Label, int Matches);

public sealed record AdminDashboardStatsDto(
    int OnlineUsers,
    int ActiveRooms,
    int MatchesToday,
    int PendingReports,
    int TotalUsers,
    List<AdminDailyStatDto> DailyMatches
);
