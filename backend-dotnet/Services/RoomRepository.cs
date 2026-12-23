using System.Data;
using LoToPhoHoi.Api.Models;
using Microsoft.Data.SqlClient;

namespace LoToPhoHoi.Api.Services;

public sealed class RoomRepository(SqlDb db)
{
    private const string RoomCodeChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private sealed record RoomRow(
        string Code,
        string Name,
        string HostId,
        string HostName,
        bool IsPublic,
        string? PasswordHash,
        int MaxPlayers,
        int MaxWinners,
        string Status,
        string CallSpeed,
        string CallMode,
        bool KickOnFalseKinh,
        string? MatchId,
        string CalledNumbersJson,
        string RemainingNumbersJson,
        string EliminatedUserIdsJson,
        string? RoundSummaryJson,
        DateTimeOffset? StartedAt,
        DateTimeOffset CreatedAt
    );

    private sealed record PlayerRow(
        string RoomCode,
        string UserId,
        string DisplayName,
        string AvatarId,
        bool IsHost,
        bool IsReady,
        bool IsEliminated,
        string MarkMode,
        string? TicketId,
        int? TicketSeed,
        string? TicketGridJson,
        string? TicketSignature,
        string MarkedNumbersJson,
        int VirtualCoins
    );

    public async Task<List<RoomSummaryDto>> ListPublicRoomsAsync(CancellationToken ct = default)
    {
        await using var conn = await db.OpenAsync(ct);
        const string sql = """
            SELECT TOP (50)
                r.Code, r.Name, r.HostId, r.HostName, r.IsPublic, r.PasswordHash,
                r.MaxPlayers, r.MaxWinners, r.[Status], r.CallSpeed, r.CallMode, r.CreatedAt,
                (SELECT COUNT(*) FROM dbo.RoomPlayers p WHERE p.RoomCode = r.Code) AS PlayerCount
            FROM dbo.Rooms r
            WHERE r.IsPublic = 1
            ORDER BY r.CreatedAt DESC;
            """;

        await using var cmd = new SqlCommand(sql, conn);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var list = new List<RoomSummaryDto>();
        while (await reader.ReadAsync(ct))
        {
            list.Add(new RoomSummaryDto(
                Code: reader.GetString(0),
                Name: reader.GetString(1),
                HostId: reader.GetString(2),
                HostName: reader.GetString(3),
                IsPublic: reader.GetBoolean(4),
                HasPassword: !reader.IsDBNull(5) && !string.IsNullOrEmpty(reader.GetString(5)),
                MaxPlayers: reader.GetInt32(6),
                MaxWinners: reader.GetInt32(7),
                PlayerCount: reader.GetInt32(12),
                Status: reader.GetString(8),
                CallSpeed: reader.GetString(9),
                CallMode: reader.GetString(10),
                CreatedAt: reader.GetDateTimeOffset(11).ToString("O")
            ));
        }
        return list;
    }

