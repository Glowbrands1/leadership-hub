"use client";

import { useEffect, useId, useRef, useState } from "react";
import { APP_LINKS, type AppLink } from "@/lib/app-links";
import { cx } from "./ui";

/**
 * "Switch app" menu at the very bottom of the sidebar: a button showing the current app that opens a short menu
 * (upward on a desktop sidebar, downward when the sidebar is the phone's top row). The current app is shown but is not a
 * link; the others are plain same-tab links. Keyboard: Enter/Space/ArrowUp/ArrowDown open it, arrows move, Home/End jump,
 * Escape closes and returns focus to the button, Tab or a click outside closes it.
 */
export function AppSwitchMenu({ links = APP_LINKS }: { links?: AppLink[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = links.find((l) => l.current) ?? links[0];

  const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);
  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const openAndFocus = (which: "first" | "last") => {
    setOpen(true);
    // The menu is rendered on the next frame; focus the first (or last) usable entry then.
    requestAnimationFrame(() => {
      const list = items();
      (which === "last" ? list.at(-1) : list[0])?.focus();
    });
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      list[(i + 1) % list.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      list[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      list.at(-1)?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={root} className="relative max-[847px]:basis-full">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Switch app — current: ${current.label}`}
        onClick={() => (open ? close(false) : openAndFocus("first"))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            openAndFocus("first");
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            openAndFocus("last");
          } else if (e.key === "Escape" && open) {
            close(false);
          }
        }}
        className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border border-white/70 bg-white/60 ring-1 ring-white/60 shadow-[inset_0_1px_0_rgb(255_255_255/0.9)] hover:bg-white/85 px-3.5 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
      >
        <span className="flex flex-col leading-tight">
          <span className="text-[11px] font-medium text-muted">Switch app</span>
          <span className="font-semibold">{current.label}</span>
        </span>
        <svg aria-hidden viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx("flex-none transition-transform", open && "rotate-180")}>
          <path d="m6 15 6-6 6 6" />
        </svg>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Switch app"
          onKeyDown={onMenuKey}
          className="glass absolute right-0 bottom-full left-0 z-30 mb-2 flex flex-col gap-0.5 rounded-2xl p-1.5 text-sm supports-[backdrop-filter]:bg-white/90 max-[847px]:top-full max-[847px]:bottom-auto max-[847px]:mt-2 max-[847px]:mb-0"
        >
          {links.map((app) =>
            app.current ? (
              <span key={app.id} role="menuitem" aria-disabled="true" aria-current="page" className="flex min-h-11 cursor-default items-center justify-between rounded-xl bg-ink/90 px-3 font-bold text-gold-head">
                {app.label}
                <span className="text-[11px] font-medium text-white/75">current</span>
              </span>
            ) : (
              <a key={app.id} role="menuitem" href={app.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-xl px-3 font-medium text-ink transition-colors hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-bronze">
                {app.label}
              </a>
            ),
          )}
        </div>
      )}
    </div>
  );
}
