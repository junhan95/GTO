"use client";

import { clsx } from "clsx";
import { ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "fold" | "call" | "raise";
  size?: "sm" | "md" | "lg" | "xl";
}

const variantClasses: Record<string, string> = {
  primary: "bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500",
  secondary: "bg-slate-700 hover:bg-slate-600 text-white border border-slate-600",
  ghost: "bg-transparent hover:bg-slate-700 text-slate-300 border border-slate-600",
  danger: "bg-red-700 hover:bg-red-600 text-white border border-red-600",
  fold: "bg-red-900/80 hover:bg-red-800 text-red-100 border border-red-700 hover:border-red-500",
  call: "bg-blue-900/80 hover:bg-blue-800 text-blue-100 border border-blue-700 hover:border-blue-500",
  raise: "bg-emerald-900/80 hover:bg-emerald-800 text-emerald-100 border border-emerald-700 hover:border-emerald-500",
};

const sizeClasses: Record<string, string> = {
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-base",
  lg: "px-6 py-3 text-lg",
  xl: "px-8 py-4 text-xl font-semibold",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", className, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={clsx(
          "rounded-lg font-medium transition-all duration-150 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer",
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
