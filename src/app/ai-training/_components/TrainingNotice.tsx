import { Card, PageHeader } from "@/components/ui";

export type Why = "forbidden" | "not-configured" | "unavailable";

/** One plain message instead of the training (no access, not signed in, not loaded). */
export function TrainingNotice({ why, title = "AI Training" }: { why: Why; title?: string }) {
  return (
    <>
      <PageHeader eyebrow="LEADERSHIP HUB" title={title} />
      <Card>
        <p className="m-0 text-sm">
          {why === "forbidden"
            ? title === "AI Training"
              ? "AI Training is for people signed in to the Leadership Hub. Ask a Leadership Hub admin if you need access."
              : "Managing AI Training is for its editors. Ask a Leadership Hub admin if you need to edit lessons or review submissions."
            : why === "not-configured"
              ? "Sign in to see AI Training. It loads from the Leadership Hub database, which is not connected in this environment."
              : "AI Training could not be loaded just now. If this is a new deployment, its database migration may not have been applied yet. Please try again in a minute."}
        </p>
      </Card>
    </>
  );
}
