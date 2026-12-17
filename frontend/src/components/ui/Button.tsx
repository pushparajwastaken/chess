import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { Spinner } from "./LoadingState";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium tracking-[0.01em] " +
  "transition-[background-color,color,border-color,transform,box-shadow] duration-150 ease-[var(--ease-out-soft)] " +
  "active:translate-y-px disabled:pointer-events-none disabled:opacity-40";

const variants: Record<Variant, string> = {
  primary:
    "bg-brass text-brass-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] hover:bg-brass-hover",
  secondary: "border border-line bg-raised text-fg hover:border-line-strong hover:bg-hover",
  ghost: "text-fg-muted hover:bg-raised hover:text-fg",
  danger: "border border-danger/40 bg-danger/10 text-danger hover:border-danger/70 hover:bg-danger/20",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-label",
  md: "h-11 px-4 text-label",
  lg: "h-14 px-7 text-base",
};

export function buttonClasses(variant: Variant = "secondary", size: Size = "md", extra = "") {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  className = "",
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner className="h-4 w-4" /> : icon}
      {children}
    </button>
  );
}

interface ButtonLinkProps extends ComponentProps<typeof Link> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
}

export function ButtonLink({ variant = "secondary", size = "md", icon, className = "", children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses(variant, size, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}

/** Square icon button with an accessible name and a native tooltip. */
export function IconButton({ label, children, className = "", type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-fg-muted transition-colors duration-150 " +
        "hover:bg-raised hover:text-fg active:translate-y-px disabled:pointer-events-none disabled:opacity-35 " +
        className
      }
      {...rest}
    >
      {children}
    </button>
  );
}
