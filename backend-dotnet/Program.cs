using System.Security.Claims;
using LoToPhoHoi.Api.Hubs;
using LoToPhoHoi.Api.Models;
using LoToPhoHoi.Api.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Data.SqlClient;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<SqlDb>();
builder.Services.AddSingleton<RoomRepository>();
builder.Services.AddSignalR();

builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "loto_pho_hoi_auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromDays(30);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return ctx.Response.WriteAsJsonAsync(
                new ApiErrorPayload("UNAUTHORIZED", "Vui lòng đăng nhập hoặc nhập tên hiển thị."));
        };
        options.Events.OnRedirectToAccessDenied = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return ctx.Response.WriteAsJsonAsync(
                new ApiErrorPayload("FORBIDDEN", "Bạn không có quyền thực hiện thao tác này."));
        };
    });

builder.Services.AddAuthorization();

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (allowedOrigins.Length > 0)
{
    builder.Services.AddCors(options =>
    {
        options.AddDefaultPolicy(policy =>
        {
            policy.WithOrigins(allowedOrigins)
                  .AllowAnyHeader()
                  .AllowAnyMethod()
                  .AllowCredentials();
        });
    });
}

var app = builder.Build();

// Xử lý lỗi tập trung theo chuẩn ApiErrorPayload
app.Use(async (ctx, next) =>
{
    try
    {
        await next();
    }
    catch (ApiException ex)
    {
        ctx.Response.StatusCode = ex.StatusCode;
        await ctx.Response.WriteAsJsonAsync(new ApiErrorPayload(ex.Code, ex.Message));
    }
    catch (SqlException ex)
    {
        app.Logger.LogError(ex, "SQL Server error");
        ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
        await ctx.Response.WriteAsJsonAsync(
            new ApiErrorPayload("DATABASE_ERROR", "Không thể truy cập SQL Server. Hãy kiểm tra chuỗi kết nối và schema."));
    }
});

if (allowedOrigins.Length > 0)
{
    app.UseCors();
}

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

static async Task SignInUserAsync(HttpContext ctx, UserDto user)
{
    var claims = new List<Claim>
    {
        new(ClaimTypes.NameIdentifier, user.Id),
        new(ClaimTypes.Name, user.DisplayName),
        new(ClaimTypes.Role, user.Role),
    };
    var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(
        CookieAuthenticationDefaults.AuthenticationScheme,
        new ClaimsPrincipal(identity)
    );
}

static string? GetCurrentUserId(ClaimsPrincipal principal) =>
    principal.FindFirstValue(ClaimTypes.NameIdentifier);

