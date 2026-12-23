-- =====================================================================
-- Lô Tô Phố Hội — SQL Server Schema (Backup Backend .NET)
-- Chạy toàn bộ script này trên SQL Server / SSMS / Azure Data Studio.
-- Sau đó dán Connection String vào backend-dotnet/appsettings.json và chạy `dotnet run`.
-- =====================================================================

-- Bỏ comment 3 dòng dưới nếu bạn muốn script tự tạo database mới:
-- IF DB_ID(N'LoToPhoHoi') IS NULL CREATE DATABASE [LoToPhoHoi];
-- GO
-- USE [LoToPhoHoi];
-- GO

-- 1. Bảng người dùng (tài khoản & khách)
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Users (
        Id               NVARCHAR(64)   NOT NULL PRIMARY KEY,
        Email            NVARCHAR(256)  NOT NULL DEFAULT N'',
        PasswordHash     NVARCHAR(512)  NULL,
        DisplayName      NVARCHAR(40)   NOT NULL,
        AvatarId         NVARCHAR(40)   NOT NULL DEFAULT N'hat',
        [Role]           NVARCHAR(16)   NOT NULL DEFAULT N'Player',   -- 'Player' | 'Admin'
        [Status]         NVARCHAR(16)   NOT NULL DEFAULT N'Active',   -- 'Active' | 'Locked'
        VirtualCoins     INT            NOT NULL DEFAULT 0,
        IsGuest          BIT            NOT NULL DEFAULT 1,
        LastDailyClaimAt DATETIMEOFFSET NULL,
        GamesPlayed      INT            NOT NULL DEFAULT 0,
        GamesWon         INT            NOT NULL DEFAULT 0,
        JoinedAt         DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),
        UpdatedAt        DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET()
    );

    CREATE UNIQUE INDEX UX_Users_Email_NonEmpty
        ON dbo.Users (Email)
        WHERE Email <> N'';
END
GO

-- 2. Bảng phòng chơi
IF OBJECT_ID(N'dbo.Rooms', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Rooms (
        Code                  NVARCHAR(10)   NOT NULL PRIMARY KEY,
        Name                  NVARCHAR(80)   NOT NULL,
        HostId                NVARCHAR(64)   NOT NULL,
        HostName              NVARCHAR(40)   NOT NULL,
        IsPublic              BIT            NOT NULL DEFAULT 1,
        PasswordHash          NVARCHAR(512)  NULL,
        MaxPlayers            INT            NOT NULL DEFAULT 20,
        MaxWinners            INT            NOT NULL DEFAULT 1,
        [Status]              NVARCHAR(16)   NOT NULL DEFAULT N'waiting', -- 'waiting' | 'playing' | 'finished'
        CallSpeed             NVARCHAR(16)   NOT NULL DEFAULT N'medium',  -- 'slow' | 'medium' | 'fast'
        CallMode              NVARCHAR(16)   NOT NULL DEFAULT N'manual',  -- 'auto' | 'manual'
        KickOnFalseKinh       BIT            NOT NULL DEFAULT 1,
        MatchId               NVARCHAR(64)   NULL,
        CalledNumbersJson     NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        RemainingNumbersJson  NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        EliminatedUserIdsJson NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        RoundSummaryJson      NVARCHAR(MAX)  NULL,
        StartedAt             DATETIMEOFFSET NULL,
        CreatedAt             DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),
        UpdatedAt             DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),

        CONSTRAINT CK_Rooms_MaxPlayers CHECK (MaxPlayers BETWEEN 2 AND 200),
        CONSTRAINT CK_Rooms_MaxWinners CHECK (MaxWinners BETWEEN 1 AND 200),
        CONSTRAINT CK_Rooms_Status     CHECK ([Status] IN (N'waiting', N'playing', N'finished'))
    );

    CREATE INDEX IX_Rooms_Public_CreatedAt
        ON dbo.Rooms (IsPublic, CreatedAt DESC)
        INCLUDE (Name, HostId, HostName, MaxPlayers, MaxWinners, [Status], CallSpeed, CallMode);
END
GO

