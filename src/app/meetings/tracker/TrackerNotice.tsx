import { Card, Eyebrow } from "@/components/ui";

/** The tracker's heading with one plain message instead of the numbers (no access, not signed in, not loaded). */
export function TrackerNotice({ children }: { children: string }) {
  return (
    <>
      <header>
        <Eyebrow>TRACKER</Eyebrow>
        <h1 className="m-0 mt-0.5 text-[26px] font-bold">Quarterly Tracker</h1>
      </header>
      <Card>
        <p className="m-0 text-sm">{children}</p>
      </Card>
    </>
  );
}
