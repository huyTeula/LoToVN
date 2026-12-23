import { cn } from '../utils/cn';

interface NumberBoardProps {
  calledNumbers: number[];
  lastNumber: number | null;
  canPickNumber?: boolean;
  pickingDisabled?: boolean;
  lockedHint?: string;
  size?: 'compact' | 'large';
  fillHeight?: boolean;
  onPickNumber?: (num: number) => void;
}

export function NumberBoard({
  calledNumbers,
  lastNumber,
  canPickNumber = false,
  pickingDisabled = false,
  lockedHint,
  size = 'compact',
  fillHeight = false,
  onPickNumber,
}: NumberBoardProps) {
  const calledSet = new Set(calledNumbers);
  const isLarge = size === 'large';

  return (
    <div
      className={cn(
        'rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 shadow-sm',
        fillHeight
          ? 'h-full min-h-0 flex flex-col p-2 sm:p-2.5 gap-1.5 sm:gap-2'
          : isLarge
          ? 'p-2 sm:p-4 space-y-1.5 sm:space-y-2.5'
          : 'p-2 sm:p-3 space-y-1.5 sm:space-y-2'
      )}
    >
      <div className="shrink-0 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
        <div className="min-w-0">
          <h3
            className={cn(
              'font-bold text-stone-700 dark:text-stone-200 leading-tight',
              isLarge ? 'text-xs sm:text-sm' : 'text-[11px] sm:text-xs'
            )}
          >
            {canPickNumber ? 'Bảng số 1–90 (Chủ phòng chọn)' : 'Lịch sử số đã gọi'}
          </h3>
          {canPickNumber && (
            <p
              className={cn(
                'leading-tight truncate',
                lockedHint
                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                  : 'text-stone-500 dark:text-stone-400',
                isLarge ? 'text-[10px] sm:text-[11px]' : 'text-[10px]'
              )}
            >
              {lockedHint ?? 'Nhấp số chưa gọi để hô; số đã chọn sẽ tự động khóa.'}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
          {fillHeight && calledNumbers.length > 0 && (
            <div className="hidden sm:flex items-center gap-1">
              {calledNumbers
                .slice(-6)
                .reverse()
                .map((num, idx) => (
                  <span
                    key={`${num}-${idx}`}
                    className={cn(
                      'inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold tabular-nums border',
                      idx === 0
                        ? 'bg-red-700 text-white border-red-800'
                        : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-700'
                    )}
                  >
                    {num}
                  </span>
                ))}
            </div>
          )}
          <span
            className={cn(
              'text-stone-500 dark:text-stone-400 tabular-nums shrink-0 font-semibold',
              isLarge ? 'text-xs sm:text-sm' : 'text-[11px]'
            )}
          >
            {calledNumbers.length}/90
          </span>
        </div>
      </div>

      {calledNumbers.length > 0 && (
        <div
          className={cn(
            'shrink-0 flex items-center gap-1 flex-wrap pb-1 border-b border-stone-100 dark:border-stone-800',
            fillHeight && 'sm:hidden'
          )}
        >
          {calledNumbers
            .slice(-6)
            .reverse()
            .map((num, idx) => (
              <span
                key={`${num}-${idx}`}
                className={cn(
                  'inline-flex items-center justify-center rounded-full font-bold tabular-nums border',
                  isLarge
                    ? 'w-5 h-5 sm:w-7 sm:h-7 text-[10px] sm:text-xs'
                    : 'w-5 h-5 sm:w-6 sm:h-6 text-[10px] sm:text-[11px]',
                  idx === 0
                    ? 'bg-red-700 text-white border-red-800'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-700'
                )}
              >
                {num}
              </span>
            ))}
        </div>
      )}

      <div
        className={cn(
          'grid grid-cols-10 min-w-0',
          fillHeight
            ? 'flex-1 min-h-0 grid-rows-9 gap-1 sm:gap-1.5'
            : isLarge
            ? 'gap-0.5 sm:gap-1.5'
            : 'gap-0.5'
        )}
      >
        {Array.from({ length: 90 }, (_, idx) => idx + 1).map((num) => {
          const isCalled = calledSet.has(num);
          const isLatest = lastNumber === num;

          if (canPickNumber) {
            return (
              <button
                key={num}
                type="button"
                disabled={isCalled || pickingDisabled}
                onClick={() => onPickNumber?.(num)}
                className={cn(
                  'min-w-0 flex items-center justify-center font-bold tabular-nums border transition-all',
                  fillHeight
                    ? 'h-full min-h-[26px] rounded sm:rounded-lg text-[11px] sm:text-sm md:text-base font-extrabold'
                    : isLarge
                    ? 'h-7 sm:h-10 md:h-11 rounded sm:rounded-lg text-[11px] sm:text-sm font-extrabold'
                    : 'h-6 sm:h-6 rounded-[3px] text-[10px]',
                  isLatest
                    ? 'bg-red-700 text-white border-red-800 ring-2 ring-amber-400 cursor-not-allowed opacity-90'
                    : isCalled
                    ? 'bg-amber-100/80 text-red-900/55 border-amber-300/70 dark:bg-amber-900/40 dark:text-amber-200/45 dark:border-amber-800/60 cursor-not-allowed line-through'
                    : pickingDisabled
                    ? 'bg-stone-100 text-stone-400 border-stone-200 dark:bg-stone-900/70 dark:text-stone-600 dark:border-stone-800 cursor-not-allowed opacity-60'
                    : 'bg-white text-stone-800 border-stone-300 hover:border-red-600 hover:bg-red-50 dark:bg-stone-900 dark:text-stone-100 dark:border-stone-700 dark:hover:border-amber-500 dark:hover:bg-stone-800 cursor-pointer active:scale-95'
                )}
                aria-label={`Số ${num}${
                  isCalled
                    ? ', đã chọn và khóa'
                    : pickingDisabled
                    ? ', đang khóa khi chọn ngẫu nhiên'
                    : ', nhấp để chọn gọi'
                }`}
              >
                {num}
              </button>
            );
          }

          return (
            <div
              key={num}
              className={cn(
                'min-w-0 flex items-center justify-center font-bold tabular-nums border transition-colors',
                isLarge
                  ? 'h-8 sm:h-10 rounded-md sm:rounded-lg text-xs sm:text-sm'
                  : 'h-5 sm:h-6 rounded-[3px] text-[9px] sm:text-[10px]',
                isLatest
                  ? 'bg-red-700 text-white border-red-800 ring-1 ring-amber-400'
                  : isCalled
                  ? 'bg-amber-100 text-red-900 border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700'
                  : 'bg-stone-50 text-stone-400 border-stone-200/60 dark:bg-stone-900/60 dark:text-stone-600 dark:border-stone-800'
              )}
              aria-label={`Số ${num}${isCalled ? ', đã gọi' : ''}`}
            >
              {num}
            </div>
          );
        })}
      </div>
    </div>
  );
}