static async Task<UserDto?> LoadUserByIdAsync(SqlDb db, string userId, CancellationToken ct)
{
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT Id, Email, DisplayName, AvatarId, [Role], [Status], VirtualCoins, JoinedAt, LastDailyClaimAt, IsGuest
        FROM dbo.Users
        WHERE Id = @Id;
        """;
    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@Id", userId);
    await using var reader = await cmd.ExecuteReaderAsync(ct);
    if (!await reader.ReadAsync(ct)) return null;
    return new UserDto(
        Id: reader.GetString(0),
        Email: reader.GetString(1),
        DisplayName: reader.GetString(2),
        AvatarId: reader.GetString(3),
        Role: reader.GetString(4),
        Status: reader.GetString(5),
        VirtualCoins: reader.GetInt32(6),
        JoinedAt: reader.GetDateTimeOffset(7).ToString("O"),
        LastDailyClaimAt: reader.IsDBNull(8) ? null : reader.GetDateTimeOffset(8).ToString("O"),
        IsGuest: reader.GetBoolean(9)
    );
}

static async Task<UserDto> RequireUserAsync(HttpContext ctx, SqlDb db, CancellationToken ct)
{
    var uid = GetCurrentUserId(ctx.User)
        ?? throw new ApiException(401, "UNAUTHORIZED", "Vui lòng nhập tên hiển thị hoặc đăng nhập.");
    return await LoadUserByIdAsync(db, uid, ct)
        ?? throw new ApiException(401, "UNAUTHORIZED", "Phiên đăng nhập không hợp lệ.");
}

static RoomDetailDto SanitizeForBroadcast(RoomDetailDto detail) =>
    detail with
    {
        GameState = detail.GameState with
        {
            MyTickets = [],
            CandidateTickets = [],
            MyMarkedNumbers = []
        }
    };

// =====================================================================
// HEALTH CHECK
// =====================================================================
app.MapGet("/api/health", async (SqlDb db, CancellationToken ct) =>
{
    await using var conn = await db.OpenAsync(ct);
    await using var cmd = new SqlCommand("SELECT 1;", conn);
    await cmd.ExecuteScalarAsync(ct);
    return Results.Ok(new { ok = true, database = "sqlserver" });
});

// =====================================================================
// AUTH (/api/auth)
// =====================================================================
var authGroup = app.MapGroup("/api/auth");

authGroup.MapGet("/me", async (HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var uid = GetCurrentUserId(ctx.User);
    if (uid is null) return Results.Json(new ApiErrorPayload("UNAUTHORIZED", "Chưa đăng nhập."), statusCode: 401);
    var user = await LoadUserByIdAsync(db, uid, ct);
    if (user is null) return Results.Json(new ApiErrorPayload("UNAUTHORIZED", "Phiên hết hạn."), statusCode: 401);
    return Results.Ok(new AuthResponse(user));
});

authGroup.MapPost("/guest", async (GuestLoginRequest req, HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var name = (req.DisplayName ?? string.Empty).Trim();
    if (name.Length is < 2 or > 40)
        throw new ApiException(400, "INVALID_NAME", "Tên hiển thị cần từ 2 đến 40 ký tự.");

    var existingId = GetCurrentUserId(ctx.User);
    var userId = string.IsNullOrEmpty(existingId) ? $"guest_{Guid.NewGuid():N}"[..24] : existingId;

    await using var conn = await db.OpenAsync(ct);
    const string upsertSql = """
        IF EXISTS (SELECT 1 FROM dbo.Users WHERE Id = @Id)
            UPDATE dbo.Users SET DisplayName = @Name, UpdatedAt = SYSDATETIMEOFFSET() WHERE Id = @Id;
        ELSE
            INSERT INTO dbo.Users (Id, Email, DisplayName, AvatarId, [Role], [Status], VirtualCoins, IsGuest)
            VALUES (@Id, N'', @Name, N'hat', N'Player', N'Active', 0, 1);
        """;
    await using (var cmd = new SqlCommand(upsertSql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", userId);
        cmd.Parameters.AddWithValue("@Name", name);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    var user = (await LoadUserByIdAsync(db, userId, ct))!;
    await SignInUserAsync(ctx, user);
    return Results.Ok(new AuthResponse(user));
});

authGroup.MapPost("/register", async (RegisterRequest req, HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
    var name = (req.DisplayName ?? string.Empty).Trim();
    if (!email.Contains('@') || (req.Password?.Length ?? 0) < 6 || name.Length is < 2 or > 40)
        throw new ApiException(400, "VALIDATION_ERROR", "Thông tin đăng ký chưa hợp lệ (mật khẩu tối thiểu 6 ký tự).");

    await using var conn = await db.OpenAsync(ct);
    const string existsSql = "SELECT COUNT(*) FROM dbo.Users WHERE Email = @Email;";
    await using (var checkCmd = new SqlCommand(existsSql, conn))
    {
        checkCmd.Parameters.AddWithValue("@Email", email);
        if ((int)(await checkCmd.ExecuteScalarAsync(ct) ?? 0) > 0)
            throw new ApiException(409, "EMAIL_EXISTS", "Email này đã được sử dụng.");
    }

    var userId = $"usr_{Guid.NewGuid():N}"[..24];
    var passwordHash = PasswordHasher.Hash(req.Password!);
    const string insertSql = """
        INSERT INTO dbo.Users (Id, Email, PasswordHash, DisplayName, AvatarId, [Role], [Status], VirtualCoins, IsGuest)
        VALUES (@Id, @Email, @PasswordHash, @Name, N'lantern', N'Player', N'Active', 500, 0);
        """;
    await using (var cmd = new SqlCommand(insertSql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", userId);
        cmd.Parameters.AddWithValue("@Email", email);
        cmd.Parameters.AddWithValue("@PasswordHash", passwordHash);
        cmd.Parameters.AddWithValue("@Name", name);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    var user = (await LoadUserByIdAsync(db, userId, ct))!;
    await SignInUserAsync(ctx, user);
    return Results.Ok(new AuthResponse(user));
});

authGroup.MapPost("/login", async (LoginRequest req, HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT Id, PasswordHash, [Status]
        FROM dbo.Users
        WHERE Email = @Email AND IsGuest = 0;
        """;
    string? userId = null;
    string? passwordHash = null;
    string? status = null;
    await using (var cmd = new SqlCommand(sql, conn))
    {
        cmd.Parameters.AddWithValue("@Email", email);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        if (await reader.ReadAsync(ct))
        {
            userId = reader.GetString(0);
            passwordHash = reader.IsDBNull(1) ? null : reader.GetString(1);
            status = reader.GetString(2);
        }
    }

    if (userId is null || !PasswordHasher.Verify(req.Password ?? "", passwordHash))
        throw new ApiException(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không chính xác.");
    if (status == "Locked")
        throw new ApiException(403, "ACCOUNT_LOCKED", "Tài khoản này đang bị tạm khóa.");

    var user = (await LoadUserByIdAsync(db, userId, ct))!;
    await SignInUserAsync(ctx, user);
    return Results.Ok(new AuthResponse(user));
});

