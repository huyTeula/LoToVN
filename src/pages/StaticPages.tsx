import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Send } from 'lucide-react';
import { useApp } from '../store/AppContext';

export function GuidePage() {
  return (
    <article className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-3 sm:py-10 flex-1 min-h-0 flex flex-col gap-3 sm:gap-6 overflow-hidden md:overflow-visible">
      <header className="shrink-0 space-y-1 sm:space-y-2 border-b border-stone-200 dark:border-stone-800 pb-2.5 sm:pb-5">
        <h1 className="font-display text-lg sm:text-3xl font-bold">Hướng dẫn chơi Lô Tô Phố Hội</h1>
        <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
          Dễ làm quen trong 1 phút, chơi vui cùng bạn bè trên điện thoại và máy tính.
        </p>
      </header>

      <section className="flex-1 min-h-0 overflow-y-auto md:overflow-visible pr-1 md:pr-0 space-y-3 sm:space-y-4 text-xs sm:text-base leading-relaxed text-stone-700 dark:text-stone-300">
        <div>
          <h2 className="font-bold text-sm sm:text-lg text-stone-900 dark:text-stone-100 mb-1">
            1. Vào phòng hoặc tạo phòng mới
          </h2>
          <p>
            Tại trang chủ, bạn có thể nhấn <strong>Chơi ngay</strong> để vào nhanh một phòng công khai đang chờ,
            nhập mã phòng của bạn bè, hoặc tự tạo phòng riêng với tốc độ hô số mong muốn.
          </p>
        </div>

        <div>
          <h2 className="font-bold text-sm sm:text-lg text-stone-900 dark:text-stone-100 mb-1">
            2. Nhận tờ Lô Tô tự động và chế độ đánh dấu
          </h2>
          <p>
            Ngay khi vào phòng, hệ thống sẽ <strong>tự động cấp cho bạn 1 tờ Lô Tô riêng biệt</strong>{' '}
            (đảm bảo không trùng với người chơi khác trong phòng). Bạn có thể chọn chế độ{' '}
            <em>Tự động đánh dấu</em> (thư giãn) hoặc <em>Tự bấm thủ công</em> (tăng độ hồi hộp).
          </p>
        </div>

        <div>
          <h2 className="font-bold text-sm sm:text-lg text-stone-900 dark:text-stone-100 mb-1">
            3. Nghe hô số và bấm KINH!
          </h2>
          <p>
            Khi có ít nhất một hàng ngang trên tờ vé có đủ 5 số đã được hô, hàng đó sẽ sáng nổi bật.
            Hãy bấm nút <strong>KINH!</strong> thật nhanh để máy chủ xác nhận chiến thắng!
          </p>
        </div>
      </section>

      <div className="shrink-0 pt-1 sm:pt-2">
        <Link
          to="/"
          className="inline-flex items-center min-h-[38px] sm:min-h-[44px] px-4 sm:px-5 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-semibold"
        >
          Bắt đầu chơi ngay
        </Link>
      </div>
    </article>
  );
}

export function RulesPage() {
  return (
    <article className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-3 sm:py-10 flex-1 min-h-0 flex flex-col gap-3 sm:gap-6 overflow-hidden md:overflow-visible">
      <header className="shrink-0 space-y-1 sm:space-y-2 border-b border-stone-200 dark:border-stone-800 pb-2.5 sm:pb-5">
        <h1 className="font-display text-lg sm:text-3xl font-bold">Luật chơi Lô Tô truyền thống</h1>
        <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
          Áp dụng thống nhất cho tất cả các phòng tại Lô Tô Phố Hội.
        </p>
      </header>

      <ul className="flex-1 min-h-0 overflow-y-auto md:overflow-visible pr-1 md:pr-0 space-y-2 sm:space-y-3 text-xs sm:text-base leading-relaxed text-stone-700 dark:text-stone-300 list-disc pl-4 sm:pl-5">
        <li>Bộ số gồm 90 số từ <strong>1 đến 90</strong>; mỗi số chỉ được hô tối đa một lần trong một ván.</li>
        <li>Mỗi tờ Lô Tô gồm lưới <strong>9 hàng × 9 cột</strong>. Mỗi hàng có đúng 5 số và 4 ô trống.</li>
        <li>Dải số theo cột: Cột 1 (1–9), Cột 2 (10–19), ..., Cột 8 (70–79), Cột 9 (80–90), xếp tăng dần từ trên xuống.</li>
        <li>Người chơi thắng (<strong>KINH</strong>) khi có ít nhất 1 hàng ngang đủ cả 5 số đều đã được hô.</li>
        <li>Nếu nhiều người cùng báo KINH hợp lệ trong cùng lượt, tất cả đều được công nhận chiến thắng.</li>
        <li>Nếu báo KINH sai khi chưa đủ 5 số hàng ngang, người chơi có thể bị loại khỏi ván hiện tại tùy cấu hình phòng.</li>
        <li><strong>Giải trí thuần túy:</strong> Không sử dụng tiền thật, không nạp rút, xu ảo không có giá trị quy đổi.</li>
      </ul>
    </article>
  );
}

