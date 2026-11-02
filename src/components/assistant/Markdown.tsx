"use client";

import { MarkdownTextPrimitive, type CodeHeaderProps } from "@assistant-ui/react-markdown";
import { makePrismLightSyntaxHighlighter } from "@assistant-ui/react-syntax-highlighter";
import { memo, useState } from "react";
import { PrismLight } from "react-syntax-highlighter";
import bash from "react-syntax-highlighter/dist/esm/languages/prism/bash";
import css from "react-syntax-highlighter/dist/esm/languages/prism/css";
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript";
import json from "react-syntax-highlighter/dist/esm/languages/prism/json";
import markdown from "react-syntax-highlighter/dist/esm/languages/prism/markdown";
import python from "react-syntax-highlighter/dist/esm/languages/prism/python";
import sql from "react-syntax-highlighter/dist/esm/languages/prism/sql";
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript";
import remarkGfm from "remark-gfm";
import { CheckIcon, CopyIcon } from "./icons";

// Prism "light" build: only the languages a leadership team is likely to paste.
for (const [name, grammar] of Object.entries({ bash, css, javascript, json, markdown, python, sql, typescript })) PrismLight.registerLanguage(name, grammar);

/** Brand-tinted token colors; every color clears 4.5:1 on the ink-on-cream code surface. */
const codeTheme: Record<string, React.CSSProperties> = {
  'code[class*="language-"]': { color: "#0a0a0a", background: "none", fontFamily: "var(--font-mono)", fontSize: "12.5px", lineHeight: 1.6 },
  'pre[class*="language-"]': { color: "#0a0a0a", background: "none", margin: 0 },
  comment: { color: "#5a5648", fontStyle: "italic" },
  punctuation: { color: "#3a362a" },
  property: { color: "#755a0c" },
  keyword: { color: "#755a0c", fontWeight: 600 },
  string: { color: "#2f4a1f" },
  number: { color: "#8a2f1c" },
  function: { color: "#1f3a5c" },
  boolean: { color: "#8a2f1c" },
  operator: { color: "#3a362a" },
};

const Highlighter = makePrismLightSyntaxHighlighter({ style: codeTheme, customStyle: { background: "transparent", padding: 0, margin: 0 }, codeTagProps: { style: { fontFamily: "var(--font-mono)" } } });

function CodeHeader({ language, code }: CodeHeaderProps) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  }
  return (
    <div className="flex items-center justify-between rounded-t-xl bg-ink px-3 py-1.5 text-xs text-gold-head">
      <span className="font-mono">{language || "text"}</span>
      <button type="button" onClick={copy} className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-gold-head">
        {copied ? <CheckIcon width={14} height={14} /> : <CopyIcon width={14} height={14} />}
        <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
      </button>
    </div>
  );
}

/** Typography for streamed answers. Scoped here so globals.css (locked tokens) stays untouched. */
export const proseClass = [
  "text-[15px] leading-relaxed break-words",
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
  "[&_p]:my-2.5 [&_ul]:my-2.5 [&_ol]:my-2.5 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_li]:my-1 [&_li]:pl-0.5",
  "[&_h1]:mt-5 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-bold [&_h3]:mt-4 [&_h3]:mb-1.5 [&_h3]:text-[15px] [&_h3]:font-bold",
  "[&_a]:font-semibold [&_a]:text-bronze-deep [&_a]:underline",
  "[&_blockquote]:my-3 [&_blockquote]:rounded-xl [&_blockquote]:bg-sunny/70 [&_blockquote]:px-3.5 [&_blockquote]:py-2",
  "[&_hr]:my-4 [&_hr]:border-line/60",
  "[&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-ink/8 [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-0.5 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[13px]",
  "[&_pre]:overflow-x-auto [&_pre]:rounded-b-xl [&_pre]:bg-white/70 [&_pre]:p-3 [&_pre]:ring-1 [&_pre]:ring-white/70",
  // Tables scroll inside their own wrapper so the panel never overflows horizontally.
  "[&_table]:my-3 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-separate [&_table]:border-spacing-0 [&_table]:text-sm",
  "[&_th]:whitespace-nowrap [&_th]:bg-ink [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-semibold [&_th]:tracking-wider [&_th]:text-gold-head [&_th]:uppercase",
  "[&_td]:min-w-[7.5rem] [&_td]:border-t [&_td]:border-line/50 [&_td]:bg-white/40 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_td]:tabular-nums",
].join(" ");

/**
 * Model output is untrusted (web pages can carry prompt injection). A markdown image would make the
 * browser request an attacker-chosen URL, which can leak report data in the query string, so images
 * are never rendered: they show as their alt text only.
 */
export const noImages = { img: ({ alt }: { alt?: string }) => (alt ? <span>{alt}</span> : null) };

function MarkdownImpl() {
  return (
    <MarkdownTextPrimitive
      remarkPlugins={[remarkGfm]}
      className={proseClass}
      components={{ SyntaxHighlighter: Highlighter, CodeHeader, ...noImages }}
    />
  );
}

export const MarkdownText = memo(MarkdownImpl);

/** Static markdown for the artifact pane (same renderer settings, no streaming primitive). */
export { remarkGfm };
