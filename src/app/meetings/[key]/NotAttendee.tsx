import { Card } from "@/components/ui";
import { NOT_ATTENDEE } from "@/lib/meetings/access";

/**
 * A meeting this person may not open (not an attendee, not an admin): the owner's exact words, and nothing about the
 * meeting (src/lib/meetings/access.ts). The database already refused the read; this only says so.
 */
export function NotAttendee() {
  return (
    <Card role="alert" aria-label="Not an attendee">
      <p className="m-0 text-sm font-semibold">{NOT_ATTENDEE}</p>
    </Card>
  );
}
