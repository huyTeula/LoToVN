using Microsoft.AspNetCore.SignalR;

namespace LoToPhoHoi.Api.Hubs;

public sealed class GameHub : Hub
{
    public static string GroupName(string roomCode) => $"room:{roomCode.Trim().ToUpperInvariant()}";

    public Task JoinRoomGroup(string roomCode)
    {
        if (string.IsNullOrWhiteSpace(roomCode)) return Task.CompletedTask;
        return Groups.AddToGroupAsync(Context.ConnectionId, GroupName(roomCode));
    }

    public Task LeaveRoomGroup(string roomCode)
    {
        if (string.IsNullOrWhiteSpace(roomCode)) return Task.CompletedTask;
        return Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(roomCode));
    }
}
