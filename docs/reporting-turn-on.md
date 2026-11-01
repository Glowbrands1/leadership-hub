# How you turn on Reporting (plain version)

**What you get.** You keep forwarding the report emails the way you do now. The Leadership Hub reads the attached reports by itself and
shows the numbers on a new **Reporting** tab: Comp Report, Sales Totals and Spa, with the date each report is "as of", and a list of any
salons it could not place. There is no dashboard yet; this is the overview. Ask Sunny is not touched and keeps working as before.

**Nothing is switched on yet.** All of this is prepared on a work branch. Until you do the steps below, the Hub does not read any email and
the Reporting tab does not exist.

## The steps, in order (about half a day of your time, spread over a few days)

1. **Tell Resend to notify the Hub too (10 minutes).** In the Resend website, add a second "webhook" for received email that points at the
   Hub, then send one test email. You should see both Ask Sunny and the Hub receive it. If the Hub does not, tell us: there is a fallback
   (forward to a second address).
2. **Say which salons there are.** Send the list: for each salon its Hub name, its Ask Sunny number, and which company it belongs to. A draft
   for the 15 Sun Tan City salons is ready for you to check (`docs/reporting-salon-map-seed.sql`). The 7 Buff City Soap stores need a decision
   first, because they are not in Salon Details (the same file explains the options).
3. **Approve the database changes.** A reviewer checks the database drafts and applies them to a practice copy first, then the real one.
4. **Enter the settings in Vercel.** A short list of settings, listed by name in `docs/reporting-go-live.md`. Passwords and secrets are typed in
   by you, directly into Vercel; nobody else sees them, and they are never written in a document or a chat. The three "who may send" settings
   are the sender addresses Ask Sunny already uses.
5. **Try it with made-up reports.** A small script sends test messages to the practice site and checks it answers correctly; then you email
   five invented report files through the normal forward. Nothing real is used.
6. **Let it run quietly for two to four weeks.** The Hub collects the reports but shows nothing. Each week compare the counts with Ask Sunny.
7. **Switch it on.** One setting, `REPORTING_SHOW`, set to `on`. The Reporting tab appears for administrators.

## If you want it off again

Set `REPORTING_SHOW` back to `off`: the tab disappears at once. To stop reading email altogether, switch off the Hub's webhook in Resend.
Nothing is deleted either way, and Ask Sunny is never affected.

## What you will notice

- **"Salons not shown: N (not in mapping)"** lists salons in a report that are not in the salon list yet. Add them and re-send; nothing is
  guessed.
- If a report's layout ever changes, the tab says the latest report was refused and keeps showing the previous one.
- The full "what can go wrong and what you will see" table is at the end of `docs/reporting-go-live.md`.
