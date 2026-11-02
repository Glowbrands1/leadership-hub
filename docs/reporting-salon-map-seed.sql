-- DRAFT salon map seed for the Reporting ingest. NOT a migration. NOT applied. Review first, then run by hand in the SQL editor
-- of the hub's Supabase project (after the reporting migrations are applied), as a person who can write to the `reporting` schema.
--
-- APPROVED: the 15 Sun Tan City salons, with their Sunny numbers and hub codes below, were approved by Paulyne on 2026-11-02. The QA session
-- verified read-only that all 15 codes exist in salon.salons and that the names match Sunny's. STEP 1 below stays as a final read-only check
-- before the rows are loaded. (Approval covers these 15 rows only: not the sales aliases, which come from the first delivery's list.)
--
-- WHAT THIS IS: the exact-match table that decides which salon a report row belongs to. A row in a report whose salon is not in
-- here is rejected and listed ("Salons not shown: N (not in mapping)"); nothing is ever matched by guessing or similarity.
--
-- WHERE THE HUB CODES COME FROM: src/lib/data/company-locations.ts (the hub's Home list of 22 locations), where each Sun Tan City store
-- carries BOTH its Sunny store number and its Salon Details code (matched by name against the real Salon Details by whoever built that
-- list). All 15 number-to-code pairs below equal that file's pairs exactly, and the same pairs appear independently in the import tool
-- (tools/salon-import/parse_sources.py). The real Salon Details data itself is private and not in this repository, so STEP 1 (read-only)
-- is still the final check: every code must exist in salon.salons.
-- The Sunny numbers and names are as supplied by the QA session from Ask Sunny (read-only); company is Sunny's own string.

-- STEP 1 (read-only): the hub's salons. Compare with the table in STEP 2; every code below must appear here.
-- select code, name, state from salon.salons order by sort;

-- STEP 2: refuse to run if any code is missing from Salon Details (the foreign key would also refuse, but this names the code).
do $$
declare missing text;
begin
  select string_agg(v.code, ', ') into missing
  from (values ('MO-WOR'),('NE-GI'),('NE-KEA'),('NE-L27'),('NE-LO'),('NE-LPL'),('NE-OM'),('NE-OC'),('MO-LIB'),('NE-OP'),('KS-MAN'),('KS-SHA'),('KS-LAW'),('KS-OP'),('MO-STJ')) v(code)
  where not exists (select 1 from salon.salons s where s.code = v.code);
  if missing is not null then raise exception 'not in salon.salons: %', missing; end if;
end $$;

insert into reporting.salon_map (sunny_salon_number, salon_code, company, note) values
  -- number, hub code, company, note.            Sunny's store name in the comment.
  ('0306', 'MO-WOR', 'JB and Associates', 'MO Kansas City Wornall (import tool fragment "Wornall") (pair confirmed against company-locations.ts)'),
  ('0307', 'NE-GI',  'JB and Associates', 'NE Grand Island ("Grand Island"). NOTE Buff City Soap also has a Grand Island store: not this row (pair confirmed against company-locations.ts)'),
  ('0309', 'NE-KEA', 'JB and Associates', 'NE Kearney ("Kearney"). NOTE Buff City Soap also has a Kearney store: not this row (pair confirmed against company-locations.ts)'),
  ('0310', 'NE-L27', 'JB and Associates', 'NE Lincoln 27th Street (fragments "Lincoln 27" / "27th St"; one document is titled "3rd Lease Extension") (pair confirmed against company-locations.ts)'),
  ('0311', 'NE-LO',  'JB and Associates', 'NE Lincoln O Street ("Lincoln O") (pair confirmed against company-locations.ts)'),
  ('0312', 'NE-LPL', 'JB and Associates', 'NE Lincoln Pine Lake (fragments "Lincoln Pine Lake" / "Lincoln 4.3") (pair confirmed against company-locations.ts)'),
  ('0313', 'NE-OM',  'JB and Associates', 'NE Omaha 132nd and Maple (fragments "Omaha Maple" / "Maple") (pair confirmed against company-locations.ts)'),
  ('0314', 'NE-OC',  'JB and Associates', 'NE Omaha 144th and Center (fragments "Omaha Center" / "Center" / "HarveyOaks": which Omaha store is "Center" must be confirmed) (pair confirmed against company-locations.ts)'),
  ('0394', 'MO-LIB', 'JB and Associates', 'MO Kansas City Liberty ("Liberty") (pair confirmed against company-locations.ts)'),
  ('0410', 'NE-OP',  'JB and Associates', 'NE Omaha Pacific (fragments "Omaha Pacific" / "ShoppesatAk": confirm the Pacific store is the Shoppes at Aksarben one) (pair confirmed against company-locations.ts)'),
  ('0462', 'KS-MAN', 'JB and Associates', 'KS Manhattan ("Manhattan") (pair confirmed against company-locations.ts)'),
  ('0463', 'KS-SHA', 'JB and Associates', 'KS Shawnee Mission Pkwy (fragment "Shawnee") (pair confirmed against company-locations.ts)'),
  ('0468', 'KS-LAW', 'JB and Associates', 'KS Lawrence ("Lawrence"). Not KS Lawrenceburg (pair confirmed against company-locations.ts)'),
  ('0476', 'KS-OP',  'JB and Associates', 'KS Overland Park ("Overland Park") (pair confirmed against company-locations.ts)'),
  ('0495', 'MO-STJ', 'JB and Associates', 'MO St Joseph (fragment "St. Joe") (pair confirmed against company-locations.ts)');

-- STEP 3: aliases for the NAME-ONLY report (Sales Totals spells salons by name, never by number). NOT PRE-FILLED, on purpose.
-- An alias is keyed by (company, store name) because two companies can have a store with the same name (NE Grand Island, NE Kearney),
-- and a row only matches when BOTH are identical. The "company" here is the text the REPORT writes beside the store, and in Sales Totals
-- that column holds the STC group ("STC Consolidated" / "STC Franchisees" in Sunny's public test data), NOT necessarily the company in
-- salon_map. Which of the 15 is Consolidated and which is Franchisee, and what the Buff City stores show there, is not known from the
-- repository, and a guess here would attribute figures to the wrong salon.
-- So: after the first real Sales Totals delivery, the Reporting tab lists every salon it could not place as "<store> (<company>)",
-- exactly the pair to add. Review the list, then add the rows, for example (template, values shown are placeholders):
--   insert into reporting.salon_aliases (company, store_name, sunny_salon_number) values
--     ('<company text exactly as the report writes it>', '<store name exactly as the report writes it>', '0468');
-- Store names as supplied by Ask Sunny, for the reviewer's cross-check (confirmed spelling in Sunny's public test data: "KS Lawrence",
-- "MO Kansas City Liberty", "NE Omaha 144th and Center"; Sunny's own alias table is empty, so Sunny matches these names exactly):
--   0306 MO Kansas City Wornall; 0307 NE Grand Island; 0309 NE Kearney; 0310 NE Lincoln 27th Street; 0311 NE Lincoln O Street;
--   0312 NE Lincoln Pine Lake; 0313 NE Omaha 132nd and Maple; 0314 NE Omaha 144th and Center; 0394 MO Kansas City Liberty;
--   0410 NE Omaha Pacific; 0462 KS Manhattan; 0463 KS Shawnee Mission Pkwy; 0468 KS Lawrence; 0476 KS Overland Park; 0495 MO St Joseph.
-- Comp Report and Spa Engagement carry the Sunny salon NUMBER, so they need no alias at all: the map above is enough for them.

-- STEP 4 (read-only): what you now have.
-- select m.sunny_salon_number, m.salon_code, s.name as hub_name, m.company from reporting.salon_map m join salon.salons s on s.code = m.salon_code order by 1;

-- ================================================================================================================================
-- DECISION (Paulyne): the report emails come from Ask Sunny ONLY for now (Sun Tan City). Buff City Soap stays OUT of the reporting map: no rows,
-- no schema change. salon_map stays as drafted for the 15 Sun Tan City salons. The design stays open for a later Buff City / Bubbles source
-- (the proposal below is kept for that day, not for now).
-- BUFF CITY SOAP (7 stores): NOT SEEDED.
--   The hub's own list (src/lib/data/company-locations.ts) now has them, with ids and Woven numbers (Bubbles' numbers, NOT Sunny numbers):
--   bcs-grand-island (123), bcs-lees-summit (219), bcs-omaha-dodge (225), bcs-sioux-falls (264), bcs-kearney (66), bcs-bellevue (67),
--   bcs-dawley-farms (no Woven number). None has a Salon Details code.
--
--   TWO OPEN QUESTIONS (for Paulyne / QA; nothing is invented here):
--   1. WHICH report email carries Buff City figures? Comp Report, Sales Totals and Spa come from Sunny's world and carry Sunny store numbers
--      and company strings; the Woven numbers belong to Bubbles. If the Buff City stores never appear in those three reports, mapping them
--      changes nothing yet and only the location rows are needed. If they do appear, their Sunny numbers and exact company strings are needed.
--   2. THE KEY. reporting.salon_map.salon_code is NOT NULL, UNIQUE and a foreign key to salon.salons(code), and the facts reference it, so a
--      store with no Salon Details row cannot be stored. Now that Home's list exists, PROPOSAL (option B, reuse it; not applied, for review):
--        - the key of a reported location becomes the hub's location id from company-locations.ts (text such as 'stc-0468', 'bcs-kearney');
--        - reporting.salon_map gets location_id text not null unique; salon_code becomes nullable (still a foreign key when present);
--          company stays; the 15 Sun Tan City rows get location_id 'stc-<number>' (derivable, no new data);
--        - facts, aliases and the read functions use location_id instead of salon_code, and the read functions return the id so Home can
--          key its rows by it directly (today Home maps salon_code to a location id through the same list: it works for the 15, not for BCS);
--        - the names shown come from the list itself, so the read functions no longer need to join salon.salons.
--      It is a contained change to the three draft migrations plus Home's mapping helper and tests; it is the cleaner long-term key
--      because the same ids already drive Home. Alternative A (smaller, but a second key to keep in step): drop the foreign key, add
--      display_name, keep salon_code as a text key. Rejected: fake rows in salon.salons (Salon Details' own table).
--   Until the key is decided, Buff City Soap rows in a report (if any) show as "not in mapping" (counted and listed, never lost).
-- ================================================================================================================================