-- 3. Bảng người chơi trong phòng (khóa chính kép RoomCode + UserId)
-- Khi Status != 'waiting', giữ nguyên bản ghi để người chơi bị thoát có thể quay lại đúng tờ vé & kết quả.
IF OBJECT_ID(N'dbo.RoomPlayers', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.RoomPlayers (
        RoomCode          NVARCHAR(10)   NOT NULL,
        UserId            NVARCHAR(64)   NOT NULL,
        DisplayName       NVARCHAR(40)   NOT NULL,
        AvatarId          NVARCHAR(40)   NOT NULL DEFAULT N'hat',
        IsHost            BIT            NOT NULL DEFAULT 0,
        IsReady           BIT            NOT NULL DEFAULT 1,
        IsEliminated      BIT            NOT NULL DEFAULT 0,
        MarkMode          NVARCHAR(16)   NOT NULL DEFAULT N'auto', -- 'auto' | 'manual'
        TicketId          NVARCHAR(64)   NULL,
        TicketSeed        INT            NULL,
        TicketGridJson    NVARCHAR(MAX)  NULL,
        TicketSignature   NVARCHAR(300)  NULL,
        MarkedNumbersJson NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        VirtualCoins      INT            NOT NULL DEFAULT 0,
        JoinedAt          DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),
        UpdatedAt         DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),

        CONSTRAINT PK_RoomPlayers PRIMARY KEY (RoomCode, UserId),
        CONSTRAINT FK_RoomPlayers_Rooms FOREIGN KEY (RoomCode)
            REFERENCES dbo.Rooms(Code) ON DELETE CASCADE
    );

    CREATE INDEX IX_RoomPlayers_UserId
        ON dbo.RoomPlayers (UserId);
END
GO

-- 4. Bảng lịch sử ván đấu đã kết thúc
IF OBJECT_ID(N'dbo.Matches', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Matches (
        MatchId            NVARCHAR(64)   NOT NULL PRIMARY KEY,
        RoomCode           NVARCHAR(10)   NOT NULL,
        RoomName           NVARCHAR(80)   NOT NULL,
        StartedAt          DATETIMEOFFSET NOT NULL,
        EndedAt            DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),
        TotalCalled        INT            NOT NULL DEFAULT 0,
        CalledNumbersJson  NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        WinnersJson        NVARCHAR(MAX)  NOT NULL DEFAULT N'[]',
        WinningTicketsJson NVARCHAR(MAX)  NOT NULL DEFAULT N'{}'
    );

    CREATE INDEX IX_Matches_EndedAt
        ON dbo.Matches (EndedAt DESC);
END
GO

-- 5. Bảng thống kê người tham gia từng ván (dùng cho Profile & Leaderboard)
IF OBJECT_ID(N'dbo.MatchParticipants', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.MatchParticipants (
        MatchId      NVARCHAR(64) NOT NULL,
        UserId       NVARCHAR(64) NOT NULL,
        DisplayName  NVARCHAR(40) NOT NULL,
        TicketsUsed  INT          NOT NULL DEFAULT 1,
        IsWinner     BIT          NOT NULL DEFAULT 0,
        CoinsEarned  INT          NOT NULL DEFAULT 0,

        CONSTRAINT PK_MatchParticipants PRIMARY KEY (MatchId, UserId),
        CONSTRAINT FK_MatchParticipants_Matches FOREIGN KEY (MatchId)
            REFERENCES dbo.Matches(MatchId) ON DELETE CASCADE
    );

    CREATE INDEX IX_MatchParticipants_UserId
        ON dbo.MatchParticipants (UserId, IsWinner);
END
GO

-- 6. Bảng báo cáo người chơi (Admin xử lý)
IF OBJECT_ID(N'dbo.PlayerReports', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.PlayerReports (
        Id           NVARCHAR(64)   NOT NULL PRIMARY KEY,
        ReporterId   NVARCHAR(64)   NOT NULL,
        TargetUserId NVARCHAR(64)   NOT NULL,
        RoomCode     NVARCHAR(10)   NULL,
        Reason       NVARCHAR(32)   NOT NULL, -- 'spam' | 'offensive_chat' | 'harassment' | 'cheating' | 'other'
        Note         NVARCHAR(500)  NOT NULL DEFAULT N'',
        [Status]     NVARCHAR(16)   NOT NULL DEFAULT N'Pending', -- 'Pending' | 'Resolved' | 'Dismissed'
        CreatedAt    DATETIMEOFFSET NOT NULL DEFAULT SYSDATETIMEOFFSET(),
        ResolvedAt   DATETIMEOFFSET NULL
    );

    CREATE INDEX IX_PlayerReports_Status_CreatedAt
        ON dbo.PlayerReports ([Status], CreatedAt DESC);
END
GO
