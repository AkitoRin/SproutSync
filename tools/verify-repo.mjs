import { access, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const required = [
  ".editorconfig",
  ".gitattributes",
  ".gitignore",
  ".nvmrc",
  ".npmrc",
  "README.md",
  "CONTRIBUTING.md",
  "AGENTS.md",
  "package.json",
  "tsconfig.base.json",
  "firmware/README.md",
  "evidence/README.md"
];

for (const relative of required) await access(join(process.cwd(), relative));

const decisions = await readdir(join(process.cwd(), "docs", "decisions"));
if (!decisions.some((name) => name.startsWith("ADR-002-") && name.endsWith(".md"))) {
  throw new Error("ADR-002 is missing from docs/decisions");
}

const packageJson = JSON.parse(await readFile("package.json", "utf8"));
const expected = ["contract", "backend", "frontend"];
if (JSON.stringify(packageJson.workspaces) !== JSON.stringify(expected)) throw new Error("workspace baseline mismatch");
if (packageJson.engines?.node !== "24.11.0") throw new Error("Node engine must remain 24.11.0");
console.log("SproutSync repository hygiene verification passed.");
