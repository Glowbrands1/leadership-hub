// The same in Ask Sunny and Ask Bubbles (their src/features/l10/lib/priority.ts): one numbering, one stored shape, in all three apps.
import { issueTerm } from "./doc";
import type { Issue } from "./types";

/*
 * Numbered priorities on the Bloom-style IDS page (Marissa's email after the first BCS DM L10, 17 Nov 2026): "Right
 * now when you select an issue it just highlights the circle next to it in red, it does not number them. It also
 * doesn't keep them in the order that you selected them. Can they actually number them 1,2,3 and keep them in the
 * order that you choose them?"
 *
 * The issue keeps `priority: true` (the Hub's "!" mark, so the Hub's own page still shows it) and gains
 * `priorityOrder`, the order it was picked in (the Hub keeps fields it does not know). The numbers shown are worked
 * out from that order, per list (short term / long-term), over the open issues only: solving or un-marking an issue
 * closes the gap, so the room always sees 1, 2, 3…
 */

/**
 * Only the top three at a time (the owner, 30 Nov 2026: "on the all L10 IDS section, please only allow the top 3
 * rankings at a time. we should not be able to number past 3. once those 3 topics are solved, we will re-rank the next
 * 3 topics"). Solving or clearing one frees its number, so the next topic can then be ranked.
 */
export const MAX_PRIORITIES = 3;

/** When it was picked; an issue marked before numbering existed (no order) counts as picked first. */
const orderOf = (i: Issue): number => (typeof i.priorityOrder === "number" && Number.isFinite(i.priorityOrder) ? i.priorityOrder : 0);

/** The number each open, marked issue shows (1, 2, 3…), in the order they were picked, per list. */
export function priorityNumbers(issues: readonly Issue[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const term of ["short", "long"] as const) {
    issues
      .map((issue, index) => ({ issue, index }))
      .filter(({ issue }) => issue.priority && !issue.resolved && issueTerm(issue) === term)
      .sort((a, b) => orderOf(a.issue) - orderOf(b.issue) || a.index - b.index)
      .forEach(({ issue }, n) => out.set(issue.id, n + 1));
  }
  return out;
}

/** Whether this open issue could be given the next number: it is not marked yet, and its list has fewer than three. */
export function canPrioritize(issues: readonly Issue[], id: string): boolean {
  const target = issues.find((i) => i.id === id);
  if (!target || target.resolved) return false;
  const term = issueTerm(target);
  return issues.filter((i) => i.priority && !i.resolved && issueTerm(i) === term).length < MAX_PRIORITIES;
}

/**
 * Marks an issue as the next priority, or clears it (the others keep their order; their numbers close the gap).
 * Marking a fourth open issue in the same list does nothing: clear or solve one of the three first.
 */
export function togglePriority(issues: readonly Issue[], id: string): Issue[] {
  const current = issues.find((i) => i.id === id);
  if (current && !current.priority && !canPrioritize(issues, id)) return [...issues];
  const next = Math.max(0, ...issues.map(orderOf)) + 1;
  return issues.map((i) => {
    if (i.id !== id) return i;
    if (i.priority) {
      const copy = { ...i } as Record<string, unknown>;
      delete copy.priority;
      delete copy.priorityOrder;
      return copy as Issue;
    }
    return { ...i, priority: true, priorityOrder: next };
  });
}

/** The list order: numbered issues first (1, 2, 3…), then the rest in the order given. */
export function byPriority(list: readonly Issue[], numbers: ReadonlyMap<string, number>): Issue[] {
  const rank = (i: Issue) => numbers.get(i.id) ?? Number.POSITIVE_INFINITY;
  return list
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => rank(a.issue) - rank(b.issue) || a.index - b.index)
    .map(({ issue }) => issue);
}
