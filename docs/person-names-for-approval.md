# Names to connect to accounts (for Paulyne to approve)

**Nothing here is applied.** This list says which name written in a meeting should reach which person's Hub account for
"a to-do was given to you" and "a rock was added or changed for you" notes. Mentions made with the @ picker do not need
this list. People you do not approve get no such notes (and no back-fill later).

It contains **names only**: no emails and no account ids (those are filled in from the database by the QA session
and checked by you before anything is applied).

How to read the last column:
- **exact match**: the full name in the meeting is the name we expect on the account. It is matched ignoring capital
  letters and extra spaces.
- **NEEDS CHECK**: a short name, a nickname, or a name with no surname. Someone must confirm which account it is.

| Name as written in meetings | Also written as | Proposed account display name | Meetings | Status |
| --- | --- | --- | --- | --- |
| Curt Bowen | Curt | Curt Bowen | all five | exact match |
| Marissa Lempka | Marissa | Marissa Lempka | all five | exact match |
| Madeline Patterson | Maddie | Madeline Patterson | all five | NEEDS CHECK (the meetings usually say "Maddie"; the account may say "Madeline") |
| DJ Wade | DJ | DJ Wade | STC DM, BCS DM | NEEDS CHECK (nickname-style first name; confirm the account's spelling) |
| Sarah Cotton | Sarah | Sarah Cotton | STC DM | exact match |
| Rachael Dugan | Rachael | Rachael Dugan | STC DM | exact match |
| Colene Schildt | Colene | Colene Schildt | STC DM, BCS DM | exact match |
| Cory Frasier | Cory | Cory Frasier | (listed as a name; not in a meeting roster today) | exact match |
| Amber Needham | Amber | Amber Needham | BCS DM | exact match |
| Caden | Caden | (surname unknown) | Maintenance | NEEDS CHECK (no surname in the meeting list) |
| Jon | Jon | (surname unknown) | Maintenance | NEEDS CHECK (no surname in the meeting list) |
| Crystal | Crystal | (surname unknown) | BCS DM | NEEDS CHECK (no surname in the meeting list) |

Notes
- "exact match" means the **meeting side** is a full name. Whether the account carries the same spelling is checked
  against the database before this is applied; any difference turns the row into NEEDS CHECK.
- A person who is a member of a meeting but has no account yet gets nothing, and nothing is back-filled later.
- "Company" (the owner of company-wide rocks) is not a person and is not mapped.
- Source of this list: the meeting member lists in `src/lib/meetings/config.ts` (MEMBERS and FULL_NAMES).
- When approved, the QA session adds one row per approved name to `app.person_names` (see `docs/person-names-mapping-draft.sql`).
