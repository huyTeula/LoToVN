# Lô Tô Phố Hội — Frontend

Web game **Lô Tô Việt Nam online** nhiều người chơi, hoàn toàn miễn phí, giải trí thuần túy (không tiền thật, không nạp rút, không cá cược).

## 1. Công nghệ & Kiến trúc

- **Frontend Stack**: React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + React Router (`BrowserRouter`) + Lucide Icons + `@microsoft/signalr`.
- **Quản lý State**: Sử dụng **React Context (`client/src/store/AppContext.tsx`)** để quản lý tập trung phiên người dùng, chế độ sáng/tối, đa ngôn ngữ (`vi` / `en`), tùy chọn âm thanh/giọng đọc và thông báo toast — gọn nhẹ, không cần thêm thư viện ngoài.
- **Kiến trúc Service tách biệt**: Toàn bộ lời gọi API nằm trong `client/src/services/`, định nghĩa qua interface TypeScript với 2 bản cài đặt:
  - **Mock (`VITE_USE_MOCK=true`, mặc định)**: Lưu trạng thái bằng `localStorage`, có sẵn bot người chơi giả lập tự hô số, chọn tờ không trùng nhau và tự báo KINH để trải nghiệm đầy đủ ngay lập tức mà chưa cần backend.
  - **Real (`VITE_USE_MOCK=false`)**: Gọi REST tương đối `/api/...` (cookie `credentials: 'same-origin'`) và SignalR `/hubs/game` qua `client/src/services/gameHub.ts`.

## 2. Cấu trúc thư mục `/client/src`

- `components/`: Giao diện dùng chung (`Layout`, `LotoBall`, `LotoTicket`, `NumberBoard`, `RoomPlayersPanel`, `Avatar`, `Modals`).
- `data/`: `ve.json` (90 câu vè tự viết), `avatars.ts`, `i18n.ts` (`vi` mặc định + `en`).
- `game/`: `rules.ts` (hàm thuần `generateTicket`, `checkRowWin`, `getNearWinRows`) và `rules.test.ts`.
- `hooks/`: `useSound.ts` (âm thanh Web Audio API + đọc số tiếng Việt `vi-VN` qua Web Speech API).
- `pages/`: Trang chủ, Đăng nhập/Đăng ký/Chơi khách, Tạo phòng, Phòng chờ, Màn hình chơi, Hồ sơ, Bảng xếp hạng, Admin, và các trang tĩnh.
- `services/`: Lớp giao tiếp backend + mock engine.
- `store/`: `AppContext.tsx`.
- `types/`: Toàn bộ kiểu dữ liệu DTO TypeScript.
- `utils/`: Các hàm tiện ích định dạng ngày giờ, class CSS.

## 3. Hướng dẫn chạy & kiểm thử

### Cài đặt & chạy phát triển (Dev)

```bash
# Tại thư mục gốc (hoặc trong /client)
npm install
npm run dev
```

Ứng dụng chạy tại `http://localhost:3000`. Khi có backend ASP.NET Core chạy ở `http://localhost:5000`, `vite.config.ts` tự động proxy `/api` và `/hubs` (WebSocket).

### Chạy unit test luật Lô Tô

```bash
npm test
```

### Build sản phẩm

```bash
npm run build
```

Kết quả build xuất ra thư mục `../server/wwwroot` (theo cấu hình `client/vite.config.ts`).

## 4. Biến môi trường & Chuyển sang Backend thật

Xem mẫu ở `.env.example` / `client/.env.example`:

- `VITE_USE_MOCK="true"`: Chạy chế độ giả lập kèm Bot.
- `VITE_USE_MOCK="false"`: Kết nối trực tiếp tới backend ASP.NET Core (.NET 10) + SignalR theo đặc tả trong [`API_CONTRACT.md`](./API_CONTRACT.md).

## 5. Tài khoản mẫu ở chế độ Mock

Tại trang `/login`, có sẵn nút điền nhanh:
- **Người chơi**: `linh@lotophohoi.vn` / `123456`
- **Quản trị viên (Admin)**: `admin@lotophohoi.vn` / `123456`
- Hoặc chọn **Chơi khách** với tên tạm bất kỳ.
