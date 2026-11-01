import type { OrgRole } from "@/lib/types";

/** One seat in the company tree, as Lovable's org chart page showed it. */
export interface OrgNode {
  id: string;
  title: string;
  name: string | null;
  responsibilities: string[];
  children: OrgNode[];
}

/**
 * Rebuilds the nested tree from the hub's seat list. The list is in chart order and each seat
 * carries its depth (level 1 = CEO), so a seat's parent is the nearest earlier seat one level up.
 * src/lib/data/org.ts holds the same 43 seats, in the same order, as Lovable's lib/org-chart.ts tree.
 */
export function buildOrgTree(roles: OrgRole[]): OrgNode | null {
  const stack: OrgNode[] = [];
  let root: OrgNode | null = null;
  for (const r of roles) {
    const node: OrgNode = { id: r.id, title: r.title, name: r.name, responsibilities: r.responsibilities ?? [], children: [] };
    while (stack.length >= r.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (!root) root = node;
    stack.push(node);
  }
  return root;
}

export const isOpenSeat = (n: Pick<OrgNode, "name">) => !n.name || n.name === "Open Seat";

export function initials(name: string | null): string {
  if (!name || name === "Open Seat") return "—";
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** Ids of every seat that has people under it (what "Expand all" opens). */
export function branchIds(node: OrgNode, acc: string[] = []): string[] {
  if (node.children.length > 0) {
    acc.push(node.id);
    node.children.forEach((c) => branchIds(c, acc));
  }
  return acc;
}

export function countSeats(node: OrgNode): { seats: number; open: number } {
  return node.children.reduce(
    (t, c) => {
      const k = countSeats(c);
      return { seats: t.seats + k.seats, open: t.open + k.open };
    },
    { seats: 1, open: isOpenSeat(node) ? 1 : 0 },
  );
}
