"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Home only: a soft gold/cream spotlight behind the glass panels that follows the mouse with easing, plus a faint
 * cursor-following sheen on the glass card under the pointer. Positions are written to CSS variables once per animation
 * frame. The layer ignores the pointer, and nothing runs on touch devices or when the person prefers reduced motion.
 */
export function CursorGlow() {
  const pathname = usePathname();
  const layer = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = layer.current;
    if (!el || pathname !== "/") return;
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const root = document.documentElement;
    let tx = window.innerWidth * 0.6;
    let ty = window.innerHeight * 0.25;
    let x = tx;
    let y = ty;
    let frame = 0;
    let seen = false;

    const step = () => {
      frame = 0;
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      el.style.setProperty("--glow-x", `${x.toFixed(1)}px`);
      el.style.setProperty("--glow-y", `${y.toFixed(1)}px`);
      if (Math.abs(tx - x) > 0.3 || Math.abs(ty - y) > 0.3) frame = requestAnimationFrame(step);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      tx = e.clientX;
      ty = e.clientY;
      if (!seen) {
        seen = true;
        x = tx;
        y = ty;
        root.dataset.cursorGlow = "on";
      }
      if (!frame) frame = requestAnimationFrame(step);
      const card = (e.target as Element | null)?.closest?.<HTMLElement>(".glass");
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--sheen-x", `${(e.clientX - r.left).toFixed(0)}px`);
        card.style.setProperty("--sheen-y", `${(e.clientY - r.top).toFixed(0)}px`);
      }
    };
    const onLeave = () => {
      delete root.dataset.cursorGlow;
      seen = false;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      delete root.dataset.cursorGlow;
    };
  }, [pathname]);

  if (pathname !== "/") return null;
  return (
    <>
      {/* Large soft cream and gold shapes behind the frosted panels; they drift on their own, phones included. */}
      <div aria-hidden className="ambient-bg">
        <span className="b1" />
        <span className="b2" />
        <span className="b3" />
        <span className="b4" />
        <span className="b5" />
        <span className="b6" />
      </div>
      <div ref={layer} aria-hidden className="cursor-glow" />
    </>
  );
}
