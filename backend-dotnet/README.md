# Backend Dự Phòng — ASP.NET Core (.NET) + SQL Server + SignalR

Thư mục này là backend dự phòng **độc lập hoàn toàn** với frontend React/Firebase hiện tại, khớp với `API_CONTRACT.md` và sẵn sàng chạy khi bạn cần chuyển sang **SQL Server**.

## 1. Tạo bảng trong SQL Server
Mở **SQL Server Management Studio (SSMS)** hoặc **Azure Data Studio**, chọn database của bạn rồi chạy toàn bộ file:
```
backend-dotnet/schema.sql
```
Gồm 6 bảng: `Users`, `Rooms`, `RoomPlayers`, `Matches`, `MatchParticipants`, `PlayerReports`.

## 2. Dán chuỗi kết nối
Mở `backend-dotnet/appsettings.json` và thay chuỗi kết nối vào `ConnectionStrings:DefaultConnection`:
```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Server=YOUR_SERVER;Database=LoToPhoHoi;User Id=YOUR_USER;Password=YOUR_PASSWORD;TrustServerCertificate=True;Encrypt=True;"
  }
}
```
*(Hoặc đặt biến môi trường `ConnectionStrings__DefaultConnection` khi triển khai production — không nên commit mật khẩu thật lên git.)*

## 3. Chạy backend
```bash
cd backend-dotnet
dotnet restore
dotnet run
```
> Nếu máy bạn đang cài **.NET 8** hoặc **.NET 9**, chỉ cần đổi `<TargetFramework>net10.0</TargetFramework>` trong `LoToPhoHoi.Api.csproj` thành `net8.0` hoặc `net9.0`.

Kiểm tra kết nối DB nhanh bằng cách mở: `GET /api/health`.

## 4. Kết nối với frontend React khi chuyển sang dùng .NET
1. Chạy `npm run build` ở thư mục gốc với biến môi trường `VITE_USE_MOCK=false`.
2. Copy nội dung `dist/` vào `backend-dotnet/wwwroot/` để chạy **same-origin** (cookie xác thực + SignalR `/hubs/game` hoạt động trực tiếp).
3. Hoặc khi dev cục bộ, cấu hình Vite proxy `/api` và `/hubs` trỏ về cổng backend .NET.

## Các nghiệp vụ đã tích hợp sẵn
- Tạo phòng, khóa phòng khi `status != 'waiting'` (`ROOM_LOCKED` 403), người cũ bị thoát vẫn vào lại đúng vé & kết quả.
- Chủ phòng điều phối & hô số (không nhận tờ vé), kiểm tra quyền Host ở mọi thao tác.
- Chơi tiếp khi có người KINH cho đến khi đạt giới hạn `maxWinners` (xử lý transaction `UPDLOCK, ROWLOCK` chống race condition).
- Đổi tên an toàn: giữ nguyên `HostId` khi phòng chờ, chặn đổi tên khi ván đang chơi.
- PBKDF2 hash cho mật khẩu tài khoản & mật khẩu phòng; toàn bộ query SQL đều dùng tham số (`SqlParameter`).
