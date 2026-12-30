import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SCAN_DIRS = ["src", "migrations", "public", "tests", "e2e", ".github"];
const SKIP_DIRS = new Set(["node_modules", "dist", ".wrangler", ".git", "playwright-report", "test-results"]);
const TEXT_EXTS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".sql", ".json", ".jsonc", ".yml", ".yaml", ".html", ".css", ".txt"]);

const SECRET_RULES = [
  { name: "Google API Key", regex: /AIza[0-9A-Za-z_-]{35}/g },
  { name: "Telegram Bot Token", regex: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/g },
  { name: "Hardcoded App PIN", regex: /\bDS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g },
  { name: "Private Key Block", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const SINK_RULES = [
  { name: "dangerouslySetInnerHTML", regex: /\bdangerouslySetInnerHTML\b/g },
  { name: "eval()", regex: /\beval\s*\(/g },
  { name: "new Function()", regex: /\bnew\s+Function\s*\(/g },
  { name: "Interpolated SQL in .prepare()", regex: /\.prepare\s*\(\s*`[^`]*\$\{/g },
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

const findings = [];
let scannedFiles = 0;

for (const relDir of SCAN_DIRS) {
  const files = walk(path.join(ROOT, relDir));
  for (const file of files) {
    scannedFiles++;
    const relPath = path.relative(ROOT, file).replace(/\\/g, "/");
    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      for (const rule of SECRET_RULES) {
        rule.regex.lastIndex = 0;
        if (rule.regex.test(line)) {
          findings.push(`${relPath}:${i + 1} [SECRET] ${rule.name}`);
        }
      }

      if (relPath.startsWith("src/")) {
        for (const rule of SINK_RULES) {
          rule.regex.lastIndex = 0;
          if (rule.regex.test(line)) {
            findings.push(`${relPath}:${i + 1} [SINK] ${rule.name}`);
          }
        }
      }
    }
  }
}

console.log(`security-check: scanned ${scannedFiles} files.`);

if (findings.length > 0) {
  console.error("security-check FAILED:");
  for (const f of findings) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}

console.log("security-check PASSED (0 secret leaks, 0 dangerous sinks).");
