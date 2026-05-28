#!/usr/bin/env node
// Marketplace validator / "run" driver for the sirius-fe-tnlm plugin marketplace.
//
// There is no app, server, or GUI here — this repo is a Claude Code plugin
// catalog. "Running" it means proving the catalog holds together: that
// .claude-plugin/marketplace.json parses, and that every plugin it lists
// resolves to real files on disk (plugin.json, and every referenced agent /
// skill / command path). This is the build/CI gate the repo otherwise lacks.
//
// Usage:
//   node driver.mjs              validate the whole marketplace (exit 1 on error)
//   node driver.mjs --plugin X   validate only plugin X
//   node driver.mjs --orphans    also warn about on-disk files not in the catalog
//   node driver.mjs --scripts    also syntax-check every bundled .mjs / .py
//   node driver.mjs --json       machine-readable summary on stdout
//
// Run from the repo root (the dir containing .claude-plugin/marketplace.json).

import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const opt = {
  plugin: null,
  orphans: args.includes("--orphans"),
  scripts: args.includes("--scripts"),
  json: args.includes("--json"),
};
const pIdx = args.indexOf("--plugin");
if (pIdx !== -1) opt.plugin = args[pIdx + 1];

// Repo root = nearest ancestor with .claude-plugin/marketplace.json.
function findRoot(start) {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, ".claude-plugin", "marketplace.json"))) return d;
    const parent = dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}

const ROOT = findRoot(process.cwd());
if (!ROOT) {
  console.error("✖ Could not find .claude-plugin/marketplace.json above CWD.");
  console.error("  Run this from inside the marketplace repo.");
  process.exit(2);
}

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// --- parse the catalog -------------------------------------------------------
const catalogPath = join(ROOT, ".claude-plugin", "marketplace.json");
let catalog;
try {
  catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
} catch (e) {
  console.error(`✖ marketplace.json is not valid JSON: ${e.message}`);
  process.exit(1);
}

if (!catalog.name) err("marketplace.json: missing top-level `name`");
if (!Array.isArray(catalog.plugins))
  err("marketplace.json: `plugins` is missing or not an array");

const plugins = Array.isArray(catalog.plugins) ? catalog.plugins : [];
const referenced = new Set(); // absolute paths the catalog claims exist

// --- per-plugin validation ---------------------------------------------------
function checkRef(pluginName, sourceDir, kind, relPath) {
  // marketplace paths are relative to the plugin source dir.
  const abs = join(sourceDir, relPath);
  referenced.add(abs);
  if (!existsSync(abs)) {
    err(`${pluginName}: ${kind} path not found → ${relPath}`);
    return;
  }
  if (kind === "skills") {
    // a skill is a directory with a SKILL.md
    if (statSync(abs).isDirectory()) {
      const sk = join(abs, "SKILL.md");
      referenced.add(sk);
      if (!existsSync(sk)) err(`${pluginName}: skill ${relPath} has no SKILL.md`);
    } else if (!abs.endsWith(".md")) {
      err(`${pluginName}: skill ${relPath} is neither a dir nor a .md file`);
    }
  }
}

let checked = 0;
for (const p of plugins) {
  if (opt.plugin && p.name !== opt.plugin) continue;
  checked++;
  if (!p.name) {
    err("a plugin entry has no `name`");
    continue;
  }
  if (!p.source) {
    err(`${p.name}: missing \`source\``);
    continue;
  }
  const sourceDir = join(ROOT, p.source);
  if (!existsSync(sourceDir)) {
    err(`${p.name}: source dir not found → ${p.source}`);
    continue;
  }

  // plugin.json must exist and parse
  const manifest = join(sourceDir, ".claude-plugin", "plugin.json");
  referenced.add(manifest);
  if (!existsSync(manifest)) {
    err(`${p.name}: missing .claude-plugin/plugin.json`);
  } else {
    try {
      const m = JSON.parse(readFileSync(manifest, "utf8"));
      for (const f of ["name", "description", "version"])
        if (!m[f]) err(`${p.name}: plugin.json missing \`${f}\``);
      if (m.name && m.name !== p.name)
        warn(`${p.name}: plugin.json name "${m.name}" ≠ catalog name "${p.name}"`);
    } catch (e) {
      err(`${p.name}: plugin.json invalid JSON → ${e.message}`);
    }
  }

  for (const a of p.agents || []) checkRef(p.name, sourceDir, "agents", a);
  for (const s of p.skills || []) checkRef(p.name, sourceDir, "skills", s);
  for (const c of p.commands || []) checkRef(p.name, sourceDir, "commands", c);
}

if (opt.plugin && checked === 0)
  err(`no plugin named "${opt.plugin}" in the catalog`);

// --- orphan scan (opt-in) ----------------------------------------------------
if (opt.orphans && !opt.plugin) {
  const exts = new Set([".md"]);
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "scripts" || e.name === ".claude-plugin") continue;
        walk(full);
      } else if (exts.has(full.slice(full.lastIndexOf(".")))) {
        const base = e.name.toLowerCase();
        if (base === "readme.md" || base === "skill.md") continue;
        // is this file under any referenced skill dir, or itself referenced?
        const covered =
          referenced.has(full) ||
          [...referenced].some((r) => full.startsWith(r + "/"));
        if (!covered) warn(`orphan: ${full.slice(ROOT.length + 1)} not in catalog`);
      }
    }
  };
  walk(join(ROOT, "plugins"));
}

// --- script syntax/compile smoke (opt-in) ------------------------------------
// The workflow plugins ship .mjs / .py helpers that only run with a target
// project's .claude/workflow/ workspace, so we can't execute them here. We can
// still prove they parse — the cheapest guard a repo with no CI can have.
if (opt.scripts && !opt.plugin) {
  const found = { mjs: [], py: [] };
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".mjs")) found.mjs.push(full);
      else if (e.name.endsWith(".py")) found.py.push(full);
    }
  };
  walk(join(ROOT, "plugins"));
  for (const f of found.mjs) {
    try {
      execFileSync("node", ["--check", f], { stdio: "pipe" });
    } catch (e) {
      err(`mjs syntax: ${f.slice(ROOT.length + 1)} → ${String(e.stderr || e).split("\n")[0]}`);
    }
  }
  for (const f of found.py) {
    try {
      execFileSync("python3", ["-m", "py_compile", f], { stdio: "pipe" });
    } catch (e) {
      err(`py compile: ${f.slice(ROOT.length + 1)} → ${String(e.stderr || e).split("\n")[0]}`);
    }
  }
  warn(`scripts checked: ${found.mjs.length} .mjs, ${found.py.length} .py`);
}

// --- report ------------------------------------------------------------------
if (opt.json) {
  console.log(
    JSON.stringify(
      { root: ROOT, pluginsChecked: checked, errors, warnings, ok: errors.length === 0 },
      null,
      2,
    ),
  );
} else {
  console.log(`marketplace: ${catalog.name || "(unnamed)"}`);
  console.log(`root:        ${ROOT}`);
  console.log(`plugins:     ${checked} checked${opt.plugin ? ` (--plugin ${opt.plugin})` : ""}`);
  console.log("");
  for (const w of warnings) console.log(`  ⚠ ${w}`);
  for (const e of errors) console.log(`  ✖ ${e}`);
  if (errors.length === 0) console.log(`✓ catalog is consistent (${warnings.length} warning(s))`);
  else console.log(`\n✖ ${errors.length} error(s), ${warnings.length} warning(s)`);
}

process.exit(errors.length === 0 ? 0 : 1);
