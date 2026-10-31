#!/usr/bin/env node
// ASE-PLAY rebrand scanner. Finds old brand names and old domains anywhere in the project.
//   node tools/rebrand-scan.mjs            -> report only (changes nothing)
//   node tools/rebrand-scan.mjs --apply-docs -> also rewrites the brand/domain in *.md and *.txt files
//   node tools/rebrand-scan.mjs <folder>   -> scan another folder
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply-docs');
const root = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.wrangler', '.vite', 'coverage', '.next']);
const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.html', '.md', '.txt', '.json', '.svg', '.xml', '.webmanifest', '.yml', '.yaml', '.toml', '.env', '.example', '.sh']);
const OLD_DOMAINS = /ase[\s_-]*casino\.(?:fun|pages\.dev)|aseflipgame\.pages\.dev|ase-flip\.pages\.dev/gi;
const OLD_BRAND = /ase[\s_-]*casino/gi;
// Technical identifiers that are intentionally NOT renamed (renaming would break styles, saved data or imports).
const TECHNICAL = /className=|class=|\.asecasino[-_]|asecasino[-:_][a-z]|localStorage|sessionStorage|asecasinoPage|function\s+AseCasino|const\s+AseCasino|AseCasino(?:App|Lobby)\b|VITE_|import\s|from\s+['"]|--asecasino/i;

const hits = [];
const fileNameHits = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!IGNORE_DIRS.has(entry.name)) walk(path.join(dir, entry.name)); continue; }
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full);
    if (OLD_BRAND.test(entry.name)) fileNameHits.push(rel);
    OLD_BRAND.lastIndex = 0;
    const ext = path.extname(entry.name).toLowerCase();
    if (!TEXT_EXT.has(ext) && !entry.name.startsWith('.env')) continue;
    if (fs.statSync(full).size > 3_000_000) continue;
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      const domain = line.match(OLD_DOMAINS);
      const brand = line.match(OLD_BRAND);
      OLD_DOMAINS.lastIndex = 0; OLD_BRAND.lastIndex = 0;
      if (!domain && !brand) return;
      const kind = domain ? 'old-domain' : TECHNICAL.test(line) ? 'technical-id (keep)' : 'PLAYER-FACING (fix)';
      hits.push({ file: rel, line: i + 1, kind, text: line.trim().slice(0, 140) });
    });
  }
}
walk(root);

const byKind = {};
for (const h of hits) (byKind[h.kind] ||= []).push(h);
console.log(`\nASE-PLAY rebrand scan of ${root}\n`);
for (const kind of ['PLAYER-FACING (fix)', 'old-domain', 'technical-id (keep)']) {
  const list = byKind[kind] || [];
  console.log(`== ${kind}: ${list.length}`);
  for (const h of list) console.log(`  ${h.file}:${h.line}  ${h.text}`);
}
if (fileNameHits.length) {
  console.log(`\n== Files still named after the old brand: ${fileNameHits.length}`);
  for (const f of fileNameHits) console.log(`  ${f}`);
  console.log('  (rename or delete these once nothing references them)');
}

if (apply) {
  let changed = 0;
  for (const rel of new Set(hits.map((h) => h.file))) {
    if (!/\.(md|txt)$/i.test(rel)) continue;
    const full = path.join(root, rel);
    const before = fs.readFileSync(full, 'utf8');
    const after = before.replace(OLD_DOMAINS, 'ase-play.fun').replace(OLD_BRAND, 'ASE-PLAY');
    if (after !== before) { fs.writeFileSync(full, after); changed += 1; console.log(`  rewrote ${rel}`); }
  }
  console.log(`\nDocs updated: ${changed} file(s). Code files are never changed by this tool.`);
}
const needFix = (byKind['PLAYER-FACING (fix)'] || []).length + (byKind['old-domain'] || []).length;
console.log(needFix ? `\nResult: ${needFix} item(s) still need attention.` : '\nResult: no old player-facing branding or old domains found.');
process.exitCode = needFix ? 1 : 0;
