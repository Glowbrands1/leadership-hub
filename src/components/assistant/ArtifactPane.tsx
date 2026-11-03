"use client";

import Markdown from "react-markdown";
import { useState } from "react";
import { artifactFilename } from "@/lib/assistant/citations";
import { cx } from "@/components/ui";
import type { ArtifactDoc } from "./artifact-context";
import { CheckIcon, ChevronIcon, CloseIcon, CopyIcon, DownloadIcon } from "./icons";
import { noImages, proseClass, remarkGfm } from "./Markdown";

const btn =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze";

/** Artifacts-lite: a side/expanded pane showing a long answer as a document. No code execution. */
export function ArtifactPane({ doc, onClose }: { doc: ArtifactDoc; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(doc.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([doc.markdown], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = artifactFilename(doc.title);
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-label={`Document: ${doc.title}`} data-testid="artifact-pane" className="flex min-h-0 min-w-0 flex-1 flex-col bg-white/45 max-sm:absolute max-sm:inset-0 max-sm:z-10 max-sm:bg-cream sm:border-l sm:border-white/70">
      <header className="flex items-center gap-1 border-b border-line/40 px-2 py-1.5">
        <button type="button" onClick={onClose} className={cx(btn, "sm:hidden")} aria-label="Back to chat">
          <ChevronIcon width={16} height={16} className="rotate-180" />
          Chat
        </button>
        <h3 className="m-0 min-w-0 flex-1 truncate px-2 text-sm font-bold">{doc.title}</h3>
        <button type="button" onClick={copy} className={btn}>
          {copied ? <CheckIcon width={16} height={16} /> : <CopyIcon width={16} height={16} />}
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </button>
        <button type="button" onClick={download} className={btn}>
          <DownloadIcon width={16} height={16} />
          <span className="max-sm:sr-only">Download .md</span>
        </button>
        <button type="button" onClick={onClose} aria-label="Close document" className={cx(btn, "max-sm:hidden px-2.5")}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 py-4">
        <div className={proseClass}>
          <Markdown remarkPlugins={[remarkGfm]} components={noImages}>{doc.markdown}</Markdown>
        </div>
      </div>
    </section>
  );
}
