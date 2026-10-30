"use client";

import { MotionConfig, motion } from "motion/react";
import type { ReactNode } from "react";

// The sign-in page's one entrance: the card rises, the tagline rule draws, the logos fade in.
// reducedMotion="user" drops the movement (transforms) for people who ask for less motion.
const EASE = [0.16, 1, 0.3, 1] as const;

export function LoginMotion({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

export function RiseIn({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.section
      className={className}
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
    >
      {children}
    </motion.section>
  );
}

export function DrawLine({ className }: { className?: string }) {
  return (
    <motion.span
      aria-hidden="true"
      className={className}
      style={{ originX: 0 }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 1.1, ease: EASE, delay: 0.35 }}
    />
  );
}

export function FadeIn({ children, className, delay = 0.6 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div className={className} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, ease: EASE, delay }}>
      {children}
    </motion.div>
  );
}
