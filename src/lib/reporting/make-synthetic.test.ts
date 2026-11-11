// Writes SYNTHETIC report files for a manual end-to-end test through Resend. Skipped unless SYNTHETIC_OUT names a folder:
//   SYNTHETIC_OUT=/some/new/folder npx vitest run src/lib/reporting/make-synthetic.test.ts
// Invented salons and figures only (see __fixtures__/README.md). Never put real salon data in these files.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCompWorkbook } from "./__fixtures__/comp-workbook";
import { buildRollingWorkbook, buildYtdWorkbook } from "./__fixtures__/comp-ytd-rolling-workbooks";
import { salesFixtureBytes } from "./__fixtures__/sales-totals-html";
import { buildSpaWorkbook } from "./__fixtures__/spa-workbook";

const out = process.env.SYNTHETIC_OUT;
describe.skipIf(!out)("synthetic report files", () => {
  it("writes one file per report", async () => {
    mkdirSync(out!, { recursive: true });
    writeFileSync(join(out!, "Comp Report SYNTHETIC mtd.xlsx"), await buildCompWorkbook());
    writeFileSync(join(out!, "Comp Report SYNTHETIC ytd.xlsx"), await buildYtdWorkbook());
    writeFileSync(join(out!, "Comp Report SYNTHETIC rolling.xlsx"), await buildRollingWorkbook());
    writeFileSync(join(out!, "Sales Totals SYNTHETIC.xls"), salesFixtureBytes());
    writeFileSync(join(out!, "Spa Sessions per Unique Tanner SYNTHETIC.xlsx"), await buildSpaWorkbook());
    expect(true).toBe(true);
  });
});
