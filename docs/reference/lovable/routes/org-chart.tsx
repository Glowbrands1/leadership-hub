import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useAuth } from "@/hooks/use-auth";
import { AuthCard } from "@/components/AuthCard";
import { ORG_CHART, type OrgNode } from "@/lib/org-chart";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ChevronDown, ChevronRight, Network } from "lucide-react";

export const Route = createFileRoute("/org-chart")({
  head: () => ({
    meta: [
      { title: "Org Chart · L10 Hub" },
      { name: "description", content: "JB Associates organizational chart — leadership only." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Org Chart · L10 Hub" },
      { property: "og:description", content: "JB Associates organizational chart." },
    ],
  }),
  component: OrgChartPage,
});

const ALLOWED = new Set(["Curt", "Marissa", "Maddie"]);

function initials(name?: string) {
  if (!name || name === "Open Seat") return "—";
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function TreeNode({
  node,
  depth = 0,
  path,
  expanded,
  toggle,
}: {
  node: OrgNode;
  depth?: number;
  path: string;
  expanded: Set<string>;
  toggle: (p: string) => void;
}) {
  const hasChildren = !!node.children && node.children.length > 0;
  const isOpen = expanded.has(path);
  const isOpenSeat = node.name === "Open Seat" || (!node.name && !hasChildren);

  return (
    <div className="select-none">
      <div
        className="group flex items-start gap-2 rounded-lg py-1.5 pr-3 hover:bg-secondary/50"
        style={{ paddingLeft: `${depth * 20 + 8}px` }}
      >
        <button
          type="button"
          onClick={() => hasChildren && toggle(path)}
          className={
            "mt-1 flex h-5 w-5 flex-none items-center justify-center rounded text-muted-foreground " +
            (hasChildren ? "hover:bg-secondary hover:text-foreground" : "opacity-0")
          }
          aria-label={isOpen ? "Collapse" : "Expand"}
        >
          {hasChildren && (isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />)}
        </button>

        <div
          className={
            "flex h-8 w-8 flex-none items-center justify-center rounded-full text-[11px] font-semibold " +
            (isOpenSeat
              ? "border border-dashed border-border bg-transparent text-muted-foreground"
              : depth === 0
                ? "bg-primary text-primary-foreground"
                : "bg-primary/15 text-primary")
          }
        >
          {initials(node.name)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span
              className={
                "text-sm font-semibold " + (isOpenSeat ? "italic text-muted-foreground" : "text-foreground")
              }
            >
              {node.name ?? node.title}
            </span>
            {node.name && (
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                {node.title}
              </span>
            )}
          </div>
          {node.responsibilities && node.responsibilities.length > 0 && isOpen && (
            <ul className="mt-1 grid grid-cols-1 gap-x-4 text-[11px] text-muted-foreground sm:grid-cols-2">
              {node.responsibilities.map((r, i) => (
                <li key={i} className="before:mr-1.5 before:text-primary/60 before:content-['•']">
                  {r}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {hasChildren && isOpen && (
        <div className="ml-[18px] border-l border-border/60">
          {node.children!.map((c, i) => (
            <TreeNode
              key={i}
              node={c}
              depth={depth + 1}
              path={`${path}.${i}`}
              expanded={expanded}
              toggle={toggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function collectPaths(node: OrgNode, path = "0", acc: string[] = []): string[] {
  if (node.children && node.children.length) {
    acc.push(path);
    node.children.forEach((c, i) => collectPaths(c, `${path}.${i}`, acc));
  }
  return acc;
}

function OrgChartPage() {
  const [user] = useCurrentUser();
  const { session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["0"]));

  useEffect(() => {
    if (!user) navigate({ to: "/" });
  }, [user, navigate]);

  if (authLoading) return null;
  if (!session) return <AuthCard />;
  if (!user) return null;

  if (!ALLOWED.has(user)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-[var(--shadow-soft)]">
          <h1 className="font-serif text-3xl text-foreground">Access restricted</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The org chart is limited to Curt, Marissa, and Maddie.
          </p>
          <Button className="mt-6" onClick={() => navigate({ to: "/" })}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
          </Button>
        </div>
      </div>
    );
  }

  const toggle = (p: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(p) ? next.delete(p) : next.add(p);
      return next;
    });

  const expandAll = () => setExpanded(new Set(collectPaths(ORG_CHART)));
  const collapseAll = () => setExpanded(new Set(["0"]));

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" asChild>
              <Link to="/">
                <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
              </Link>
            </Button>
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                JB Associates
              </div>
              <div className="flex items-center gap-2 font-serif text-2xl text-foreground">
                <Network className="h-5 w-5 text-primary" /> Org Chart
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={expandAll}>
              Expand all
            </Button>
            <Button variant="outline" size="sm" onClick={collapseAll}>
              Collapse all
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-soft)] sm:p-6">
          <TreeNode
            node={ORG_CHART}
            path="0"
            expanded={expanded}
            toggle={toggle}
          />
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Click the arrows to expand each branch. Expand a person to see their responsibilities.
        </p>
      </main>
    </div>
  );
}
