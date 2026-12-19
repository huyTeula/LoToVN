import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Crown, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useApp } from '../store/AppContext';

export interface RoomQrViewProps {
  roomCode: string;
  roomName: string;
  hostName: string;
  onClose: () => void;
}

/**
 * Màn hình hiển thị mã QR toàn màn hình tách biệt hoàn toàn với giao diện chính,
 * hiển thị QR to rõ kèm mã phòng và tên chủ phòng để tránh chia sẻ nhầm phòng.
 */
export function RoomQrView({
  roomCode,
  roomName,
  hostName,
  onClose,
}: RoomQrViewProps) {
  const { showToast } = useApp();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const normalizedCode = roomCode.trim().toUpperCase();
  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/rooms/${encodeURIComponent(normalizedCode)}`
      : `/rooms/${encodeURIComponent(normalizedCode)}`;

  useEffect(() => {
    let active = true;
    setQrError(null);
    QRCode.toDataURL(joinUrl, {
      width: 560,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#141110',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrError('Không tạo được mã QR. Vui lòng thử lại.');
      });
    return () => {
      active = false;
    };
  }, [joinUrl]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      showToast('Đã sao chép link mời tham gia phòng!', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(`Mã phòng: ${normalizedCode}`, 'info');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-qr-title"
      className="fixed inset-0 z-[120] bg-[#FBF7F0] dark:bg-[#141110] text-[#1F1916] dark:text-[#F5EFE6] flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto"
    >
      {/* Nút đóng góc trên bên phải */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng màn hình mã QR"
        className="fixed top-3 right-3 sm:top-5 sm:right-5 w-11 h-11 rounded-full bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center shadow-sm transition-colors"
      >
        <X className="w-5 h-5" />
      </button>

      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 shadow-lg p-5 sm:p-7 flex flex-col items-center text-center gap-4 sm:gap-5">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-widest text-red-700 dark:text-amber-400">
            Quét mã QR để vào phòng
          </p>
          <h1
            id="room-qr-title"
            className="font-display text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100 leading-snug break-words"
          >
            {roomName}
          </h1>
        </div>

        {/* Khung nền trắng tương phản cao để camera quét nhanh */}
        <div className="w-[min(74vw,300px)] sm:w-[320px] aspect-square rounded-2xl bg-white p-3 border-2 border-stone-200 shadow-inner flex items-center justify-center">
          {qrError ? (
            <p className="text-sm text-red-700 px-4">{qrError}</p>
          ) : qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`Mã QR tham gia phòng ${normalizedCode}`}
              className="w-full h-full object-contain select-none"
            />
          ) : (
            <div className="w-full h-full rounded-xl bg-stone-100 animate-pulse" />
          )}
        </div>

        {/* Thông tin đối chiếu phòng: Mã phòng & Chủ phòng */}
        <div className="w-full rounded-2xl bg-stone-100 dark:bg-stone-900/90 border border-stone-200/80 dark:border-stone-800 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-stone-500 dark:text-stone-400 font-medium">
              Mã phòng
            </span>
            <span className="font-mono text-2xl sm:text-3xl font-extrabold tracking-widest text-red-700 dark:text-amber-400 leading-none">
              {normalizedCode}
            </span>
          </div>
          <div className="h-px bg-stone-200 dark:bg-stone-800" />
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-stone-500 dark:text-stone-400 font-medium inline-flex items-center gap-1.5">
              <Crown className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span>Chủ phòng</span>
            </span>
            <span className="font-bold text-stone-900 dark:text-stone-100 truncate max-w-[60%]">
              {hostName}
            </span>
          </div>
        </div>

        {/* Hành động */}
        <div className="w-full grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[44px] px-4 rounded-xl border border-stone-300 dark:border-stone-700 text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Chép link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors"
          >
            <X className="w-4 h-4" />
            <span>Đóng</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface RoomQrOverlayProps extends RoomQrViewProps {
  open: boolean;
}

export function RoomQrOverlay({ open, ...props }: RoomQrOverlayProps) {
  if (!open || typeof document === 'undefined') return null;
  return createPortal(<RoomQrView {...props} />, document.body);
}