authGroup.MapPost("/logout", async (HttpContext ctx) =>
{
    await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    return Results.NoContent();
});

// =====================================================================
// PROFILE, DAILY REWARD, REPORTS & LEADERBOARD
// =====================================================================
app.MapGet("/api/profile", async (HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    await using var conn = await db.OpenAsync(ct);

    const string statsSql = "SELECT GamesPlayed, GamesWon FROM dbo.Users WHERE Id = @Id;";
    int played = 0, won = 0;
    await using (var cmd = new SqlCommand(statsSql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", user.Id);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        if (await r.ReadAsync(ct)) { played = r.GetInt32(0); won = r.GetInt32(1); }
    }

    const string historySql = """
        SELECT TOP (20)
            m.MatchId, m.RoomCode, m.RoomName, m.EndedAt, m.TotalCalled,
            mp.TicketsUsed, mp.IsWinner, mp.CoinsEarned,
            (SELECT COUNT(*) FROM dbo.MatchParticipants p2 WHERE p2.MatchId = m.MatchId) AS PlayerCount
        FROM dbo.MatchParticipants mp
        INNER JOIN dbo.Matches m ON m.MatchId = mp.MatchId
        WHERE mp.UserId = @Id
        ORDER BY m.EndedAt DESC;
        """;
    var recent = new List<MatchHistoryItemDto>();
    await using (var cmd = new SqlCommand(historySql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", user.Id);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
        {
            recent.Add(new MatchHistoryItemDto(
                MatchId: r.GetString(0),
                RoomCode: r.GetString(1),
                RoomName: r.GetString(2),
                PlayedAt: r.GetDateTimeOffset(3).ToString("O"),
                PlayerCount: r.GetInt32(8),
                TicketsUsed: r.GetInt32(5),
                CalledCount: r.GetInt32(4),
                IsWinner: r.GetBoolean(6),
                CoinsEarned: r.GetInt32(7)
            ));
        }
    }

    var winRate = played > 0 ? Math.Round(won * 100.0 / played, 1) : 0;
    return Results.Ok(new UserProfileResponse(user, new UserStatsDto(played, won, winRate), recent));
});

app.MapPut("/api/profile", async (UpdateProfileRequest req, HttpContext ctx, SqlDb db, RoomRepository rooms, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var name = (req.DisplayName ?? string.Empty).Trim();
    if (name.Length is < 2 or > 40)
        throw new ApiException(400, "INVALID_NAME", "Tên hiển thị cần từ 2 đến 40 ký tự.");

    await rooms.SyncDisplayNameInWaitingRoomsAsync(user.Id, name, ct);

    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        UPDATE dbo.Users
        SET DisplayName = @Name,
            AvatarId = COALESCE(NULLIF(@AvatarId, N''), AvatarId),
            UpdatedAt = SYSDATETIMEOFFSET()
        WHERE Id = @Id;
        """;
    await using (var cmd = new SqlCommand(sql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", user.Id);
        cmd.Parameters.AddWithValue("@Name", name);
        cmd.Parameters.AddWithValue("@AvatarId", (object?)req.AvatarId ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    var updated = (await LoadUserByIdAsync(db, user.Id, ct))!;
    await SignInUserAsync(ctx, updated);
    return Results.Ok(updated);
});

app.MapPost("/api/profile/daily-reward", async (HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    if (user.IsGuest)
        throw new ApiException(403, "FORBIDDEN", "Đăng ký tài khoản để nhận xu điểm danh hằng ngày.");

    const int reward = 100;
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        UPDATE dbo.Users
        SET VirtualCoins = VirtualCoins + @Reward,
            LastDailyClaimAt = SYSDATETIMEOFFSET(),
            UpdatedAt = SYSDATETIMEOFFSET()
        WHERE Id = @Id
          AND (LastDailyClaimAt IS NULL OR CAST(LastDailyClaimAt AS DATE) < CAST(SYSDATETIMEOFFSET() AS DATE));
        """;
    await using (var cmd = new SqlCommand(sql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", user.Id);
        cmd.Parameters.AddWithValue("@Reward", reward);
        var affected = await cmd.ExecuteNonQueryAsync(ct);
        if (affected == 0)
            throw new ApiException(409, "ALREADY_CLAIMED", "Hôm nay bạn đã nhận xu điểm danh rồi.");
    }

    var updated = (await LoadUserByIdAsync(db, user.Id, ct))!;
    return Results.Ok(new DailyRewardResponse(updated.VirtualCoins, reward, DateTimeOffset.UtcNow.ToString("O")));
});

app.MapPost("/api/reports", async (CreateReportRequest req, HttpContext ctx, SqlDb db, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    if (string.IsNullOrWhiteSpace(req.TargetUserId))
        throw new ApiException(400, "VALIDATION_ERROR", "Thiếu người chơi bị báo cáo.");

    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        INSERT INTO dbo.PlayerReports (Id, ReporterId, TargetUserId, RoomCode, Reason, Note, [Status])
        VALUES (@Id, @ReporterId, @TargetUserId, @RoomCode, @Reason, @Note, N'Pending');
        """;
    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@Id", $"rpt_{Guid.NewGuid():N}"[..24]);
    cmd.Parameters.AddWithValue("@ReporterId", user.Id);
    cmd.Parameters.AddWithValue("@TargetUserId", req.TargetUserId);
    cmd.Parameters.AddWithValue("@RoomCode", (object?)req.RoomCode?.ToUpperInvariant() ?? DBNull.Value);
    cmd.Parameters.AddWithValue("@Reason", req.Reason ?? "other");
    cmd.Parameters.AddWithValue("@Note", (req.Note ?? string.Empty).Trim()[..Math.Min((req.Note ?? "").Trim().Length, 500)]);
    await cmd.ExecuteNonQueryAsync(ct);
    return Results.NoContent();
});

app.MapGet("/api/leaderboard", async (string? period, SqlDb db, CancellationToken ct) =>
{
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT TOP (50) Id, DisplayName, AvatarId, GamesPlayed, GamesWon, VirtualCoins
        FROM dbo.Users
        WHERE IsGuest = 0 AND [Status] = N'Active'
        ORDER BY GamesWon DESC, VirtualCoins DESC;
        """;
    var list = new List<LeaderboardEntryDto>();
    await using var cmd = new SqlCommand(sql, conn);
    await using var r = await cmd.ExecuteReaderAsync(ct);
    int rank = 1;
    while (await r.ReadAsync(ct))
    {
        var played = r.GetInt32(3);
        var won = r.GetInt32(4);
        var winRate = played > 0 ? Math.Round(won * 100.0 / played, 1) : 0;
        list.Add(new LeaderboardEntryDto(rank++, r.GetString(0), r.GetString(1), r.GetString(2), played, won, winRate, r.GetInt32(5)));
    }
    return Results.Ok(list);
});

// =====================================================================
// ROOMS & GAMEPLAY (/api/rooms)
// =====================================================================
var roomsGroup = app.MapGroup("/api/rooms");

roomsGroup.MapGet("", async (RoomRepository rooms, CancellationToken ct) =>
    Results.Ok(await rooms.ListPublicRoomsAsync(ct)));

roomsGroup.MapGet("/{code}", async (string code, HttpContext ctx, RoomRepository rooms, CancellationToken ct) =>
    Results.Ok(await rooms.GetRoomAsync(code, GetCurrentUserId(ctx.User), ct)));

roomsGroup.MapPost("", async (CreateRoomRequest req, HttpContext ctx, SqlDb db, RoomRepository rooms, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var detail = await rooms.CreateRoomAsync(req, user, ct);
    return Results.Ok(detail);
});

roomsGroup.MapPost("/{code}/join", async (
    string code, JoinRoomRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var detail = await rooms.JoinRoomAsync(code, user, req?.Password, ct);
    await hub.Clients.Group(GameHub.GroupName(detail.Room.Code))
        .SendAsync("RoomUpdated", SanitizeForBroadcast(detail), ct);
    return Results.Ok(detail);
});

roomsGroup.MapPost("/{code}/leave", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var updated = await rooms.LeaveRoomAsync(code, user.Id, ct);
    if (updated is not null)
    {
        await hub.Clients.Group(GameHub.GroupName(updated.Room.Code))
            .SendAsync("RoomUpdated", SanitizeForBroadcast(updated), ct);
    }
    return Results.NoContent();
});

roomsGroup.MapPut("/{code}/setup", async (
    string code, UpdatePlayerSetupRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var detail = await rooms.UpdateSetupAsync(code, user.Id, req.MarkMode, ct);
    await hub.Clients.Group(GameHub.GroupName(detail.Room.Code))
        .SendAsync("RoomUpdated", SanitizeForBroadcast(detail), ct);
    return Results.Ok(detail);
});

roomsGroup.MapPost("/{code}/kick", async (
    string code, KickPlayerRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var updated = await rooms.KickPlayerAsync(code, user.Id, req.TargetUserId, ct);
    await hub.Clients.User(req.TargetUserId).SendAsync("PlayerKicked", "Bạn đã bị chủ phòng mời rời phòng.", ct);
    await hub.Clients.Group(GameHub.GroupName(updated.Room.Code))
        .SendAsync("RoomUpdated", SanitizeForBroadcast(updated), ct);
    return Results.NoContent();
});

roomsGroup.MapPost("/{code}/close", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    await rooms.CloseRoomAsync(code, user.Id, user.Role == "Admin", ct);
    await hub.Clients.Group(GameHub.GroupName(code))
        .SendAsync("RoomClosed", "Chủ phòng đã kết thúc phòng chơi.", ct);
    return Results.NoContent();
});

roomsGroup.MapPost("/{code}/start", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var detail = await rooms.StartMatchAsync(code, user.Id, ct);
    await hub.Clients.Group(GameHub.GroupName(detail.Room.Code))
        .SendAsync("RoomUpdated", SanitizeForBroadcast(detail), ct);
    return Results.NoContent();
});

