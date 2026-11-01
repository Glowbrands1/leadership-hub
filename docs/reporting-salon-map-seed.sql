-- DRAFT salon map seed for the Reporting ingest. NOT a migration. NOT applied. Review first, then run by hand in the SQL editor
-- of the hub's Supabase project (after the reporting migrations are applied), as a person who can write to the `reporting` schema.
--
-- WHAT THIS IS: the exact-match table that decides which salon a report row belongs to. A row in a report whose salon is not in
-- here is rejected and listed ("Salons not shown: N (not in mapping)"); nothing is ever matched by guessing or similarity.
--
-- WHERE THE HUB CODES COME FROM: the hub's real Salon Details data is private and is not in this repository, so I could not read
-- the live names. The 15 codes below are the hub's own codes as they appear in the import tool (tools/salon-import/parse_sources.py),
-- matched to Sunny's names by the obvious place name. EVERY match is therefore "CHECK against the live salon.salons.name", and the
-- ones marked NEEDS CHECK are the ones where the place name alone is not enough. Run STEP 1 and compare by eye before STEP 2.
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
  ('0306', 'MO-WOR', 'JB and Associates', 'CHECK: MO Kansas City Wornall (import tool fragment "Wornall")'),
  ('0307', 'NE-GI',  'JB and Associates', 'CHECK: NE Grand Island ("Grand Island"). NOTE Buff City Soap also has a Grand Island store: not this row'),
  ('0309', 'NE-KEA', 'JB and Associates', 'CHECK: NE Kearney ("Kearney"). NOTE Buff City Soap also has a Kearney store: not this row'),
  ('0310', 'NE-L27', 'JB and Associates', 'NEEDS CHECK: NE Lincoln 27th Street (fragments "Lincoln 27" / "27th St"; one document is titled "3rd Lease Extension")'),
  ('0311', 'NE-LO',  'JB and Associates', 'CHECK: NE Lincoln O Street ("Lincoln O")'),
  ('0312', 'NE-LPL', 'JB and Associates', 'NEEDS CHECK: NE Lincoln Pine Lake (fragments "Lincoln Pine Lake" / "Lincoln 4.3")'),
  ('0313', 'NE-OM',  'JB and Associates', 'NEEDS CHECK: NE Omaha 132nd and Maple (fragments "Omaha Maple" / "Maple")'),
  ('0314', 'NE-OC',  'JB and Associates', 'NEEDS CHECK: NE Omaha 144th and Center (fragments "Omaha Center" / "Center" / "HarveyOaks": which Omaha store is "Center" must be confirmed)'),
  ('0394', 'MO-LIB', 'JB and Associates', 'CHECK: MO Kansas City Liberty ("Liberty")'),
  ('0410', 'NE-OP',  'JB and Associates', 'NEEDS CHECK: NE Omaha Pacific (fragments "Omaha Pacific" / "ShoppesatAk": confirm the Pacific store is the Shoppes at Aksarben one)'),
  ('0462', 'KS-MAN', 'JB and Associates', 'CHECK: KS Manhattan ("Manhattan")'),
  ('0463', 'KS-SHA', 'JB and Associates', 'NEEDS CHECK: KS Shawnee Mission Pkwy (fragment "Shawnee")'),
  ('0468', 'KS-LAW', 'JB and Associates', 'CHECK: KS Lawrence ("Lawrence"). Not KS Lawrenceburg'),
  ('0476', 'KS-OP',  'JB and Associates', 'CHECK: KS Overland Park ("Overland Park")'),
  ('0495', 'MO-STJ', 'JB and Associates', 'NEEDS CHECK: MO St Joseph (fragment "St. Joe")');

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
-- BUFF CITY SOAP (7 stores): NOT SEEDED. They need an answer first.
--   Stores (names as supplied): NE Grand Island, MO Lee's Summit, NE Omaha Dodge, SD Sioux Falls, NE Kearney, NE Bellevue, SD Dawley Farms.
--   Their Sunny salon numbers and company strings were not supplied: NEEDS INPUT (nothing is invented here). Two of them share a name with a
--   JB store (NE Grand Island, NE Kearney): that is safe, because aliases match on (company, store name) together, and Comp Report and Spa never use names.
--
--   THE PROBLEM: reporting.salon_map.salon_code is NOT NULL, UNIQUE and a foreign key to salon.salons(code), and the read functions
--   join salon.salons for the name. A store with no Salon Details row therefore cannot be mapped, and its figures would be rejected
--   as "not in mapping" for good.
--
--   OPTIONS (smallest first), for QA / Paulyne (D10) to choose; none is applied:
--   A. RECOMMENDED, smallest change: let the map hold a location that has no Salon Details row. In the (still draft) migrations:
--        1. drop the foreign key from salon_map.salon_code to salon.salons (salon_code stays unique text; the facts only reference salon_map);
--        2. add salon_map.display_name text not null (copy the Salon Details name for the 15, the store name for the rest);
--        3. the read functions use coalesce(salon.salons.name, salon_map.display_name) via a LEFT join.
--      The code for a store without Salon Details must be chosen by the person who owns locations (do not invent: for example
--      whatever key the Home locations work on branch claude/hub-home-locations settles on, so the two never disagree).
--   B. A proper `reporting.locations` table (key, name, company, optional salon_code) that both the map and the facts point at.
--      Cleaner long term, larger change (facts get a location key instead of a salon code). Worth it only if Home's 22 locations
--      already have such a table: then reuse it rather than adding a second one.
--   C. Rejected: adding pseudo-rows to salon.salons. That table is Salon Details' own; fake salons would appear on its pages.
--   Until one of these is chosen, Buff City Soap rows in the reports show as "not in mapping" (counted and listed, never lost).
-- ================================================================================================================================
