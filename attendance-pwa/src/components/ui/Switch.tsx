import { cn } from '@/utils';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}

export function Switch({ checked, onChange, ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-aos-navy',
        checked ? 'bg-aos-yellow' : 'bg-aos-circle',
      )}
    >
      <span
        className={cn(
          'inline-block h-6 w-6 rounded-full shadow-xs transition-transform',
          checked
            ? 'translate-x-5 bg-[#102442] dark:bg-[#000000]'
            : 'translate-x-0 bg-[#102442] dark:bg-[#8e8e93]',
        )}
      />
    </button>
  );
}
