import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--teal)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--teal)] text-white shadow-sm hover:brightness-110 active:scale-[0.99]",
        amber:
          "bg-[var(--amber)] text-[#14213D] shadow-sm hover:brightness-105 active:scale-[0.99]",
        navy:
          "bg-[#14213D] text-white dark:bg-slate-100 dark:text-[#14213D] hover:opacity-90",
        outline:
          "border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] hover:bg-[var(--teal-soft)]/50 hover:border-[var(--teal)]/40",
        ghost:
          "text-[var(--fg)] hover:bg-[var(--border)]/60",
        danger:
          "bg-[var(--red)] text-white hover:brightness-110",
      },
      size: {
        sm: "h-9 px-3.5 text-xs",
        md: "h-10 px-4.5 text-sm",
        lg: "h-12 px-6 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = "Button";
