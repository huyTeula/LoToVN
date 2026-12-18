import type { CallSpeed, CallMode } from '../types';

export function formatDateVi(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDateTimeVi(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatTimeShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function getSpeedLabel(speed: CallSpeed): string {
  switch (speed) {
    case 'slow':
      return 'Chậm (6s)';
    case 'medium':
      return 'Vừa (4s)';
    case 'fast':
      return 'Nhanh (2.5s)';
  }
}

export function getSpeedMs(speed: CallSpeed): number {
  switch (speed) {
    case 'slow':
      return 6000;
    case 'medium':
      return 4000;
    case 'fast':
      return 2500;
  }
}

export function getCallModeLabel(mode: CallMode): string {
  return mode === 'auto' ? 'Máy hô tự động' : 'Chủ phòng hô tay';
}
