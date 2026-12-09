import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/* No runtime dependencies: src/core imports only itself, src/react adds React and nothing else. */

const SRC = path.join(process.cwd(), "src");
const specifiers = (file: string) =>
  [...fs.readFileSync(file, "utf8").matchAll(/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*["']([^"']+)["']/g)].map((m) => m[1] ?? "");
const filesIn = (dir: string) => fs.readdirSync(path.join(SRC, dir)).map((f) => path.join(SRC, dir, f));

describe("dependency boundary", () => {
  it("core imports only its own files", () => {
    const found = filesIn("core").flatMap(specifiers);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((s) => !s.startsWith("./"))).toEqual([]);
  });

  it("the React layer imports only React and this package", () => {
    const found = filesIn("react").flatMap(specifiers);
    expect(found).toContain("react");
    expect(found.filter((s) => s !== "react" && !/^\.\.?\//.test(s))).toEqual([]);
  });
});
