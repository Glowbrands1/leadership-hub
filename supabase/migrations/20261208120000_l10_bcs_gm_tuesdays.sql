-- The BCS GM L10 meets on Tuesdays, as it did in Bloom Growth (the owner, 18 Nov 2026: "as per bloom growth? yeah").
-- Its recent Bloom meetings were Tue 10 Nov, Tue 20 Oct (and Wed 28 Oct once). Display text only; the auto-save of an
-- unended meeting reads the minutes, which stay 60.
update l10.meetings set cadence = 'Tuesdays · 60 min' where key = 'bcs-gm' and cadence = 'Wednesdays · 60 min';
