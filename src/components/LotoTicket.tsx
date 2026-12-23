import { useState } from 'react';
import { checkRowWin, getNearWinRows } from '../game/rules';
import type { LotoTicket as LotoTicketType, MarkMode } from '../types';
import { cn } from '../utils/cn';

interface LotoTicketProps {
  ticket: LotoTicketType;
  index: number;
  calledNumbers: number[];
  markedNumbers: Set<number>;
  markMode: MarkMode;
  winningRows?: number[];
  interactive?: boolean;
  compact?: boolean;
  onManualMark?: (num: number) => void;
  onWrongTap?: (num: number) => void;
}

const TICKET_BAND_COLORS = [
  'bg-red-800 text-amber-50 dark:bg-red-900',
  'bg-emerald-800 text-amber-50 dark:bg-emerald-900',
  'bg-amber-700 text-amber-50 dark:bg-amber-800',
  'bg-sky-800 text-amber-50 dark:bg-sky-900',
  'bg-rose-800 text-amber-50 dark:bg-rose-900',
  'bg-teal-800 text-amber-50 dark:bg-teal-900',
];

export function LotoTicket({
  ticket,
  index,
  calledNumbers,
  markedNumbers,
  markMode,
  winningRows = [],
  interactive = true,
  compact = false,
  onManualMark,
  onWrongTap,
}: LotoTicketProps) {
  const [shakingNumber, setShakingNumber] = useState<number | null>(null);
  const calledSet = new Set(calledNumbers);

  const detectedWinningRows =
    winningRows.length > 0
      ? winningRows
      : checkRowWin(ticket, calledSet).winningRows;
  const nearWinRows = getNearWinRows(ticket, calledSet);
  const nearWinSet = new Set(nearWinRows);
  const winningSet = new Set(detectedWinningRows);

  const bandClass =
    TICKET_BAND_COLORS[index % TICKET_BAND_COLORS.length] ?? TICKET_BAND_COLORS[0]!;

  const handleCellClick = (num: number) => {
    if (!interactive || markMode !== 'manual') return;

    if (calledSet.has(num)) {
      onManualMark?.(num);
    } else {
      setShakingNumber(num);
      onWrongTap?.(num);
      window.setTimeout(() => {
        setShakingNumber((curr) => (curr === num ? null : curr));
      }, 360);
    }
  };

  return (
    <div
      className="rounded-xl overflow-hidden border-2 border-red-900/75 dark:border-amber-600/60 bg-[#FFFDF7] dark:bg-[#231D1A] shadow-sm select-none"
      aria-label={`Tờ Lô Tô số ${index + 1}`}
    >
      {/* Dải đầu tờ vé kiểu giấy in truyền thống */}
      <div
        className={cn(
          'px-2.5 sm:px-3 py-1 sm:py-1.5 flex items-center justify-between gap-2 text-[11px] sm:text-xs font-semibold',
          bandClass
        )}
      >
        <span className="font-display tracking-wide truncate">
          LÔ TÔ PHỐ HỘI · MẪU #{index + 1}
        </span>
        {detectedWinningRows.length > 0 ? (
          <span className="font-extrabold text-emerald-100 bg-emerald-600/90 px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap shadow-xs">
            ĐỦ 5 SỐ · KINH!
          </span>
        ) : nearWinRows.length > 0 ? (
          <span className="font-extrabold text-stone-950 bg-amber-300 px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap shadow-xs">
            Sắp kinh (4/5) · {nearWinRows.length} hàng
          </span>
        ) : (
          <span className="opacity-85 tabular-nums shrink-0">9×9</span>
        )}
      </div>

      {/* Lưới 9x9 nhỏ gọn, cân đối vừa trong 1 màn hình */}
      <div className={cn('space-y-0.5', compact ? 'p-1 sm:p-1.5' : 'p-1 sm:p-2')}>
        {ticket.grid.map((row, rowIdx) => {
          const isWinningRow = winningSet.has(rowIdx);
          const isNearRow = !isWinningRow && nearWinSet.has(rowIdx);

          return (
            <div
              key={rowIdx}
              data-row-status={isWinningRow ? 'win' : isNearRow ? 'near' : 'normal'}
              className={cn(
                'grid grid-cols-9 gap-0.5 sm:gap-1 rounded-md p-[2px] sm:p-0.5 transition-all',
                isWinningRow &&
                  'bg-emerald-200/95 dark:bg-emerald-900/75 ring-2 ring-emerald-600 dark:ring-emerald-400 shadow-xs',
                isNearRow &&
                  'bg-amber-200/90 dark:bg-amber-900/65 ring-2 ring-amber-500 dark:ring-amber-400 shadow-xs'
              )}
            >
              {row.map((cell, colIdx) => {
                if (cell === null) {
                  return (
                    <div
                      key={colIdx}
                      aria-hidden="true"
                      className={cn(
                        'rounded-[4px] border flex items-center justify-center',
                        isWinningRow
                          ? 'border-emerald-400/70 bg-emerald-100/70 dark:bg-emerald-950/50 dark:border-emerald-700/70'
                          : isNearRow
                          ? 'border-amber-400/70 bg-amber-100/70 dark:bg-amber-950/50 dark:border-amber-700/70'
                          : 'border-stone-200/70 dark:border-stone-700/60 bg-[#F3E8D6]/65 dark:bg-stone-800/70',
                        compact ? 'h-5 sm:h-8' : 'h-6 sm:h-9 md:h-10'
                      )}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-800/20 dark:text-amber-300/15"
                        fill="currentColor"
                      >
                        <path d="M12 3L14.5 9.5L21 12L14.5 14.5L12 21L9.5 14.5L3 12L9.5 9.5Z" />
                      </svg>
                    </div>
                  );
                }

                const isCalled = calledSet.has(cell);
                const isMarked =
                  markMode === 'auto' ? isCalled : markedNumbers.has(cell);
                const isWaitingNumber = isNearRow && !isCalled;
                const isJustShaking = shakingNumber === cell;

                return (
                  <button
                    key={colIdx}
                    type="button"
                    disabled={!interactive || markMode === 'auto'}
                    onClick={() => handleCellClick(cell)}
                    aria-label={`Số ${cell}${isMarked ? ', đã đánh dấu' : ''}${isWaitingNumber ? ', đang chờ số này để kinh' : ''}`}
                    aria-pressed={isMarked}
                    className={cn(
                      'relative rounded-[4px] border font-bold tabular-nums flex items-center justify-center transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600',
                      compact
                        ? 'h-5 sm:h-8 text-[10px] sm:text-sm'
                        : 'h-6 sm:h-9 md:h-10 text-[11px] sm:text-sm md:text-base',
                      isWinningRow
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/90 text-emerald-950 dark:text-emerald-100'
                        : isWaitingNumber
                        ? 'border-amber-600 dark:border-amber-300 bg-amber-50 dark:bg-amber-950/90 text-amber-950 dark:text-amber-100 ring-1 ring-amber-500/80'
                        : 'border-stone-300 dark:border-stone-700 bg-white dark:bg-[#2C2420] text-stone-900 dark:text-stone-100',
                      interactive &&
                        markMode === 'manual' &&
                        'cursor-pointer hover:bg-amber-50 dark:hover:bg-stone-700 active:scale-95',
                      (!interactive || markMode === 'auto') && 'cursor-default',
                      isJustShaking &&
                        'animate-cell-shake border-red-600 bg-red-50 dark:bg-red-950/70'
                    )}
                  >
                    <span
                      className={cn(
                        'relative z-10',
                        isWinningRow && 'text-emerald-900 dark:text-emerald-100 font-extrabold',
                        !isWinningRow && isMarked && 'text-red-900 dark:text-amber-200 font-extrabold'
                      )}
                    >
                      {cell}
                    </span>

                    {isMarked && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'animate-stamp-pop absolute inset-1 rounded-full border-2 pointer-events-none',
                          isWinningRow
                            ? 'bg-emerald-500/25 border-emerald-600 dark:border-emerald-400'
                            : 'bg-red-600/20 dark:bg-amber-400/25 border-red-700 dark:border-amber-400'
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
