"use client";

import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { SparkleIcon } from "./assistant/icons";

// The chat runtime, markdown and highlighter load on first open, not on every page view.
const LeadershipAssistant = dynamic(() => import("./assistant/LeadershipAssistant").then((m) => m.LeadershipAssistant), { ssr: false });

/** Floating "Leadership Assistant" launcher, mounted once in the root layout (every route). */
export function AssistantBubble() {
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  function openPanel() {
    setEverOpened(true);
    setOpen(true);
  }
  const launcher = useRef<HTMLButtonElement>(null);

  const location = params.get("location") ?? undefined;

  const close = useCallback(() => {
    setOpen(false);
    // Focus returns to the launcher once the dialog is hidden.
    requestAnimationFrame(() => launcher.current?.focus());
  }, []);

  return (
    <>
      {everOpened && <LeadershipAssistant open={open} onClose={close} context={{ pathname, location }} />}
      <button
        ref={launcher}
        type="button"
        aria-label={open ? "Hide Leadership Assistant" : "Open Leadership Assistant"}
        title={open ? "Hide the chat (it stays as it is)" : "Open the Leadership Assistant"}
        aria-haspopup="dialog"
        aria-expanded={open}
        // A toggle: hiding keeps the conversation exactly as it was, across pages, until New chat.
        onClick={() => (open ? close() : openPanel())}
        data-testid="assistant-launcher"
        className="fixed right-(--fab-right) bottom-(--assistant-bottom) z-50 inline-flex size-14 items-center max-[847px]:size-12 justify-center rounded-full bg-ink text-gold-head shadow-raised transition-[translate,box-shadow] hover:shadow-float-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze motion-safe:hover:-translate-y-0.5 [&[aria-expanded=true]]:max-sm:hidden"
      >
        <SparkleIcon width={26} height={26} />
      </button>
    </>
  );
}
