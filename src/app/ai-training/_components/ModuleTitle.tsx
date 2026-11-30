import { splitModuleTitle } from "@/lib/ai-training/markdown";

/** "Module 3: Claude at Work" as a "Module 3" pill and its name. Other titles render unchanged. */
export function ModuleTitle({ title }: { title: string }) {
  const split = splitModuleTitle(title);
  if (!split) return <span>{title}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="inline-flex items-center rounded-full bg-sunny px-2.5 py-0.5 text-xs font-bold text-bronze-deep ring-1 ring-gold/40">{split.label}</span>
      <span>{split.rest}</span>
    </span>
  );
}