roomsGroup.MapGet("/{code}/game", async (string code, HttpContext ctx, RoomRepository rooms, CancellationToken ct) =>
{
    var detail = await rooms.GetRoomAsync(code, GetCurrentUserId(ctx.User), ct);
    return Results.Ok(detail.GameState);
});

roomsGroup.MapPut("/{code}/game/marks", async (
    string code, UpdateMarksRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    await rooms.UpdateMarksAsync(code, user.Id, req.MarkedNumbers ?? [], ct);
    return Results.NoContent();
});

roomsGroup.MapPost("/{code}/game/call-number", async (
    string code, CallNumberRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var ev = await rooms.CallNumberAsync(code, user.Id, req.Number, ct);
    await hub.Clients.Group(GameHub.GroupName(ev.RoomCode)).SendAsync("NumberCalled", ev, ct);
    return Results.Ok(ev.Number);
});

roomsGroup.MapPost("/{code}/game/call-next", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var ev = await rooms.CallNumberAsync(code, user.Id, null, ct);
    await hub.Clients.Group(GameHub.GroupName(ev.RoomCode)).SendAsync("NumberCalled", ev, ct);
    return Results.Ok(ev.Number);
});

roomsGroup.MapPost("/{code}/game/kinh", async (
    string code, ClaimKinhRequest req, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var (result, roomDetail, justFinished, displayName) = await rooms.ClaimKinhAsync(code, user.Id, req.TicketId, ct);
    var group = hub.Clients.Group(GameHub.GroupName(roomDetail.Room.Code));

    if (!result.Valid && result.Summary is null)
    {
        await group.SendAsync(
            "PlayerKinhFailed",
            new PlayerKinhFailedEvent(roomDetail.Room.Code, user.Id, displayName, result.Eliminated),
            ct
        );
    }
    else if (result.Valid)
    {
        await group.SendAsync("RoomUpdated", SanitizeForBroadcast(roomDetail), ct);
        if (justFinished && result.Summary is not null)
        {
            await group.SendAsync("RoundEnded", result.Summary, ct);
        }
    }
    return Results.Ok(result);
});

