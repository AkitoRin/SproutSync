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
// 团队与 CI 共用 .nvmrc 的精确版本；升级时不再维护脚本内的第二份版本号。
const nodeVersion = (await readFile(".nvmrc", "utf8")).trim();
if (!/^24\.\d+\.\d+$/.test(nodeVersion)) throw new Error(".nvmrc must pin an exact Node.js 24 LTS version");
if (packageJson.engines?.node !== nodeVersion) throw new Error("package.json Node engine must match .nvmrc");
const packageLock = JSON.parse(await readFile("package-lock.json", "utf8"));
const lockedEngines = packageLock.packages?.[""]?.engines;
if (lockedEngines?.node !== nodeVersion || lockedEngines?.npm !== packageJson.engines?.npm) {
  throw new Error("package-lock.json root engines must match package.json");
}
if (process.versions.node !== nodeVersion) {
  throw new Error(`Node.js ${nodeVersion} is required; running ${process.versions.node}`);
}

const rootEntries = await readdir(process.cwd());
const misplacedExports = rootEntries.filter((name) => /^tbl.+\.(?:manifest\.json|ndjson)$/i.test(name));
if (misplacedExports.length > 0) {
  throw new Error(
    `根目录发现外部表格临时导出文件：${misplacedExports.join(", ")}。请将它们放入 __AGENT/scratch/，不要留在项目根目录。`,
  );
}

console.log("SproutSync repository hygiene verification passed.");
