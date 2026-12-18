import type { ApiErrorPayload } from '../types';

export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';

export class ServiceError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = 'UNKNOWN_ERROR', status = 400) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.status = status;
  }
}

/**
 * Wrapper fetch dùng đường dẫn tương đối (/api/...) và cookie xác thực same-origin.
 * Không lưu token vào localStorage.
 */
export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    throw new ServiceError(
      'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng.',
      'NETWORK_ERROR',
      0
    );
  }

  if (!response.ok) {
    let payload: ApiErrorPayload | null = null;
    try {
      payload = (await response.json()) as ApiErrorPayload;
    } catch {
      payload = null;
    }
    throw new ServiceError(
      payload?.message || `Lỗi hệ thống (${response.status}).`,
      payload?.code || `HTTP_${response.status}`,
      response.status
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}
