"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

/** Join class names; later Tailwind utilities override earlier conflicting ones. */
function cx(...classes: (string | false | null | undefined)[]) {
  return twMerge(classes.filter(Boolean).join(" "));
}
export { cx };

/* ── Surfaces ─────────────────────────────────────────────── */

export const cardClass = "rounded-[10px] border border-line bg-white shadow-card";

export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cx(cardClass, "p-5", className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cx("m-0 text-base font-bold", className)} {...props} />;
}

/** Black header row used by every data table in the design. */
export const tableHeadClass = "bg-ink text-xs font-bold tracking-[0.06em] text-gold-head";

export function Eyebrow({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("text-xs font-bold tracking-[0.08em] text-bronze", className)} {...props} />;
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <h1 className={cx("m-0 text-[26px] font-bold", eyebrow && "mt-0.5")}>{title}</h1>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function KpiCard({ label, value, testId, note }: { label: string; value: string; testId?: string; note?: string }) {
  return (
    <div className={cx(cardClass, "border-t-[3px] border-t-gold p-4")} data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        {note && <span className="text-[11px] text-muted">{note}</span>}
      </div>
      <div className="mt-1 font-mono text-[26px] font-medium">{value}</div>
    </div>
  );
}

/* ── Status badges ────────────────────────────────────────── */

export type Tone = "ok" | "warn" | "bad";

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-ok text-[#111111]",
  warn: "bg-warn text-warn-ink",
  bad: "bg-bad text-[#111111]",
};

export const STATUS_TONE: Record<string, Tone> = {
  Current: "ok",
  "Due soon": "warn",
  Overdue: "bad",
  "On track": "ok",
  "At risk": "warn",
  "Off track": "bad",
  Done: "ok",
  Active: "ok",
  "Notice soon": "warn",
  Expiring: "bad",
};

export function Badge({ children, tone, className, ...props }: ComponentProps<"span"> & { tone?: Tone }) {
  const t = tone ?? STATUS_TONE[String(children)] ?? "ok";
  return (
    <span
      className={cx("inline-block justify-self-start rounded-md px-2.5 py-1 text-xs font-bold whitespace-nowrap", TONE_CLASS[t], className)}
      {...props}
    >
      {children}
    </span>
  );
}

/** A status badge that cycles through `options` when clicked. */
export function StatusToggle<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly T[];
  onChange: (next: T) => void;
  label: string;
}) {
  const next = options[(options.indexOf(value) + 1) % options.length];
  return (
    <button
      type="button"
      onClick={() => onChange(next)}
      title={`Change to ${next}`}
      aria-label={`${label}: ${value}. Change to ${next}`}
      className={cx(
        "rounded-md px-2.5 py-1 text-xs font-bold whitespace-nowrap transition hover:ring-2 hover:ring-gold/60",
        TONE_CLASS[STATUS_TONE[value] ?? "ok"],
      )}
    >
      {value}
    </button>
  );
}

/* ── Buttons ──────────────────────────────────────────────── */

const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center rounded-lg px-[18px] text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze disabled:cursor-not-allowed disabled:opacity-60";

const BUTTON_VARIANT = {
  primary: "bg-bronze text-white hover:bg-[#755a0c]",
  secondary: "border border-field bg-white hover:bg-cream",
  outline: "min-h-10 border border-field px-3.5 text-[13px] hover:bg-cream",
  link: "min-h-0 px-0 text-[13px] text-bronze hover:underline",
} as const;

export type ButtonVariant = keyof typeof BUTTON_VARIANT;

export function Button({ variant = "secondary", className, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant }) {
  return <button type="button" className={cx(BUTTON_BASE, BUTTON_VARIANT[variant], className)} {...props} />;
}

export function ButtonLink({ variant = "secondary", className, ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={cx(BUTTON_BASE, BUTTON_VARIANT[variant], className)} {...props} />;
}

/* ── Filter chips (white select styled like the design's chips) ─ */

export function ChipSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <span className="relative inline-flex">
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={cx(
          "appearance-none rounded-lg border border-line bg-white pr-8 pl-3.5 text-sm font-medium hover:border-field focus-visible:outline-2 focus-visible:outline-bronze",
          size === "sm" ? "min-h-10" : "min-h-11 pl-4",
        )}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <svg aria-hidden viewBox="0 0 12 12" className="pointer-events-none absolute top-1/2 right-3 size-2.5 -translate-y-1/2 text-muted">
        <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/* ── Forms ────────────────────────────────────────────────── */

export const inputClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-field bg-white px-3 font-sans text-sm focus-visible:outline-2 focus-visible:outline-bronze";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-muted">
      {label}
      {children}
    </label>
  );
}

/* ── Modal ────────────────────────────────────────────────── */

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusable = panel?.querySelector<HTMLElement>("input, select, textarea, button:not([data-close])");
    (focusable ?? panel)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/50 p-4 pt-[10vh]" onMouseDown={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className={cx(cardClass, "flex w-full max-w-[520px] flex-col gap-4 p-6 outline-none")}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="m-0 text-lg font-bold">
            {title}
          </h2>
          <button
            type="button"
            data-close
            onClick={onClose}
            aria-label="Close"
            className="-mt-1 -mr-2 inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-cream"
          >
            <svg aria-hidden viewBox="0 0 12 12" className="size-3">
              <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
        {footer && <div className="flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}
