export interface AvatarPreset {
  id: string;
  label: string;
  bgLight: string;
  bgDark: string;
  accent: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: 'lantern', label: 'Đèn Lồng', bgLight: '#FEE2E2', bgDark: '#450A0A', accent: '#DC2626' },
  { id: 'apricot', label: 'Hoa Mai', bgLight: '#FEF3C7', bgDark: '#451A03', accent: '#D97706' },
  { id: 'peach', label: 'Hoa Đào', bgLight: '#FCE7F3', bgDark: '#500724', accent: '#DB2777' },
  { id: 'jade', label: 'Ngọc Bích', bgLight: '#D1FAE5', bgDark: '#064E3B', accent: '#059669' },
  { id: 'drum', label: 'Trống Hội', bgLight: '#FFEDD5', bgDark: '#431407', accent: '#EA580C' },
  { id: 'lion', label: 'Đầu Lân', bgLight: '#FEF2F2', bgDark: '#7F1D1D', accent: '#B91C1C' },
  { id: 'carp', label: 'Cá Chép', bgLight: '#E0F2FE', bgDark: '#0C4A6E', accent: '#0284C7' },
  { id: 'fan', label: 'Quạt Giấy', bgLight: '#F3E8FF', bgDark: '#3B0764', accent: '#9333EA' },
  { id: 'hat', label: 'Nón Lá', bgLight: '#ECFCCB', bgDark: '#1A2E05', accent: '#65A30D' },
  { id: 'moon', label: 'Trăng Rằm', bgLight: '#FEF9C3', bgDark: '#422006', accent: '#CA8A04' },
];

export function getAvatarPreset(id: string): AvatarPreset {
  return AVATAR_PRESETS.find((item) => item.id === id) ?? AVATAR_PRESETS[0]!;
}
