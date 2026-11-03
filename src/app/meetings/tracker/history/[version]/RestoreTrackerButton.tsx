"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Modal } from "@/components/ui";
import type { TrackerSave } from "@/lib/tracker/data.server";

/** Restore = save this old version on top of the current one. Nothing is deleted: the current version stays in History. */
export function RestoreTrackerButton({ version, currentVersion, restore }: { version: number; currentVersion: number; restore: (version: number, expectedVersion: number) => Promise<TrackerSave> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    const res = await restore(version, currentVersion);
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      router.push("/meetings/tracker");
      router.refresh();
    } else setError(res.kind === "stale" ? "Someone saved a newer version just now. Go back to History and try again." : res.message);
  }
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        Restore this version
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Restore version ${version}?`}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={go} disabled={busy}>
              {busy ? "Restoring…" : "Restore"}
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm">This saves version {version} as the newest version. The current version (version {currentVersion}) stays in History, so this can be undone.</p>
        {error && (
          <p role="alert" className="m-0 mt-2 text-sm font-semibold text-warn-ink">
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}
