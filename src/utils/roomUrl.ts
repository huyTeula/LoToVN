/**
 * Tạo đường dẫn tham gia phòng tương thích với HashRouter và base path (ví dụ /LoToVN/ trên GitHub Pages).
 */
export function buildRoomJoinUrl(roomCode: string): string {
  const normalizedCode = roomCode.trim().toUpperCase();
  const routePath = `#/rooms/${encodeURIComponent(normalizedCode)}`;
  if (typeof window === 'undefined') {
    return routePath;
  }
  const pathname = window.location.pathname || '/';
  const basePath = pathname.endsWith('/index.html')
    ? pathname.slice(0, -'index.html'.length)
    : pathname.endsWith('/')
    ? pathname
    : `${pathname}/`;
  return `${window.location.origin}${basePath}${routePath}`;
}
