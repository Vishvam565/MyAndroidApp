import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cn } from '@/utils';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Readonly<Record<ButtonVariant, string>> = {
  primary:
    'bg-aos-yellow text-[#102442] shadow-[0_6px_18px_rgba(255,185,0,0.28)] hover:-translate-y-0.5 hover:bg-aos-yellow-hover active:translate-y-0 dark:text-[#000000] dark:shadow-[0_6px_20px_rgba(255,255,255,0.14)]',
  secondary:
    'border-2 border-aos-navy bg-transparent text-aos-navy hover:-translate-y-0.5 hover:bg-aos-surface active:translate-y-0 dark:border-[#3a3a3e] dark:hover:border-white',
  outline:
    'border border-aos-border bg-aos-surface text-aos-navy shadow-xs hover:-translate-y-0.5 hover:border-aos-yellow active:translate-y-0',
  ghost: 'bg-transparent text-aos-text hover:bg-aos-surface-soft active:bg-aos-circle',
  danger:
    'bg-red-600 text-white shadow-sm shadow-red-600/20 hover:-translate-y-0.5 hover:bg-red-700 active:translate-y-0',
};

const SIZE_CLASSES: Readonly<Record<'sm' | 'md' | 'lg', string>> = {
  sm: 'min-h-9 rounded-full px-3.5 py-1.5 text-xs',
  md: 'min-h-11 rounded-full px-5 py-2.5 text-sm',
  lg: 'min-h-12 rounded-full px-7 py-3 text-base',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex cursor-pointer items-center justify-center gap-2 font-extrabold transition-all duration-200 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-aos-navy disabled:pointer-events-none disabled:opacity-50',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
