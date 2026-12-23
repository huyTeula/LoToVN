import veData from '../data/ve.json';
import { cn } from '../utils/cn';

const VE_MAP = veData as Record<string, string>;

interface LotoBallProps {
  lastNumber: number | null;
  calledCount: number;
  totalNumbers?: number;
  emptyMessage?: string;
  compact?: boolean;
}

export function LotoBall({
  lastNumber,
  calledCount,
  totalNumbers = 90,
  emptyMessage,
  compact = false,
}: LotoBallProps) {
  const rhyme = lastNumber !== null ? VE_MAP[String(lastNumber)] : undefined;

  if (compact) {
    return (
      <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 px-2.5 sm:px-3.5 py-1.5 sm:py-2 shadow-sm flex items-center gap-2.5 sm:gap-3">
        <div
          key={lastNumber ?? 'waiting'}
          className={cn(
            'relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border-[2.5px] shrink-0 shadow-sm',
            lastNumber !== null
              ? 'bg-amber-50 dark:bg-amber-950/50 border-red-700 dark:border-amber-500 animate-ball-roll'
              : 'bg-stone-100 dark:bg-stone-800 border-stone-300 dark:border-stone-700'
          )}
          aria-live="polite"
          aria-label={
            lastNumber !== null ? `Số vừa được gọi là ${lastNumber}` : 'Chưa gọi số'
          }
        >
          <div className="absolute inset-1 rounded-full border border-dashed border-amber-500/60 pointer-events-none" />
          <span
            className={cn(
              'font-extrabold tabular-nums tracking-tight',
              lastNumber !== null
                ? 'text-base sm:text-lg text-red-800 dark:text-amber-300'
                : 'text-xs text-stone-400'
            )}
          >
            {lastNumber !== null ? String(lastNumber).padStart(2, '0') : '--'}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-stone-500 dark:text-stone-400">
            <span className="font-semibold text-stone-700 dark:text-stone-300">
              Số vừa được gọi
            </span>
            <span className="tabular-nums font-bold shrink-0">
              {calledCount}/{totalNumbers}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs font-medium text-stone-700 dark:text-stone-200 leading-snug truncate">
            {rhyme ?? emptyMessage ?? 'Đang chờ ván đấu bắt đầu quay số...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl sm:rounded-2xl bg-white dark:bg-[#1F1A18] border border-stone-200 dark:border-stone-800 p-2 sm:p-3 shadow-sm space-y-1 sm:space-y-2">
      <div className="flex items-center justify-between text-[10px] sm:text-xs text-stone-500 dark:text-stone-400">
        <span className="font-semibold text-stone-700 dark:text-stone-300">
          Số vừa được gọi
        </span>
        <span className="tabular-nums font-semibold">
          {calledCount}/{totalNumbers}
        </span>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div
          key={lastNumber ?? 'waiting'}
          className={cn(
            'relative w-10 h-10 sm:w-14 sm:h-14 rounded-full flex items-center justify-center border-[2.5px] sm:border-[3px] shrink-0 shadow-sm',
            lastNumber !== null
              ? 'bg-amber-50 dark:bg-amber-950/50 border-red-700 dark:border-amber-500 animate-ball-roll'
              : 'bg-stone-100 dark:bg-stone-800 border-stone-300 dark:border-stone-700'
          )}
          aria-live="polite"
          aria-label={
            lastNumber !== null ? `Số vừa được gọi là ${lastNumber}` : 'Chưa gọi số'
          }
        >
          <div className="absolute inset-1 rounded-full border border-dashed border-amber-500/60 pointer-events-none" />
          <span
            className={cn(
              'font-extrabold tabular-nums tracking-tight',
              lastNumber !== null
                ? 'text-base sm:text-xl text-red-800 dark:text-amber-300'
                : 'text-xs sm:text-sm text-stone-400'
            )}
          >
            {lastNumber !== null ? String(lastNumber).padStart(2, '0') : '--'}
          </span>
        </div>

        <p className="text-[11px] sm:text-xs font-medium text-stone-700 dark:text-stone-200 leading-snug line-clamp-2 sm:line-clamp-3">
          {rhyme ?? emptyMessage ?? 'Đang chờ ván đấu bắt đầu quay số...'}
        </p>
      </div>
    </div>
  );
}
