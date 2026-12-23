import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { RoomQrView } from '../components/RoomQrView';
import { roomService } from '../services';

/**
 * Trang HTML riêng để hiển thị mã QR phòng (/rooms/:code/qr) không kèm header/footer.
 */
export function RoomQrPage() {
  const { code = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const normalizedCode = code.trim().toUpperCase();
  const [roomName, setRoomName] = useState(
    searchParams.get('name') || `Phòng ${normalizedCode}`
  );
  const [hostName, setHostName] = useState(searchParams.get('host') || 'Đang tải...');

  useEffect(() => {
    if (!normalizedCode) return;
    if (searchParams.get('name') && searchParams.get('host')) return;
    let active = true;
    roomService
      .getRoomSummary(normalizedCode)
      .then((meta) => {
        if (!active) return;
        setRoomName(meta.room.name);
        setHostName(meta.room.hostName);
      })
      .catch(() => {
        if (!active) return;
        setHostName((prev) => (prev === 'Đang tải...' ? 'Không xác định' : prev));
      });
    return () => {
      active = false;
    };
  }, [normalizedCode, searchParams]);

  const handleClose = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else if (normalizedCode) {
      navigate(`/rooms/${encodeURIComponent(normalizedCode)}`);
    } else {
      navigate('/');
    }
  };

  return (
    <RoomQrView
      roomCode={normalizedCode}
      roomName={roomName}
      hostName={hostName}
      onClose={handleClose}
    />
  );
}
