using System.Text.Json;
using Microsoft.Data.SqlClient;

namespace LoToPhoHoi.Api.Services;

public sealed class ApiException(int statusCode, string code, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public string Code { get; } = code;
}

public sealed class SqlDb(IConfiguration configuration)
{
    private readonly string _connectionString =
        configuration.GetConnectionString("DefaultConnection")
        ?? throw new InvalidOperationException(
            "Thiếu ConnectionStrings:DefaultConnection trong appsettings.json hoặc biến môi trường."
        );

    public static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<SqlConnection> OpenAsync(CancellationToken ct = default)
    {
        if (_connectionString.Contains("YOUR_SERVER", StringComparison.OrdinalIgnoreCase))
        {
            throw new ApiException(
                503,
                "DATABASE_NOT_CONFIGURED",
                "Chưa cấu hình chuỗi kết nối SQL Server trong backend-dotnet/appsettings.json."
            );
        }

        var conn = new SqlConnection(_connectionString);
        await conn.OpenAsync(ct);
        return conn;
    }

    public static string ToJson<T>(T value) => JsonSerializer.Serialize(value, JsonOptions);

    public static T FromJson<T>(string? json, T fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback;
        try
        {
            return JsonSerializer.Deserialize<T>(json, JsonOptions) ?? fallback;
        }
        catch
        {
            return fallback;
        }
    }
}