roomsGroup.MapPost("/{code}/game/new-round", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    var detail = await rooms.ResetForNewRoundAsync(code, user.Id, ct);
    await hub.Clients.Group(GameHub.GroupName(detail.Room.Code))
        .SendAsync("RoomUpdated", SanitizeForBroadcast(detail), ct);
    return Results.NoContent();
});

// =====================================================================
// ADMIN (/api/admin) — Yêu cầu Role == Admin
// =====================================================================
var adminGroup = app.MapGroup("/api/admin").RequireAuthorization(policy => policy.RequireRole("Admin"));

adminGroup.MapGet("/stats", async (SqlDb db, CancellationToken ct) =>
{
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT
            (SELECT COUNT(*) FROM dbo.RoomPlayers) AS OnlineUsers,
            (SELECT COUNT(*) FROM dbo.Rooms WHERE [Status] <> N'finished') AS ActiveRooms,
            (SELECT COUNT(*) FROM dbo.Matches WHERE CAST(EndedAt AS DATE) = CAST(SYSDATETIMEOFFSET() AS DATE)) AS MatchesToday,
            (SELECT COUNT(*) FROM dbo.PlayerReports WHERE [Status] = N'Pending') AS PendingReports,
            (SELECT COUNT(*) FROM dbo.Users WHERE IsGuest = 0) AS TotalUsers;
        """;
    await using var cmd = new SqlCommand(sql, conn);
    await using var r = await cmd.ExecuteReaderAsync(ct);
    await r.ReadAsync(ct);
    return Results.Ok(new AdminDashboardStatsDto(
        r.GetInt32(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4), []
    ));
});

adminGroup.MapGet("/rooms", async (RoomRepository rooms, CancellationToken ct) =>
    Results.Ok(await rooms.ListPublicRoomsAsync(ct)));

adminGroup.MapPost("/rooms/{code}/close", async (
    string code, HttpContext ctx, SqlDb db,
    RoomRepository rooms, IHubContext<GameHub> hub, CancellationToken ct) =>
{
    var user = await RequireUserAsync(ctx, db, ct);
    await rooms.CloseRoomAsync(code, user.Id, true, ct);
    await hub.Clients.Group(GameHub.GroupName(code))
        .SendAsync("RoomClosed", "Quản trị viên đã đóng phòng chơi.", ct);
    return Results.NoContent();
});

adminGroup.MapGet("/users", async (string? search, string? status, int? page, int? pageSize, SqlDb db, CancellationToken ct) =>
{
    var p = Math.Max(1, page ?? 1);
    var ps = Math.Clamp(pageSize ?? 10, 1, 100);
    var offset = (p - 1) * ps;

    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT COUNT(*) FROM dbo.Users
        WHERE (@Search IS NULL OR DisplayName LIKE N'%' + @Search + N'%' OR Email LIKE N'%' + @Search + N'%')
          AND (@Status IS NULL OR [Status] = @Status);

        SELECT Id, Email, DisplayName, AvatarId, [Role], [Status], VirtualCoins, JoinedAt, LastDailyClaimAt, IsGuest
        FROM dbo.Users
        WHERE (@Search IS NULL OR DisplayName LIKE N'%' + @Search + N'%' OR Email LIKE N'%' + @Search + N'%')
          AND (@Status IS NULL OR [Status] = @Status)
        ORDER BY JoinedAt DESC
        OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
        """;

    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@Search", string.IsNullOrWhiteSpace(search) ? DBNull.Value : search.Trim());
    cmd.Parameters.AddWithValue("@Status", string.IsNullOrWhiteSpace(status) || status == "all" ? DBNull.Value : status.Trim());
    cmd.Parameters.AddWithValue("@Offset", offset);
    cmd.Parameters.AddWithValue("@PageSize", ps);

    await using var r = await cmd.ExecuteReaderAsync(ct);
    await r.ReadAsync(ct);
    var total = r.GetInt32(0);
    var items = new List<UserDto>();
    await r.NextResultAsync(ct);
    while (await r.ReadAsync(ct))
    {
        items.Add(new UserDto(
            r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3),
            r.GetString(4), r.GetString(5), r.GetInt32(6),
            r.GetDateTimeOffset(7).ToString("O"),
            r.IsDBNull(8) ? null : r.GetDateTimeOffset(8).ToString("O"),
            r.GetBoolean(9)
        ));
    }
    return Results.Ok(new PagedResultDto<UserDto>(items, total, p, ps));
});