export function TermsPage() {
  return (
    <article className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-3 sm:py-10 flex-1 min-h-0 flex flex-col gap-3 sm:gap-5 overflow-hidden md:overflow-visible">
      <header className="shrink-0 space-y-1 sm:space-y-2 border-b border-stone-200 dark:border-stone-800 pb-2.5 sm:pb-5">
        <h1 className="font-display text-lg sm:text-3xl font-bold">Điều khoản sử dụng</h1>
        <p className="text-[11px] sm:text-xs font-medium text-amber-700 dark:text-amber-400">
          Ghi chú: Đây là văn bản nháp mẫu để chủ sở hữu website tự chỉnh sửa trước khi vận hành chính thức.
        </p>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible pr-1 md:pr-0 space-y-2.5 sm:space-y-4 text-xs sm:text-base leading-relaxed text-stone-700 dark:text-stone-300">
        <p>
          1. Lô Tô Phố Hội là nền tảng trò chơi giải trí trực tuyến hoàn toàn miễn phí, không tổ chức cá cược,
          không chấp nhận nạp tiền, rút tiền hay quy đổi phần thưởng thành tiền mặt hoặc hiện vật.
        </p>
        <p>
          2. Xu ảo trong trò chơi chỉ phục vụ mục đích thống kê điểm vui và xếp hạng giao lưu giữa người chơi.
        </p>
        <p>
          3. Người chơi cam kết ứng xử văn minh trong phòng chơi, không đặt tên hay thực hiện hành vi vi phạm pháp luật,
          quảng cáo cờ bạc hoặc quấy rối người khác. Tài khoản vi phạm có thể bị khóa bởi quản trị viên.
        </p>
      </div>
    </article>
  );
}

export function PrivacyPage() {
  return (
    <article className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-3 sm:py-10 flex-1 min-h-0 flex flex-col gap-3 sm:gap-5 overflow-hidden md:overflow-visible">
      <header className="shrink-0 space-y-1 sm:space-y-2 border-b border-stone-200 dark:border-stone-800 pb-2.5 sm:pb-5">
        <h1 className="font-display text-lg sm:text-3xl font-bold">Chính sách bảo mật</h1>
        <p className="text-[11px] sm:text-xs font-medium text-amber-700 dark:text-amber-400">
          Ghi chú: Đây là bản nháp mẫu để chủ sở hữu website cập nhật theo chính sách vận hành thực tế.
        </p>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible pr-1 md:pr-0 space-y-2.5 sm:space-y-4 text-xs sm:text-base leading-relaxed text-stone-700 dark:text-stone-300">
        <p>
          1. Chúng tôi chỉ thu thập thông tin tối thiểu phục vụ đăng nhập và lưu thành tích chơi game
          (email, tên hiển thị, lịch sử ván đấu).
        </p>
        <p>
          2. Phiên đăng nhập sử dụng cookie bảo mật cùng nguồn (same-origin) khi kết nối máy chủ,
          không lưu mã xác thực nhạy cảm vào bộ nhớ trình duyệt công khai.
        </p>
        <p>
          3. Nếu sử dụng chế độ Chơi khách, dữ liệu phiên chỉ mang tính tạm thời và không lưu hồ sơ lâu dài.
        </p>
      </div>
    </article>
  );
}

export function ContactPage() {
  const { showToast } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) {
      showToast('Vui lòng điền đầy đủ thông tin liên hệ.', 'warning');
      return;
    }
    showToast('Cảm ơn góp ý của bạn! Chúng tôi đã ghi nhận phản hồi.', 'success');
    setName('');
    setEmail('');
    setMessage('');
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-10 flex-1 min-h-0 flex flex-col justify-center gap-2.5 sm:gap-6 overflow-hidden md:overflow-visible">
      <header className="shrink-0 space-y-0.5 sm:space-y-2">
        <h1 className="font-display text-lg sm:text-3xl font-bold flex items-center gap-2">
          <Mail className="w-5 h-5 sm:w-7 sm:h-7 text-red-700 dark:text-amber-400 shrink-0" />
          <span>Liên hệ & Góp ý</span>
        </h1>
        <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
          Gửi phản hồi về câu vè lô tô, báo lỗi kỹ thuật hoặc đề xuất tính năng mới.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-3.5 sm:p-6 space-y-2.5 sm:space-y-4 shadow-sm"
      >
        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="contact-name" className="block text-xs sm:text-sm font-medium">
            Họ và tên
          </label>
          <input
            id="contact-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
          />
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="contact-email" className="block text-xs sm:text-sm font-medium">
            Email liên hệ
          </label>
          <input
            id="contact-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-9 sm:h-11 px-3 sm:px-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
          />
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          <label htmlFor="contact-msg" className="block text-xs sm:text-sm font-medium">
            Nội dung
          </label>
          <textarea
            id="contact-msg"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-2.5 sm:p-3.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs sm:text-sm"
          />
        </div>

        <button
          type="submit"
          className="min-h-[38px] sm:min-h-[44px] px-5 sm:px-6 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
        >
          <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          <span>Gửi phản hồi</span>
        </button>
      </form>
    </div>
  );
}
