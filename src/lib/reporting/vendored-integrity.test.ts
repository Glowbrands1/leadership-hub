// The vendored copy must stay byte-for-byte what was pinned (VENDORED.md: no local patches).
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(process.cwd(), "src/lib/reporting/vendor");
const folder = readdirSync(ROOT).find((name) => name.startsWith("sunny@"))!;
const DIR = join(ROOT, folder);

function listTs(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listTs(dir, join(prefix, entry.name)) : entry.name.endsWith(".ts") ? [join(prefix, entry.name)] : [],
  );
}

describe("vendored Ask Sunny parsers", () => {
  const manifest = readFileSync(join(DIR, "VENDORED.sha256"), "utf8").trim().split("\n").map((line) => {
    const [hash, file] = line.split(/\s+/);
    return { hash, file: file.replace(/^\.\//, "") };
  });

  it("pins a commit and lists no local patches", () => {
    const doc = readFileSync(join(DIR, "VENDORED.md"), "utf8");
    expect(doc).toMatch(/9879bcd1b87f301a9354a4fddf9db566458e9a07/);
    expect(folder).toBe("sunny@9879bcd");
    expect(doc).toMatch(/Local patches \| \*\*None\.\*\*/);
  });

  it("every file matches its recorded hash, and no file is unrecorded", () => {
    for (const { hash, file } of manifest) {
      expect(createHash("sha256").update(readFileSync(join(DIR, file))).digest("hex"), file).toBe(hash);
    }
    expect(listTs(DIR).sort()).toEqual(manifest.map((m) => m.file).sort());
  });

  it("contains no server, database, network or secret access", () => {
    for (const { file } of manifest) {
      const code = readFileSync(join(DIR, file), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/server-only|supabase|process\.env|\bfetch\(|node:|child_process|from "(fs|net|http|https)"/);
    }
  });

  it("does not include the families that stay off (D2)", () => {
    expect(listTs(DIR).some((file) => /bed-usage|spa-wellness/.test(file))).toBe(false);
  });
});