adminGroup.MapPost("/users/{id}/lock", async (string id, LockUserRequest req, SqlDb db, CancellationToken ct) =>
{
    await using var conn = await db.OpenAsync(ct);
    const string sql = "UPDATE dbo.Users SET [Status] = @Status, UpdatedAt = SYSDATETIMEOFFSET() WHERE Id = @Id;";
    await using (var cmd = new SqlCommand(sql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", id);
        cmd.Parameters.AddWithValue("@Status", req.Lock ? "Locked" : "Active");
        await cmd.ExecuteNonQueryAsync(ct);
    }
    var user = await LoadUserByIdAsync(db, id, ct)
        ?? throw new ApiException(404, "NOT_FOUND", "Không tìm thấy người dùng.");
    return Results.Ok(user);
});

adminGroup.MapGet("/reports", async (SqlDb db, CancellationToken ct) =>
{
    await using var conn = await db.OpenAsync(ct);
    const string sql = """
        SELECT TOP (100)
            pr.Id, pr.ReporterId, COALESCE(rep.DisplayName, N'Ẩn danh'),
            pr.TargetUserId, COALESCE(tgt.DisplayName, N'Ẩn danh'), COALESCE(tgt.[Status], N'Active'),
            pr.RoomCode, pr.Reason, pr.Note, pr.[Status], pr.CreatedAt, pr.ResolvedAt
        FROM dbo.PlayerReports pr
        LEFT JOIN dbo.Users rep ON rep.Id = pr.ReporterId
        LEFT JOIN dbo.Users tgt ON tgt.Id = pr.TargetUserId
        ORDER BY pr.CreatedAt DESC;
        """;
    var list = new List<PlayerReportDto>();
    await using var cmd = new SqlCommand(sql, conn);
    await using var r = await cmd.ExecuteReaderAsync(ct);
    while (await r.ReadAsync(ct))
    {
        list.Add(new PlayerReportDto(
            r.GetString(0), r.GetString(1), r.GetString(2),
            r.GetString(3), r.GetString(4), r.GetString(5),
            r.IsDBNull(6) ? null : r.GetString(6),
            r.GetString(7), r.GetString(8), r.GetString(9),
            r.GetDateTimeOffset(10).ToString("O"),
            r.IsDBNull(11) ? null : r.GetDateTimeOffset(11).ToString("O")
        ));
    }
    return Results.Ok(list);
});

adminGroup.MapPost("/reports/{id}/resolve", async (string id, ResolveReportRequest req, SqlDb db, CancellationToken ct) =>
{
    var status = req.Status == "Dismissed" ? "Dismissed" : "Resolved";
    await using var conn = await db.OpenAsync(ct);
    const string updateSql = """
        UPDATE dbo.PlayerReports
        SET [Status] = @Status, ResolvedAt = SYSDATETIMEOFFSET()
        WHERE Id = @Id;
        """;
    await using (var cmd = new SqlCommand(updateSql, conn))
    {
        cmd.Parameters.AddWithValue("@Id", id);
        cmd.Parameters.AddWithValue("@Status", status);
        if (await cmd.ExecuteNonQueryAsync(ct) == 0)
            throw new ApiException(404, "NOT_FOUND", "Không tìm thấy báo cáo.");
    }
    if (req.LockTargetUser == true)
    {
        const string lockSql = """
            UPDATE u SET u.[Status] = N'Locked', u.UpdatedAt = SYSDATETIMEOFFSET()
            FROM dbo.Users u
            INNER JOIN dbo.PlayerReports pr ON pr.TargetUserId = u.Id
            WHERE pr.Id = @Id;
            """;
        await using var lockCmd = new SqlCommand(lockSql, conn);
        lockCmd.Parameters.AddWithValue("@Id", id);
        await lockCmd.ExecuteNonQueryAsync(ct);
    }
    return Results.Ok(new { id, status });
});

app.MapHub<GameHub>("/hubs/game");
app.MapFallbackToFile("index.html");

app.Run();
