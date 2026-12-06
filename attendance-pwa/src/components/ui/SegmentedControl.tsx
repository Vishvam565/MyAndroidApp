import { cn } from '@/utils';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex w-full rounded-full border border-aos-border bg-aos-surface-soft p-1',
        className,
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex-1 cursor-pointer rounded-full px-3 py-2 text-xs font-bold transition-all duration-200 active:scale-95',
              isSelected
                ? 'bg-aos-yellow text-[#102442] shadow-xs dark:text-[#000000]'
                : 'text-aos-muted hover:text-aos-navy',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