    public async Task<RoomDetailDto> GetRoomAsync(string rawCode, string? viewerId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        var room = await GetRoomRowAsync(conn, null, code, false, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này.");
        var players = await GetPlayerRowsAsync(conn, null, code, ct);
        return BuildRoomDetail(room, players, viewerId);
    }

    public async Task<RoomDetailDto> CreateRoomAsync(CreateRoomRequest req, UserDto user, CancellationToken ct = default)
    {
        var name = (req.Name ?? string.Empty).Trim();
        if (name.Length < 2 || name.Length > 80)
            throw new ApiException(400, "VALIDATION_ERROR", "Tên phòng cần từ 2 đến 80 ký tự.");

        var maxPlayers = Math.Clamp(req.MaxPlayers, 2, 200);
        var maxWinners = Math.Clamp(req.MaxWinners ?? 1, 1, Math.Max(1, maxPlayers - 1));
        var callSpeed = req.CallSpeed is "slow" or "medium" or "fast" ? req.CallSpeed : "medium";
        var callMode = req.CallMode is "auto" or "manual" ? req.CallMode : "manual";
        var passwordHash = string.IsNullOrWhiteSpace(req.Password)
            ? null
            : PasswordHasher.Hash(req.Password.Trim());

        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        string code = await GenerateUniqueRoomCodeAsync(conn, tx, ct);

        const string insertRoomSql = """
            INSERT INTO dbo.Rooms
                (Code, Name, HostId, HostName, IsPublic, PasswordHash, MaxPlayers, MaxWinners,
                 [Status], CallSpeed, CallMode, KickOnFalseKinh)
            VALUES
                (@Code, @Name, @HostId, @HostName, @IsPublic, @PasswordHash, @MaxPlayers, @MaxWinners,
                 N'waiting', @CallSpeed, @CallMode, @KickOnFalseKinh);
            """;

        await using (var cmd = new SqlCommand(insertRoomSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@Code", code);
            cmd.Parameters.AddWithValue("@Name", name);
            cmd.Parameters.AddWithValue("@HostId", user.Id);
            cmd.Parameters.AddWithValue("@HostName", user.DisplayName);
            cmd.Parameters.AddWithValue("@IsPublic", req.IsPublic);
            cmd.Parameters.AddWithValue("@PasswordHash", (object?)passwordHash ?? DBNull.Value);
            cmd.Parameters.AddWithValue("@MaxPlayers", maxPlayers);
            cmd.Parameters.AddWithValue("@MaxWinners", maxWinners);
            cmd.Parameters.AddWithValue("@CallSpeed", callSpeed);
            cmd.Parameters.AddWithValue("@CallMode", callMode);
            cmd.Parameters.AddWithValue("@KickOnFalseKinh", req.KickOnFalseKinh);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        const string insertHostSql = """
            INSERT INTO dbo.RoomPlayers
                (RoomCode, UserId, DisplayName, AvatarId, IsHost, IsReady, IsEliminated, MarkMode, VirtualCoins)
            VALUES
                (@RoomCode, @UserId, @DisplayName, @AvatarId, 1, 1, 0, N'auto', @VirtualCoins);
            """;

        await using (var cmd = new SqlCommand(insertHostSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@RoomCode", code);
            cmd.Parameters.AddWithValue("@UserId", user.Id);
            cmd.Parameters.AddWithValue("@DisplayName", user.DisplayName);
            cmd.Parameters.AddWithValue("@AvatarId", user.AvatarId);
            cmd.Parameters.AddWithValue("@VirtualCoins", user.VirtualCoins);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        var room = await GetRoomRowAsync(conn, tx, code, false, ct);
        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        await tx.CommitAsync(ct);

        return BuildRoomDetail(room!, players, user.Id);
    }

    public async Task<RoomDetailDto> JoinRoomAsync(
        string rawCode,
        UserDto user,
        string? password,
        CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(IsolationLevel.Serializable, ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này.");

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        var existing = players.FirstOrDefault(p => p.UserId == user.Id);

        if (existing is null)
        {
            // Khóa phòng khi ván đã bắt đầu hoặc kết thúc — chỉ người chơi cũ mới được vào lại
            if (room.Status != "waiting")
            {
                throw new ApiException(
                    403,
                    "ROOM_LOCKED",
                    room.Status == "finished"
                        ? "Ván đấu đã kết thúc, không thể tham gia mới."
                        : "Phòng đã bắt đầu ván đấu, không thể tham gia mới."
                );
            }

            if (!string.IsNullOrEmpty(room.PasswordHash) && !PasswordHasher.Verify(password ?? "", room.PasswordHash))
            {
                throw new ApiException(403, "INVALID_ROOM_PASSWORD", "Mật khẩu phòng không đúng.");
            }

            if (players.Count >= room.MaxPlayers)
            {
                throw new ApiException(409, "ROOM_FULL", "Phòng đã đầy người chơi.");
            }

            var isHost = room.HostId == user.Id;
            LotoTicketDto? ticket = null;
            string? signature = null;

            if (!isHost)
            {
                var used = players
                    .Where(p => !string.IsNullOrEmpty(p.TicketSignature))
                    .Select(p => p.TicketSignature!)
                    .ToHashSet();
                ticket = LotoRules.GenerateUniqueTicket(used);
                signature = LotoRules.GetTicketSignature(ticket.Grid);
            }

            const string insertPlayerSql = """
                INSERT INTO dbo.RoomPlayers
                    (RoomCode, UserId, DisplayName, AvatarId, IsHost, IsReady, IsEliminated, MarkMode,
                     TicketId, TicketSeed, TicketGridJson, TicketSignature, MarkedNumbersJson, VirtualCoins)
                VALUES
                    (@RoomCode, @UserId, @DisplayName, @AvatarId, @IsHost, 1, 0, N'auto',
                     @TicketId, @TicketSeed, @TicketGridJson, @TicketSignature, N'[]', @VirtualCoins);
                """;

            await using var cmd = new SqlCommand(insertPlayerSql, conn, tx);
            cmd.Parameters.AddWithValue("@RoomCode", code);
            cmd.Parameters.AddWithValue("@UserId", user.Id);
            cmd.Parameters.AddWithValue("@DisplayName", user.DisplayName);
            cmd.Parameters.AddWithValue("@AvatarId", user.AvatarId);
            cmd.Parameters.AddWithValue("@IsHost", isHost);
            cmd.Parameters.AddWithValue("@TicketId", (object?)ticket?.Id ?? DBNull.Value);
            cmd.Parameters.AddWithValue("@TicketSeed", (object?)ticket?.Seed ?? DBNull.Value);
            cmd.Parameters.AddWithValue("@TicketGridJson", ticket is null ? DBNull.Value : SqlDb.ToJson(ticket.Grid));
            cmd.Parameters.AddWithValue("@TicketSignature", (object?)signature ?? DBNull.Value);
            cmd.Parameters.AddWithValue("@VirtualCoins", user.VirtualCoins);
            await cmd.ExecuteNonQueryAsync(ct);

            players = await GetPlayerRowsAsync(conn, tx, code, ct);
        }

        await tx.CommitAsync(ct);
        return BuildRoomDetail(room, players, user.Id);
    }

    public async Task<RoomDetailDto?> LeaveRoomAsync(string rawCode, string userId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct);
        if (room is null) return null;

        // Khi ván đang diễn ra hoặc đã kết thúc, giữ nguyên bản ghi để người chơi quay lại được
        if (room.Status != "waiting")
        {
            var currentPlayers = await GetPlayerRowsAsync(conn, tx, code, ct);
            await tx.CommitAsync(ct);
            return BuildRoomDetail(room, currentPlayers, null);
        }

        const string deleteSql = "DELETE FROM dbo.RoomPlayers WHERE RoomCode = @RoomCode AND UserId = @UserId;";
        await using (var cmd = new SqlCommand(deleteSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@RoomCode", code);
            cmd.Parameters.AddWithValue("@UserId", userId);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        if (players.Count == 0)
        {
            const string deleteRoomSql = "DELETE FROM dbo.Rooms WHERE Code = @Code;";
            await using var cmd = new SqlCommand(deleteRoomSql, conn, tx);
            cmd.Parameters.AddWithValue("@Code", code);
            await cmd.ExecuteNonQueryAsync(ct);
            await tx.CommitAsync(ct);
            return null;
        }

        // Chuyển quyền chủ phòng nếu chủ phòng rời phòng chờ khi còn người khác
        if (room.HostId == userId)
        {
            var nextHost = players[0];
            const string promoteSql = """
                UPDATE dbo.Rooms SET HostId = @HostId, HostName = @HostName, UpdatedAt = SYSDATETIMEOFFSET() WHERE Code = @Code;
                UPDATE dbo.RoomPlayers
                SET IsHost = CASE WHEN UserId = @HostId THEN 1 ELSE 0 END,
                    TicketId = CASE WHEN UserId = @HostId THEN NULL ELSE TicketId END,
                    TicketSeed = CASE WHEN UserId = @HostId THEN NULL ELSE TicketSeed END,
                    TicketGridJson = CASE WHEN UserId = @HostId THEN NULL ELSE TicketGridJson END,
                    TicketSignature = CASE WHEN UserId = @HostId THEN NULL ELSE TicketSignature END,
                    UpdatedAt = SYSDATETIMEOFFSET()
                WHERE RoomCode = @Code;
                """;
            await using var cmd = new SqlCommand(promoteSql, conn, tx);
            cmd.Parameters.AddWithValue("@Code", code);
            cmd.Parameters.AddWithValue("@HostId", nextHost.UserId);
            cmd.Parameters.AddWithValue("@HostName", nextHost.DisplayName);
            await cmd.ExecuteNonQueryAsync(ct);

            room = await GetRoomRowAsync(conn, tx, code, false, ct);
            players = await GetPlayerRowsAsync(conn, tx, code, ct);
        }

        await tx.CommitAsync(ct);
        return BuildRoomDetail(room!, players, null);
    }

    public async Task<RoomDetailDto> UpdateSetupAsync(string rawCode, string userId, string markMode, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        var mode = markMode == "manual" ? "manual" : "auto";
        await using var conn = await db.OpenAsync(ct);

        const string sql = """
            UPDATE dbo.RoomPlayers SET MarkMode = @MarkMode, UpdatedAt = SYSDATETIMEOFFSET()
            WHERE RoomCode = @RoomCode AND UserId = @UserId;
            """;
        await using var cmd = new SqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@RoomCode", code);
        cmd.Parameters.AddWithValue("@UserId", userId);
        cmd.Parameters.AddWithValue("@MarkMode", mode);
        var rows = await cmd.ExecuteNonQueryAsync(ct);
        if (rows == 0)
            throw new ApiException(403, "NOT_IN_ROOM", "Bạn chưa ở trong phòng này.");

        return await GetRoomAsync(code, userId, ct);
    }

    public async Task UpdateMarksAsync(string rawCode, string userId, List<int> markedNumbers, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        var clean = markedNumbers.Where(n => n is >= 1 and <= 90).Distinct().OrderBy(n => n).ToList();
        await using var conn = await db.OpenAsync(ct);

        const string sql = """
            UPDATE dbo.RoomPlayers SET MarkedNumbersJson = @MarksJson, UpdatedAt = SYSDATETIMEOFFSET()
            WHERE RoomCode = @RoomCode AND UserId = @UserId;
            """;
        await using var cmd = new SqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@RoomCode", code);
        cmd.Parameters.AddWithValue("@UserId", userId);
        cmd.Parameters.AddWithValue("@MarksJson", SqlDb.ToJson(clean));
        var rows = await cmd.ExecuteNonQueryAsync(ct);
        if (rows == 0)
            throw new ApiException(403, "NOT_IN_ROOM", "Bạn chưa ở trong phòng này.");
    }

    public async Task<RoomDetailDto> KickPlayerAsync(string rawCode, string hostId, string targetUserId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (room.HostId != hostId)
            throw new ApiException(403, "FORBIDDEN", "Chỉ chủ phòng mới có quyền mời người chơi ra.");
        if (targetUserId == hostId)
            throw new ApiException(400, "INVALID_ACTION", "Không thể tự mời chính mình.");

        const string deleteSql = "DELETE FROM dbo.RoomPlayers WHERE RoomCode = @RoomCode AND UserId = @UserId;";
        await using var cmd = new SqlCommand(deleteSql, conn, tx);
        cmd.Parameters.AddWithValue("@RoomCode", code);
        cmd.Parameters.AddWithValue("@UserId", targetUserId);
        await cmd.ExecuteNonQueryAsync(ct);

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        await tx.CommitAsync(ct);
        return BuildRoomDetail(room, players, hostId);
    }

    public async Task CloseRoomAsync(string rawCode, string requesterId, bool isAdmin = false, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);

        var room = await GetRoomRowAsync(conn, null, code, false, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (!isAdmin && room.HostId != requesterId)
            throw new ApiException(403, "FORBIDDEN", "Chỉ chủ phòng mới có quyền kết thúc phòng chơi.");

        const string deleteSql = "DELETE FROM dbo.Rooms WHERE Code = @Code;";
        await using var cmd = new SqlCommand(deleteSql, conn);
        cmd.Parameters.AddWithValue("@Code", code);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<RoomDetailDto> StartMatchAsync(string rawCode, string hostId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(IsolationLevel.Serializable, ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (room.HostId != hostId)
            throw new ApiException(403, "FORBIDDEN", "Chỉ chủ phòng mới có thể bắt đầu ván.");
        if (room.Status == "playing")
            throw new ApiException(400, "MATCH_IN_PROGRESS", "Ván đấu đang diễn ra.");

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        var matchId = $"match_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{Guid.NewGuid():N}"[..32];
        var pool = LotoRules.CreateShuffledPool1To90();

        const string updateRoomSql = """
            UPDATE dbo.Rooms
            SET [Status] = N'playing',
                MatchId = @MatchId,
                CalledNumbersJson = N'[]',
                RemainingNumbersJson = @RemainingJson,
                EliminatedUserIdsJson = N'[]',
                RoundSummaryJson = NULL,
                StartedAt = SYSDATETIMEOFFSET(),
                UpdatedAt = SYSDATETIMEOFFSET()
            WHERE Code = @Code;
            """;
        await using (var cmd = new SqlCommand(updateRoomSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@Code", code);
            cmd.Parameters.AddWithValue("@MatchId", matchId);
            cmd.Parameters.AddWithValue("@RemainingJson", SqlDb.ToJson(pool));
            await cmd.ExecuteNonQueryAsync(ct);
        }

        // Lọc trùng chữ ký vé và cấp vé mới nếu thiếu
        var usedSignatures = new HashSet<string>();
        foreach (var p in players)
        {
            if (p.IsHost)
            {
                const string resetHostSql = """
                    UPDATE dbo.RoomPlayers
                    SET IsEliminated = 0, MarkedNumbersJson = N'[]',
                        TicketId = NULL, TicketSeed = NULL, TicketGridJson = NULL, TicketSignature = NULL,
                        UpdatedAt = SYSDATETIMEOFFSET()
                    WHERE RoomCode = @RoomCode AND UserId = @UserId;
                    """;
                await using var cmd = new SqlCommand(resetHostSql, conn, tx);
                cmd.Parameters.AddWithValue("@RoomCode", code);
                cmd.Parameters.AddWithValue("@UserId", p.UserId);
                await cmd.ExecuteNonQueryAsync(ct);
                continue;
            }

            var needNewTicket = string.IsNullOrEmpty(p.TicketGridJson) ||
                                string.IsNullOrEmpty(p.TicketSignature) ||
                                !usedSignatures.Add(p.TicketSignature);

            if (needNewTicket)
            {
                var ticket = LotoRules.GenerateUniqueTicket(usedSignatures);
                var sig = LotoRules.GetTicketSignature(ticket.Grid);
                const string assignSql = """
                    UPDATE dbo.RoomPlayers
                    SET IsEliminated = 0, MarkedNumbersJson = N'[]',
                        TicketId = @TicketId, TicketSeed = @TicketSeed,
                        TicketGridJson = @GridJson, TicketSignature = @Sig,
                        UpdatedAt = SYSDATETIMEOFFSET()
                    WHERE RoomCode = @RoomCode AND UserId = @UserId;
                    """;
                await using var cmd = new SqlCommand(assignSql, conn, tx);
                cmd.Parameters.AddWithValue("@RoomCode", code);
                cmd.Parameters.AddWithValue("@UserId", p.UserId);
                cmd.Parameters.AddWithValue("@TicketId", ticket.Id);
                cmd.Parameters.AddWithValue("@TicketSeed", ticket.Seed);
                cmd.Parameters.AddWithValue("@GridJson", SqlDb.ToJson(ticket.Grid));
                cmd.Parameters.AddWithValue("@Sig", sig);
                await cmd.ExecuteNonQueryAsync(ct);
            }
            else
            {
                const string resetMarksSql = """
                    UPDATE dbo.RoomPlayers
                    SET IsEliminated = 0, MarkedNumbersJson = N'[]', UpdatedAt = SYSDATETIMEOFFSET()
                    WHERE RoomCode = @RoomCode AND UserId = @UserId;
                    """;
                await using var cmd = new SqlCommand(resetMarksSql, conn, tx);
                cmd.Parameters.AddWithValue("@RoomCode", code);
                cmd.Parameters.AddWithValue("@UserId", p.UserId);
                await cmd.ExecuteNonQueryAsync(ct);
            }
        }

        room = await GetRoomRowAsync(conn, tx, code, false, ct);
        players = await GetPlayerRowsAsync(conn, tx, code, ct);
        await tx.CommitAsync(ct);
        return BuildRoomDetail(room!, players, hostId);
    }

    public async Task<NumberCalledEvent> CallNumberAsync(string rawCode, string hostId, int? specificNumber, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(IsolationLevel.Serializable, ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (room.HostId != hostId)
            throw new ApiException(403, "FORBIDDEN", "Chỉ chủ phòng mới có quyền chọn số.");
        if (room.Status != "playing")
            throw new ApiException(400, "INVALID_STATE", "Ván đấu chưa diễn ra hoặc đã dừng.");

        var called = SqlDb.FromJson(room.CalledNumbersJson, new List<int>());
        var remaining = SqlDb.FromJson(room.RemainingNumbersJson, new List<int>());

        int picked;
        if (specificNumber.HasValue)
        {
            picked = specificNumber.Value;
            if (picked is < 1 or > 90)
                throw new ApiException(400, "INVALID_NUMBER", "Số được chọn phải từ 1 đến 90.");
            if (called.Contains(picked))
                throw new ApiException(409, "NUMBER_ALREADY_CALLED", $"Số {picked} đã được chọn trước đó.");
            remaining.Remove(picked);
        }
        else
        {
            if (remaining.Count == 0)
                throw new ApiException(400, "POOL_EXHAUSTED", "Đã hô hết toàn bộ 90 số.");
            picked = remaining[0];
            remaining.RemoveAt(0);
        }

        called.Add(picked);

        const string updateSql = """
            UPDATE dbo.Rooms
            SET CalledNumbersJson = @CalledJson,
                RemainingNumbersJson = @RemainingJson,
                UpdatedAt = SYSDATETIMEOFFSET()
            WHERE Code = @Code;
            """;
        await using var cmd = new SqlCommand(updateSql, conn, tx);
        cmd.Parameters.AddWithValue("@Code", code);
        cmd.Parameters.AddWithValue("@CalledJson", SqlDb.ToJson(called));
        cmd.Parameters.AddWithValue("@RemainingJson", SqlDb.ToJson(remaining));
        await cmd.ExecuteNonQueryAsync(ct);

        await tx.CommitAsync(ct);
        return new NumberCalledEvent(code, picked, called);
    }

    public async Task<(ClaimKinhResultDto Result, RoomDetailDto RoomDetail, bool JustFinished, string DisplayName)>
        ClaimKinhAsync(string rawCode, string userId, string ticketId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(IsolationLevel.Serializable, ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (room.HostId == userId)
            throw new ApiException(403, "HOST_CANNOT_CLAIM_KINH", "Chủ phòng chỉ điều phối và chọn số, không tham gia báo KINH.");

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        var player = players.FirstOrDefault(p => p.UserId == userId)
            ?? throw new ApiException(403, "NOT_IN_ROOM", "Bạn chưa ở trong phòng này.");

        var existingSummary = SqlDb.FromJson<RoundSummaryDto?>(room.RoundSummaryJson, null);
        if (room.Status == "finished")
        {
            await tx.CommitAsync(ct);
            return (
                new ClaimKinhResultDto(false, "Ván đấu đã kết thúc.", false, null, existingSummary),
                BuildRoomDetail(room, players, userId),
                false,
                player.DisplayName
            );
        }

        if (room.Status != "playing")
            throw new ApiException(400, "INVALID_STATE", "Ván đấu chưa bắt đầu hoặc đã kết thúc.");

        var eliminated = SqlDb.FromJson(room.EliminatedUserIdsJson, new List<string>());
        if (eliminated.Contains(userId) || player.IsEliminated)
            throw new ApiException(403, "PLAYER_ELIMINATED", "Bạn đã bị loại khỏi ván đấu này.");

        var ticket = TicketFromPlayer(player);
        if (ticket is null)
            throw new ApiException(404, "TICKET_NOT_FOUND", "Không tìm thấy tờ Lô Tô hợp lệ.");

        var called = SqlDb.FromJson(room.CalledNumbersJson, new List<int>());
        var check = LotoRules.CheckRowWin(ticket.Grid, called);

        if (!check.HasWin)
        {
            var isEliminatedNow = false;
            if (room.KickOnFalseKinh)
            {
                isEliminatedNow = true;
                if (!eliminated.Contains(userId)) eliminated.Add(userId);
                const string elimSql = """
                    UPDATE dbo.Rooms SET EliminatedUserIdsJson = @ElimJson, UpdatedAt = SYSDATETIMEOFFSET() WHERE Code = @Code;
                    UPDATE dbo.RoomPlayers SET IsEliminated = 1, UpdatedAt = SYSDATETIMEOFFSET() WHERE RoomCode = @Code AND UserId = @UserId;
                    """;
                await using var cmd = new SqlCommand(elimSql, conn, tx);
                cmd.Parameters.AddWithValue("@Code", code);
                cmd.Parameters.AddWithValue("@UserId", userId);
                cmd.Parameters.AddWithValue("@ElimJson", SqlDb.ToJson(eliminated));
                await cmd.ExecuteNonQueryAsync(ct);
            }

            room = await GetRoomRowAsync(conn, tx, code, false, ct);
            players = await GetPlayerRowsAsync(conn, tx, code, ct);
            await tx.CommitAsync(ct);
            return (
                new ClaimKinhResultDto(false, "Chưa có hàng nào đủ 5 số đã được hô.", isEliminatedNow, null, null),
                BuildRoomDetail(room!, players, userId),
                false,
                player.DisplayName
            );
        }

        // Idempotent nếu người này đã thắng ở ván hiện tại
        var validExisting = existingSummary is not null &&
                            (room.MatchId is null || existingSummary.MatchId == room.MatchId)
            ? existingSummary
            : null;
        if (validExisting is not null && validExisting.Winners.Any(w => w.UserId == userId))
        {
            await tx.CommitAsync(ct);
            return (
                new ClaimKinhResultDto(true, null, false, validExisting.Winners, validExisting),
                BuildRoomDetail(room, players, userId),
                false,
                player.DisplayName
            );
        }

        var firstRow = check.WinningRows[0];
        var winningNumbers = ticket.Grid[firstRow]
            .Where(n => n.HasValue)
            .Select(n => n!.Value)
            .OrderBy(n => n)
            .ToList();

        var winner = new RoundWinnerDto(
            UserId: userId,
            DisplayName: player.DisplayName,
            AvatarId: player.AvatarId,
            TicketId: ticket.Id,
            WinningRows: check.WinningRows,
            WinningNumbers: winningNumbers,
            CoinsRewarded: 120
        );

        var winners = validExisting?.Winners.ToList() ?? [];
        winners.Add(winner);
        var winningTicketsByUser = validExisting is not null
            ? new Dictionary<string, List<LotoTicketDto>>(validExisting.WinningTicketsByUser)
            : new Dictionary<string, List<LotoTicketDto>>();
        winningTicketsByUser[userId] = [ticket];

        var summary = new RoundSummaryDto(
            MatchId: room.MatchId ?? $"match_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            RoomCode: room.Code,
            EndedAt: DateTimeOffset.UtcNow.ToString("O"),
            TotalCalled: called.Count,
            CalledNumbers: called,
            Winners: winners,
            WinningTicketsByUser: winningTicketsByUser
        );

        var reachedLimit = winners.Count >= Math.Max(1, room.MaxWinners);
        var nextStatus = reachedLimit ? "finished" : "playing";

        const string updateWinnerSql = """
            UPDATE dbo.Rooms
            SET [Status] = @Status,
                RoundSummaryJson = @SummaryJson,
                UpdatedAt = SYSDATETIMEOFFSET()
            WHERE Code = @Code;
            UPDATE dbo.Users
            SET VirtualCoins = VirtualCoins + 120,
                GamesWon = GamesWon + 1,
                UpdatedAt = SYSDATETIMEOFFSET()
            WHERE Id = @UserId;
            """;
        await using (var cmd = new SqlCommand(updateWinnerSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@Code", code);
            cmd.Parameters.AddWithValue("@Status", nextStatus);
            cmd.Parameters.AddWithValue("@SummaryJson", SqlDb.ToJson(summary));
            cmd.Parameters.AddWithValue("@UserId", userId);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        if (reachedLimit)
        {
            await SaveMatchHistoryAsync(conn, tx, room, players, summary, ct);
        }

        room = await GetRoomRowAsync(conn, tx, code, false, ct);
        players = await GetPlayerRowsAsync(conn, tx, code, ct);
        await tx.CommitAsync(ct);

        return (
            new ClaimKinhResultDto(true, null, false, summary.Winners, summary),
            BuildRoomDetail(room!, players, userId),
            reachedLimit,
            player.DisplayName
        );
    }

    public async Task<RoomDetailDto> ResetForNewRoundAsync(string rawCode, string hostId, CancellationToken ct = default)
    {
        var code = NormalizeCode(rawCode);
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(IsolationLevel.Serializable, ct);

        var room = await GetRoomRowAsync(conn, tx, code, true, ct)
            ?? throw new ApiException(404, "ROOM_NOT_FOUND", "Không tìm thấy phòng.");
        if (room.HostId != hostId)
            throw new ApiException(403, "FORBIDDEN", "Chỉ chủ phòng mới có thể tạo ván mới.");

        const string resetRoomSql = """
            UPDATE dbo.Rooms
            SET [Status] = N'waiting',
                MatchId = NULL,
                CalledNumbersJson = N'[]',
                RemainingNumbersJson = N'[]',
                EliminatedUserIdsJson = N'[]',
                RoundSummaryJson = NULL,
                StartedAt = NULL,
                UpdatedAt = SYSDATETIMEOFFSET()
            WHERE Code = @Code;
            """;
        await using (var cmd = new SqlCommand(resetRoomSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@Code", code);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        var players = await GetPlayerRowsAsync(conn, tx, code, ct);
        var usedSignatures = new HashSet<string>();

        foreach (var p in players)
        {
            if (p.IsHost)
            {
                const string hostSql = """
                    UPDATE dbo.RoomPlayers
                    SET IsEliminated = 0, IsReady = 1, MarkedNumbersJson = N'[]',
                        TicketId = NULL, TicketSeed = NULL, TicketGridJson = NULL, TicketSignature = NULL,
                        UpdatedAt = SYSDATETIMEOFFSET()
                    WHERE RoomCode = @RoomCode AND UserId = @UserId;
                    """;
                await using var cmd = new SqlCommand(hostSql, conn, tx);
                cmd.Parameters.AddWithValue("@RoomCode", code);
                cmd.Parameters.AddWithValue("@UserId", p.UserId);
                await cmd.ExecuteNonQueryAsync(ct);
                continue;
            }

            var ticket = LotoRules.GenerateUniqueTicket(usedSignatures);
            var sig = LotoRules.GetTicketSignature(ticket.Grid);
            const string playerSql = """
                UPDATE dbo.RoomPlayers
                SET IsEliminated = 0, IsReady = 1, MarkedNumbersJson = N'[]',
                    TicketId = @TicketId, TicketSeed = @TicketSeed,
                    TicketGridJson = @GridJson, TicketSignature = @Sig,
                    UpdatedAt = SYSDATETIMEOFFSET()
                WHERE RoomCode = @RoomCode AND UserId = @UserId;
                """;
            await using var cmd = new SqlCommand(playerSql, conn, tx);
            cmd.Parameters.AddWithValue("@RoomCode", code);
            cmd.Parameters.AddWithValue("@UserId", p.UserId);
            cmd.Parameters.AddWithValue("@TicketId", ticket.Id);
            cmd.Parameters.AddWithValue("@TicketSeed", ticket.Seed);
            cmd.Parameters.AddWithValue("@GridJson", SqlDb.ToJson(ticket.Grid));
            cmd.Parameters.AddWithValue("@Sig", sig);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        room = await GetRoomRowAsync(conn, tx, code, false, ct);
        players = await GetPlayerRowsAsync(conn, tx, code, ct);
        await tx.CommitAsync(ct);
        return BuildRoomDetail(room!, players, hostId);
    }

    public async Task SyncDisplayNameInWaitingRoomsAsync(string userId, string newDisplayName, CancellationToken ct = default)
    {
        await using var conn = await db.OpenAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string checkPlayingSql = """
            SELECT COUNT(*) FROM dbo.RoomPlayers p
            INNER JOIN dbo.Rooms r ON r.Code = p.RoomCode
            WHERE p.UserId = @UserId AND r.[Status] = N'playing';
            """;
        await using (var cmd = new SqlCommand(checkPlayingSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@UserId", userId);
            var playingCount = (int)(await cmd.ExecuteScalarAsync(ct) ?? 0);
            if (playingCount > 0)
            {
                throw new ApiException(
                    409,
                    "CANNOT_RENAME_WHILE_PLAYING",
                    "Không thể đổi tên khi ván đấu đang diễn ra. Hãy chờ kết thúc ván."
                );
            }
        }

        const string updateSql = """
            UPDATE p
            SET p.DisplayName = @Name, p.UpdatedAt = SYSDATETIMEOFFSET()
            FROM dbo.RoomPlayers p
            INNER JOIN dbo.Rooms r ON r.Code = p.RoomCode
            WHERE p.UserId = @UserId AND r.[Status] = N'waiting';

            UPDATE dbo.Rooms
            SET HostName = @Name, UpdatedAt = SYSDATETIMEOFFSET()
            WHERE HostId = @UserId AND [Status] = N'waiting';
            """;
        await using (var cmd = new SqlCommand(updateSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@UserId", userId);
            cmd.Parameters.AddWithValue("@Name", newDisplayName);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await tx.CommitAsync(ct);
    }

    private static async Task SaveMatchHistoryAsync(
        SqlConnection conn,
        SqlTransaction tx,
        RoomRow room,
        List<PlayerRow> players,
        RoundSummaryDto summary,
        CancellationToken ct)
    {
        const string upsertMatchSql = """
            IF NOT EXISTS (SELECT 1 FROM dbo.Matches WHERE MatchId = @MatchId)
            BEGIN
                INSERT INTO dbo.Matches
                    (MatchId, RoomCode, RoomName, StartedAt, EndedAt, TotalCalled,
                     CalledNumbersJson, WinnersJson, WinningTicketsJson)
                VALUES
                    (@MatchId, @RoomCode, @RoomName, @StartedAt, SYSDATETIMEOFFSET(), @TotalCalled,
                     @CalledJson, @WinnersJson, @TicketsJson);
            END
            """;
        await using (var cmd = new SqlCommand(upsertMatchSql, conn, tx))
        {
            cmd.Parameters.AddWithValue("@MatchId", summary.MatchId);
            cmd.Parameters.AddWithValue("@RoomCode", room.Code);
            cmd.Parameters.AddWithValue("@RoomName", room.Name);
            cmd.Parameters.AddWithValue("@StartedAt", room.StartedAt ?? DateTimeOffset.UtcNow);
            cmd.Parameters.AddWithValue("@TotalCalled", summary.TotalCalled);
            cmd.Parameters.AddWithValue("@CalledJson", SqlDb.ToJson(summary.CalledNumbers));
            cmd.Parameters.AddWithValue("@WinnersJson", SqlDb.ToJson(summary.Winners));
            cmd.Parameters.AddWithValue("@TicketsJson", SqlDb.ToJson(summary.WinningTicketsByUser));
            await cmd.ExecuteNonQueryAsync(ct);
        }

        var winnerIds = summary.Winners.Select(w => w.UserId).ToHashSet();
        foreach (var p in players)
        {
            var isWinner = winnerIds.Contains(p.UserId);
            const string insertParticipantSql = """
                IF NOT EXISTS (SELECT 1 FROM dbo.MatchParticipants WHERE MatchId = @MatchId AND UserId = @UserId)
                BEGIN
                    INSERT INTO dbo.MatchParticipants (MatchId, UserId, DisplayName, TicketsUsed, IsWinner, CoinsEarned)
                    VALUES (@MatchId, @UserId, @DisplayName, @TicketsUsed, @IsWinner, @CoinsEarned);

                    UPDATE dbo.Users SET GamesPlayed = GamesPlayed + 1, UpdatedAt = SYSDATETIMEOFFSET()
                    WHERE Id = @UserId;
                END
                """;
            await using var cmd = new SqlCommand(insertParticipantSql, conn, tx);
            cmd.Parameters.AddWithValue("@MatchId", summary.MatchId);
            cmd.Parameters.AddWithValue("@UserId", p.UserId);
            cmd.Parameters.AddWithValue("@DisplayName", p.DisplayName);
            cmd.Parameters.AddWithValue("@TicketsUsed", p.IsHost ? 0 : 1);
            cmd.Parameters.AddWithValue("@IsWinner", isWinner);
            cmd.Parameters.AddWithValue("@CoinsEarned", isWinner ? 120 : 0);
            await cmd.ExecuteNonQueryAsync(ct);
        }
    }

    private static async Task<RoomRow?> GetRoomRowAsync(
        SqlConnection conn,
        SqlTransaction? tx,
        string code,
        bool lockRow,
        CancellationToken ct)
    {
        var hint = lockRow ? " WITH (UPDLOCK, ROWLOCK)" : "";
        var sql = $"""
            SELECT Code, Name, HostId, HostName, IsPublic, PasswordHash, MaxPlayers, MaxWinners,
                   [Status], CallSpeed, CallMode, KickOnFalseKinh, MatchId,
                   CalledNumbersJson, RemainingNumbersJson, EliminatedUserIdsJson, RoundSummaryJson,
                   StartedAt, CreatedAt
            FROM dbo.Rooms{hint}
            WHERE Code = @Code;
            """;

        await using var cmd = new SqlCommand(sql, conn, tx);
        cmd.Parameters.AddWithValue("@Code", code);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;

        return new RoomRow(
            Code: reader.GetString(0),
            Name: reader.GetString(1),
            HostId: reader.GetString(2),
            HostName: reader.GetString(3),
            IsPublic: reader.GetBoolean(4),
            PasswordHash: reader.IsDBNull(5) ? null : reader.GetString(5),
            MaxPlayers: reader.GetInt32(6),
            MaxWinners: reader.GetInt32(7),
            Status: reader.GetString(8),
            CallSpeed: reader.GetString(9),
            CallMode: reader.GetString(10),
            KickOnFalseKinh: reader.GetBoolean(11),
            MatchId: reader.IsDBNull(12) ? null : reader.GetString(12),
            CalledNumbersJson: reader.GetString(13),
            RemainingNumbersJson: reader.GetString(14),
            EliminatedUserIdsJson: reader.GetString(15),
            RoundSummaryJson: reader.IsDBNull(16) ? null : reader.GetString(16),
            StartedAt: reader.IsDBNull(17) ? null : reader.GetDateTimeOffset(17),
            CreatedAt: reader.GetDateTimeOffset(18)
        );
    }

    private static async Task<List<PlayerRow>> GetPlayerRowsAsync(
        SqlConnection conn,
        SqlTransaction? tx,
        string code,
        CancellationToken ct)
    {
        const string sql = """
            SELECT RoomCode, UserId, DisplayName, AvatarId, IsHost, IsReady, IsEliminated,
                   MarkMode, TicketId, TicketSeed, TicketGridJson, TicketSignature,
                   MarkedNumbersJson, VirtualCoins
            FROM dbo.RoomPlayers
            WHERE RoomCode = @Code
            ORDER BY IsHost DESC, JoinedAt ASC;
            """;

        await using var cmd = new SqlCommand(sql, conn, tx);
        cmd.Parameters.AddWithValue("@Code", code);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        var list = new List<PlayerRow>();
        while (await reader.ReadAsync(ct))
        {
            list.Add(new PlayerRow(
                RoomCode: reader.GetString(0),
                UserId: reader.GetString(1),
                DisplayName: reader.GetString(2),
                AvatarId: reader.GetString(3),
                IsHost: reader.GetBoolean(4),
                IsReady: reader.GetBoolean(5),
                IsEliminated: reader.GetBoolean(6),
                MarkMode: reader.GetString(7),
                TicketId: reader.IsDBNull(8) ? null : reader.GetString(8),
                TicketSeed: reader.IsDBNull(9) ? null : reader.GetInt32(9),
                TicketGridJson: reader.IsDBNull(10) ? null : reader.GetString(10),
                TicketSignature: reader.IsDBNull(11) ? null : reader.GetString(11),
                MarkedNumbersJson: reader.GetString(12),
                VirtualCoins: reader.GetInt32(13)
            ));
        }
        return list;
    }

    private static async Task<string> GenerateUniqueRoomCodeAsync(
        SqlConnection conn,
        SqlTransaction tx,
        CancellationToken ct)
    {
        for (int attempt = 0; attempt < 20; attempt++)
        {
            var chars = new char[5];
            for (int i = 0; i < chars.Length; i++)
            {
                chars[i] = RoomCodeChars[System.Security.Cryptography.RandomNumberGenerator.GetInt32(RoomCodeChars.Length)];
            }
            var candidate = new string(chars);
            const string existsSql = "SELECT COUNT(*) FROM dbo.Rooms WHERE Code = @Code;";
            await using var cmd = new SqlCommand(existsSql, conn, tx);
            cmd.Parameters.AddWithValue("@Code", candidate);
            var exists = (int)(await cmd.ExecuteScalarAsync(ct) ?? 0) > 0;
            if (!exists) return candidate;
        }
        throw new ApiException(500, "ROOM_CODE_EXHAUSTED", "Không tạo được mã phòng mới, vui lòng thử lại.");
    }

    private static RoomDetailDto BuildRoomDetail(RoomRow room, List<PlayerRow> players, string? viewerId)
    {
        var called = SqlDb.FromJson(room.CalledNumbersJson, new List<int>());
        var eliminated = SqlDb.FromJson(room.EliminatedUserIdsJson, new List<string>());
        var summary = SqlDb.FromJson<RoundSummaryDto?>(room.RoundSummaryJson, null);
        var viewer = viewerId is null ? null : players.FirstOrDefault(p => p.UserId == viewerId);
        var myTicket = viewer is not null && !viewer.IsHost ? TicketFromPlayer(viewer) : null;

        var roomSummary = new RoomSummaryDto(
            Code: room.Code,
            Name: room.Name,
            HostId: room.HostId,
            HostName: room.HostName,
            IsPublic: room.IsPublic,
            HasPassword: !string.IsNullOrEmpty(room.PasswordHash),
            MaxPlayers: room.MaxPlayers,
            MaxWinners: room.MaxWinners,
            PlayerCount: players.Count,
            Status: room.Status,
            CallSpeed: room.CallSpeed,
            CallMode: room.CallMode,
            CreatedAt: room.CreatedAt.ToString("O")
        );

        var playerDtos = players.Select(p => new RoomPlayerDto(
            UserId: p.UserId,
            DisplayName: p.DisplayName,
            AvatarId: p.AvatarId,
            IsHost: p.IsHost,
            IsReady: p.IsReady,
            IsBot: false,
            IsEliminated: p.IsEliminated || eliminated.Contains(p.UserId),
            TicketCount: p.IsHost ? 0 : (p.TicketGridJson is null ? 0 : 1),
            MarkMode: p.MarkMode,
            VirtualCoins: p.VirtualCoins
        )).ToList();

        var gameState = new GameStateSnapshotDto(
            RoomCode: room.Code,
            Status: room.Status,
            MatchId: room.MatchId,
            CalledNumbers: called,
            LastCalledNumber: called.Count > 0 ? called[^1] : null,
            StartedAt: room.StartedAt?.ToString("O"),
            MyTickets: myTicket is null ? [] : [myTicket],
            CandidateTickets: [],
            MyMarkedNumbers: viewer is null || viewer.IsHost
                ? []
                : SqlDb.FromJson(viewer.MarkedNumbersJson, new List<int>()),
            EliminatedUserIds: eliminated,
            RoundSummary: summary
        );

        return new RoomDetailDto(roomSummary, room.KickOnFalseKinh, playerDtos, gameState);
    }

    private static LotoTicketDto? TicketFromPlayer(PlayerRow p)
    {
        if (string.IsNullOrEmpty(p.TicketId) || string.IsNullOrEmpty(p.TicketGridJson))
            return null;
        var grid = SqlDb.FromJson<List<List<int?>>?>(p.TicketGridJson, null);
        return grid is null ? null : new LotoTicketDto(p.TicketId, p.TicketSeed ?? 1, grid);
    }

    private static string NormalizeCode(string raw)
    {
        var code = (raw ?? string.Empty).Trim().ToUpperInvariant();
        if (code.Length is < 2 or > 10 || !code.All(char.IsLetterOrDigit))
            throw new ApiException(400, "INVALID_ROOM_CODE", "Mã phòng không hợp lệ.");
        return code;
    }
}
