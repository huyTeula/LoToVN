export function LogoMark({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Đèn lồng hội chợ cách điệu */}
      <line x1="32" y1="3" x2="32" y2="10" stroke="#D97706" strokeWidth="3" strokeLinecap="round" />
      <rect x="22" y="9" width="20" height="5" rx="2.5" fill="#B45309" />
      <rect x="11" y="14" width="42" height="36" rx="18" fill="#B91C1C" />
      <ellipse cx="32" cy="32" rx="13" ry="18" stroke="#FDE68A" strokeWidth="1.5" strokeOpacity="0.65" />
      <circle cx="32" cy="32" r="11.5" fill="#FFFBEB" stroke="#F59E0B" strokeWidth="2" />
      <text
        x="32"
        y="37"
        textAnchor="middle"
        fontFamily="Be Vietnam Pro, sans-serif"
        fontWeight="800"
        fontSize="13"
        fill="#991B1B"
      >
        88
      </text>
      <rect x="22" y="50" width="20" height="4.5" rx="2" fill="#B45309" />
      <line x1="27" y1="54.5" x2="25" y2="61" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="32" y1="54.5" x2="32" y2="62" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="37" y1="54.5" x2="39" y2="61" stroke="#D97706" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Minh họa lồng quay Lô Tô truyền thống bằng SVG thuần cho Hero trang chủ.
 */
export function LotoCageIllustration({ className = 'w-full max-w-sm' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 360 300"
      fill="none"
      className={className}
      role="img"
      aria-label="Minh họa lồng quay Lô Tô và tờ vé hội chợ"
    >
      {/* Tờ vé nền phía sau */}
      <g transform="translate(185 38) rotate(7)">
        <rect
          x="0"
          y="0"
          width="142"
          height="194"
          rx="10"
          fill="#FFFDF7"
          stroke="#991B1B"
          strokeWidth="3"
        />
        <rect x="10" y="12" width="122" height="22" rx="4" fill="#B91C1C" />
        <text
          x="71"
          y="27"
          textAnchor="middle"
          fill="#FFFBEB"
          fontSize="11"
          fontWeight="700"
          fontFamily="Be Vietnam Pro, sans-serif"
        >
          LÔ TÔ PHỐ HỘI
        </text>
        {/* Lưới mô phỏng */}
        {[0, 1, 2, 3, 4].map((r) =>
          [0, 1, 2, 3, 4].map((c) => {
            const x = 12 + c * 24;
            const y = 46 + r * 26;
            const isMarked = (r === 1 && (c === 0 || c === 2 || c === 4)) || (r === 3 && c === 1);
            const hasNum = (r + c) % 2 === 0 || isMarked;
            return (
              <g key={`${r}-${c}`}>
                <rect
                  x={x}
                  y={y}
                  width="22"
                  height="24"
                  rx="2"
                  fill={hasNum ? '#FFFFFF' : '#F5E6D3'}
                  stroke="#D6C7B2"
                  strokeWidth="1"
                />
                {hasNum && (
                  <text
                    x={x + 11}
                    y={y + 16}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#292524"
                  >
                    {c * 15 + r * 2 + 5}
                  </text>
                )}
                {isMarked && (
                  <circle
                    cx={x + 11}
                    cy={y + 12}
                    r="9"
                    fill="#DC2626"
                    fillOpacity="0.22"
                    stroke="#B91C1C"
                    strokeWidth="2"
                  />
                )}
              </g>
            );
          })
        )}
      </g>

      {/* Chân đế gỗ lồng quay */}
      <path
        d="M58 250 L84 166 L196 166 L222 250 Z"
        fill="none"
        stroke="#78350F"
        strokeWidth="7"
        strokeLinejoin="round"
      />
      <rect x="42" y="246" width="196" height="16" rx="6" fill="#92400E" />

      {/* Lồng tròn quay số */}
      <circle cx="140" cy="136" r="80" fill="#FEF3C7" fillOpacity="0.35" stroke="#B45309" strokeWidth="6" />
      <ellipse cx="140" cy="136" rx="78" ry="30" stroke="#D97706" strokeWidth="2.5" strokeDasharray="6 5" />
      <ellipse cx="140" cy="136" rx="32" ry="78" stroke="#D97706" strokeWidth="2.5" strokeDasharray="6 5" />
      <circle cx="140" cy="136" r="10" fill="#78350F" />

      {/* Các viên bi số bên trong */}
      <g>
        <circle cx="114" cy="166" r="16" fill="#DC2626" stroke="#FEF2F2" strokeWidth="2" />
        <text x="114" y="171" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">18</text>

        <circle cx="148" cy="176" r="16" fill="#D97706" stroke="#FFFBEB" strokeWidth="2" />
        <text x="148" y="181" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">68</text>

        <circle cx="174" cy="154" r="16" fill="#047857" stroke="#ECFDF5" strokeWidth="2" />
        <text x="174" y="159" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="800">09</text>
      </g>

      {/* Viên bi nổi bật vừa lăn ra ngoài */}
      <g transform="translate(232 214)">
        <circle cx="0" cy="0" r="28" fill="#FFFBEB" stroke="#B91C1C" strokeWidth="4" />
        <circle cx="0" cy="0" r="21" fill="none" stroke="#D97706" strokeWidth="1.5" strokeDasharray="4 3" />
        <text x="0" y="8" textAnchor="middle" fill="#991B1B" fontSize="22" fontWeight="800">
          88
        </text>
      </g>
    </svg>
  );
}
