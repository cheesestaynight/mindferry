'use strict';
// MindFerry two-way vault sync: vault markdown dir <-> export dir.
//
// The export dir is what export-vault.js writes (Library documents as
// Markdown); the vault dir is the human-edited Obsidian-style vault. This
// script reconciles the two trees file by file (*.md only, recursive)
// against a base-hash state file recording the sha256 each file had at
// the last successful sync, so "changed on one side" is distinguishable
// from "changed on both":
//
//   changed in vault only        -> copy vault -> export   (PUSH)
//   changed in export only       -> copy export -> vault   (PULL)
//   changed on both, same result -> adopt into base        (ADOPT)
//   changed on both, different   -> CONFLICT (see below)
//   deleted on one side, other
//     unchanged since base       -> delete the other side  (DELETE-*)
//   deleted on one side, other
//     changed since base         -> CONFLICT (see below)
//   new on one side (no base)    -> copy to the other side (PUSH/PULL)
//   gone from both               -> drop the base entry    (FORGET)
//
// Conflicts never overwrite anything: both originals stay exactly as they
// are, and each side receives the other side's version as a conflict copy
// named "<name>.conflict-YYYY-MM-DD.md" (for delete-vs-modify, the
// modified version lands as a conflict copy on the side that deleted it,
// without resurrecting the original name). If that conflict-copy name is
// taken by different content, "-2", "-3", ... is appended; if it already
// holds identical content it is left alone. Conflict copies themselves
// are never synced. The base entry for a conflicted file is left
// untouched, so the conflict is reported again on the next run until a
// human resolves it (make both sides identical, or delete one side and
// the conflict copies).
//
// The decision table mirrors vaultDecision/conflictCopyName in
// packages/api/src/hub/secondBrain.ts. It is reimplemented here rather
// than required from @librechat/api because this script also runs on the
// vault machine, where the built package may not exist; keep the two in
// sync. Deletion propagation only ever happens for files present in the
// base state, i.e. files a previous --apply proved were synced.
//
// Dry-run is the default: the plan is printed and nothing is written,
// including the state file. Pass --apply to execute.
//
// Usage:
//   node api/server/scripts/vault-sync.js --vault <dir> --export <dir>
//   node api/server/scripts/vault-sync.js --vault <dir> --export <dir> --apply
//   node api/server/scripts/vault-sync.js --vault <dir> --export <dir> --apply --state <file>
//
// --vault/--export fall back to MINDFERRY_VAULT_DIR / MINDFERRY_EXPORT_DIR.
// The state file defaults to <vault>/.mindferry-vault-sync.json.
// --now <ISO date> overrides the clock (conflict-copy dates); for tests.
//
// Exit codes: 0 clean, 3 conflicts need a human (other files still
// synced under --apply), 2 invalid arguments/directories, 1 fatal
// (including a corrupt state file, which refuses to sync rather than
// guessing a base).
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const STATE_VERSION = 1;
const DEFAULT_STATE_NAME = '.mindferry-vault-sync.json';
const CONFLICT_RE = /\.conflict-\d{4}-\d{2}-\d{2}(-\d+)?\.md$/i;

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** Mirror of conflictCopyName in packages/api/src/hub/secondBrain.ts. */
function conflictCopyName(relPath, at) {
  return relPath.replace(/(\.md)?$/i, '.conflict-' + at.toISOString().slice(0, 10) + '.md');
}

/**
 * Mirror of vaultDecision in packages/api/src/hub/secondBrain.ts, with
 * local = vault, remote = export: 'push' copies vault -> export, 'pull'
 * copies export -> vault.
 */
function vaultDecision(base, local, remote) {
  const lChanged =
    !base || local.hash !== base.hash || Boolean(local.deleted) !== Boolean(base.deleted);
  const rChanged =
    !base || remote.hash !== base.hash || Boolean(remote.deleted) !== Boolean(base.deleted);
  if (!lChanged && !rChanged) return 'none';
  if (lChanged && !rChanged) return local.deleted ? 'delete-remote' : 'push';
  if (!lChanged && rChanged) return remote.deleted ? 'delete-local' : 'pull';
  if (local.hash === remote.hash && Boolean(local.deleted) === Boolean(remote.deleted)) {
    return 'none';
  }
  return 'conflict';
}

function parseArgs(argv, env) {
  const args = {
    vault: (env && env.MINDFERRY_VAULT_DIR) || null,
    exportDir: (env && env.MINDFERRY_EXPORT_DIR) || null,
    state: null,
    apply: false,
    now: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--vault' && argv[i + 1]) {
      args.vault = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--export' && argv[i + 1]) {
      args.exportDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--state' && argv[i + 1]) {
      args.state = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--now' && argv[i + 1]) {
      args.now = new Date(argv[i + 1]);
      if (Number.isNaN(args.now.getTime())) return { error: '--now must be a valid date' };
      i += 1;
    } else if (argv[i] === '--apply') {
      args.apply = true;
    } else if (argv[i] === '--dry-run') {
      args.apply = false;
    } else {
      return { error: 'unknown or incomplete argument: ' + argv[i] };
    }
  }
  if (!args.vault) return { error: '--vault <dir> is required (or MINDFERRY_VAULT_DIR)' };
  if (!args.exportDir) return { error: '--export <dir> is required (or MINDFERRY_EXPORT_DIR)' };
  return args;
}

/**
 * Scans one tree. Returns { files, conflictFiles, skipped } where files
 * and conflictFiles are Maps of posix-style relative path -> { hash }.
 * Hidden entries (.obsidian, .git, the state file) and symlinks are
 * skipped, never followed; only *.md files participate.
 */
async function scanDir(root) {
  const files = new Map();
  const conflictFiles = new Map();
  let skipped = 0;
  async function walk(dir, relBase) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        skipped += 1;
        continue;
      }
      const rel = relBase ? relBase + '/' + entry.name : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        skipped += 1;
      } else if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        const hash = sha256Hex(await fsp.readFile(full));
        if (CONFLICT_RE.test(entry.name)) conflictFiles.set(rel, { hash });
        else files.set(rel, { hash });
      } else {
        skipped += 1;
      }
    }
  }
  await walk(root, '');
  return { files, conflictFiles, skipped };
}

/**
 * Pure sync plan over scanned trees and base state
 * (base: Map rel -> { hash }). Actions: none, adopt, push, pull,
 * conflict, delete-vault, delete-export, forget. Conflict actions carry
 * `missingSide` ('vault' | 'export' | null) for delete-vs-modify.
 */
function planSync(vaultFiles, exportFiles, base) {
  const rels = [...new Set([...vaultFiles.keys(), ...exportFiles.keys(), ...base.keys()])].sort();
  const actions = [];
  for (const rel of rels) {
    const vault = vaultFiles.get(rel);
    const exp = exportFiles.get(rel);
    const baseEntry = base.get(rel);
    if (vault && exp) {
      if (!baseEntry) {
        actions.push(
          vault.hash === exp.hash
            ? { rel, action: 'adopt', hash: vault.hash }
            : { rel, action: 'conflict', missingSide: null },
        );
        continue;
      }
      const decision = vaultDecision(baseEntry, vault, exp);
      if (decision === 'none') {
        actions.push(
          vault.hash === baseEntry.hash
            ? { rel, action: 'none', hash: vault.hash }
            : { rel, action: 'adopt', hash: vault.hash },
        );
      } else if (decision === 'conflict') {
        actions.push({ rel, action: 'conflict', missingSide: null });
      } else {
        actions.push({ rel, action: decision, hash: decision === 'push' ? vault.hash : exp.hash });
      }
    } else if (vault) {
      if (!baseEntry) actions.push({ rel, action: 'push', hash: vault.hash });
      else if (vault.hash === baseEntry.hash) actions.push({ rel, action: 'delete-vault' });
      else actions.push({ rel, action: 'conflict', missingSide: 'export' });
    } else if (exp) {
      if (!baseEntry) actions.push({ rel, action: 'pull', hash: exp.hash });
      else if (exp.hash === baseEntry.hash) actions.push({ rel, action: 'delete-export' });
      else actions.push({ rel, action: 'conflict', missingSide: 'vault' });
    } else {
      actions.push({ rel, action: 'forget' });
    }
  }
  return actions;
}

function fullPath(root, rel) {
  return path.join(root, ...rel.split('/'));
}

async function copyFileAtomic(fromRoot, toRoot, rel) {
  const target = fullPath(toRoot, rel);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const tmp = target + '.sync-tmp-' + process.pid;
  await fsp.copyFile(fullPath(fromRoot, rel), tmp);
  await fsp.rename(tmp, target);
}

async function deleteFile(root, rel) {
  const target = fullPath(root, rel);
  await fsp.unlink(target);
  // Prune directories left empty, up to (not including) the tree root.
  let dir = path.dirname(target);
  while (dir !== root && dir.startsWith(root + path.sep)) {
    try {
      await fsp.rmdir(dir);
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
}

/**
 * Writes `content` as a conflict copy of `rel` inside `root`, never
 * overwriting: reuses an existing copy with identical content, otherwise
 * takes the first free "-2", "-3", ... name. `known` is the scanned
 * conflict-file map for that tree, updated as copies are written.
 * Returns { rel: copyRel, wrote: boolean }.
 */
async function writeConflictCopy(root, known, rel, content, now, dryRun) {
  const hash = sha256Hex(content);
  const first = conflictCopyName(rel, now);
  const stem = first.replace(/\.md$/i, '');
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? first : stem + '-' + n + '.md';
    const existing = known.get(candidate);
    if (existing && existing.hash === hash) return { rel: candidate, wrote: false };
    if (!existing) {
      // Also guard against a non-conflict file squatting on the name.
      if (!fs.existsSync(fullPath(root, candidate))) {
        if (!dryRun) {
          const target = fullPath(root, candidate);
          await fsp.mkdir(path.dirname(target), { recursive: true });
          await fsp.writeFile(target, content, { flag: 'wx' });
        }
        known.set(candidate, { hash });
        return { rel: candidate, wrote: true };
      }
      known.set(candidate, { hash: sha256Hex(await fsp.readFile(fullPath(root, candidate))) });
    }
  }
}

/**
 * Executes (or, with dryRun, only describes) a plan. Returns
 * { lines, counts, nextBase } where nextBase is the base state to persist
 * after a real apply; conflicted files keep their previous base entry.
 */
async function applyPlan({
  vaultDir,
  exportDir,
  vaultScan,
  exportScan,
  base,
  actions,
  now,
  dryRun,
}) {
  const lines = [];
  const counts = {};
  const nextBase = new Map(base);
  const stamp = now.toISOString();
  for (const item of actions) {
    counts[item.action] = (counts[item.action] || 0) + 1;
    const { rel, action } = item;
    if (action === 'none') {
      continue;
    } else if (action === 'adopt') {
      lines.push('ADOPT ' + rel + ' (identical on both sides, recorded in base)');
      nextBase.set(rel, { hash: item.hash, updatedAt: stamp });
    } else if (action === 'forget') {
      lines.push('FORGET ' + rel + ' (gone from both sides)');
      nextBase.delete(rel);
    } else if (action === 'push' || action === 'pull') {
      const fromVault = action === 'push';
      lines.push(
        (fromVault ? 'PUSH ' : 'PULL ') +
          rel +
          (fromVault ? ' vault -> export' : ' export -> vault'),
      );
      if (!dryRun) {
        await copyFileAtomic(
          fromVault ? vaultDir : exportDir,
          fromVault ? exportDir : vaultDir,
          rel,
        );
      }
      nextBase.set(rel, { hash: item.hash, updatedAt: stamp });
    } else if (action === 'delete-vault' || action === 'delete-export') {
      const inVault = action === 'delete-vault';
      lines.push(
        'DELETE-' +
          (inVault ? 'VAULT ' : 'EXPORT ') +
          rel +
          ' (deleted on the other side, unchanged here)',
      );
      if (!dryRun) await deleteFile(inVault ? vaultDir : exportDir, rel);
      nextBase.delete(rel);
    } else if (action === 'conflict') {
      const notes = [];
      if (item.missingSide === null) {
        const vaultContent = await fsp.readFile(fullPath(vaultDir, rel));
        const exportContent = await fsp.readFile(fullPath(exportDir, rel));
        const inVault = await writeConflictCopy(
          vaultDir,
          vaultScan.conflictFiles,
          rel,
          exportContent,
          now,
          dryRun,
        );
        const inExport = await writeConflictCopy(
          exportDir,
          exportScan.conflictFiles,
          rel,
          vaultContent,
          now,
          dryRun,
        );
        notes.push(
          'export version kept as vault:' +
            inVault.rel +
            (inVault.wrote ? '' : ' (already present)'),
        );
        notes.push(
          'vault version kept as export:' +
            inExport.rel +
            (inExport.wrote ? '' : ' (already present)'),
        );
      } else {
        const presentInVault = item.missingSide === 'export';
        const content = await fsp.readFile(fullPath(presentInVault ? vaultDir : exportDir, rel));
        const copy = await writeConflictCopy(
          presentInVault ? exportDir : vaultDir,
          presentInVault ? exportScan.conflictFiles : vaultScan.conflictFiles,
          rel,
          content,
          now,
          dryRun,
        );
        notes.push(
          'deleted in ' +
            item.missingSide +
            ' but modified in ' +
            (presentInVault ? 'vault' : 'export') +
            '; modified version kept as ' +
            item.missingSide +
            ':' +
            copy.rel +
            (copy.wrote ? '' : ' (already present)'),
        );
      }
      lines.push('CONFLICT ' + rel + ' (' + notes.join('; ') + '; originals untouched)');
      // Base entry intentionally unchanged: unresolved until a human acts.
    }
  }
  return { lines, counts, nextBase };
}

async function loadState(statePath) {
  let raw;
  try {
    raw = await fsp.readFile(statePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return new Map();
    throw err;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('state file is not valid JSON, refusing to sync: ' + statePath);
  }
  if (
    !parsed ||
    parsed.version !== STATE_VERSION ||
    typeof parsed.files !== 'object' ||
    !parsed.files
  ) {
    throw new Error('state file has an unexpected shape, refusing to sync: ' + statePath);
  }
  const base = new Map();
  for (const [rel, entry] of Object.entries(parsed.files)) {
    if (!entry || typeof entry.hash !== 'string') {
      throw new Error(
        'state file entry for ' + rel + ' has no hash, refusing to sync: ' + statePath,
      );
    }
    base.set(rel, { hash: entry.hash, updatedAt: entry.updatedAt });
  }
  return base;
}

async function saveState(statePath, base, now) {
  const files = {};
  for (const rel of [...base.keys()].sort()) files[rel] = base.get(rel);
  const payload =
    JSON.stringify({ version: STATE_VERSION, updatedAt: now.toISOString(), files }, null, 2) +
    '\n';
  await fsp.mkdir(path.dirname(statePath), { recursive: true });
  const tmp = statePath + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, payload, 'utf8');
  await fsp.rename(tmp, statePath);
}

function isNested(parent, child) {
  return child === parent || child.startsWith(parent + path.sep);
}

async function run(args, log) {
  const vaultDir = path.resolve(args.vault);
  const exportDir = path.resolve(args.exportDir);
  for (const [label, dir] of [
    ['--vault', vaultDir],
    ['--export', exportDir],
  ]) {
    const stat = fs.existsSync(dir) ? fs.statSync(dir) : null;
    if (!stat || !stat.isDirectory()) {
      log.error('[vault-sync] ' + label + ' is not an existing directory: ' + dir);
      return 2;
    }
  }
  if (isNested(vaultDir, exportDir) || isNested(exportDir, vaultDir)) {
    log.error('[vault-sync] --vault and --export must be separate, non-nested directories');
    return 2;
  }
  const statePath = args.state ? path.resolve(args.state) : path.join(vaultDir, DEFAULT_STATE_NAME);
  if (/\.md$/i.test(statePath)) {
    log.error('[vault-sync] --state must not be a .md file (it would sync as a note)');
    return 2;
  }
  const now = args.now || new Date();
  const dryRun = !args.apply;
  const base = await loadState(statePath);
  const [vaultScan, exportScan] = [await scanDir(vaultDir), await scanDir(exportDir)];
  const actions = planSync(vaultScan.files, exportScan.files, base);
  const { lines, counts, nextBase } = await applyPlan({
    vaultDir,
    exportDir,
    vaultScan,
    exportScan,
    base,
    actions,
    now,
    dryRun,
  });
  log.log(
    '[vault-sync] ' +
      (dryRun ? 'dry-run (pass --apply to execute)' : 'apply') +
      ' vault=' +
      vaultDir +
      ' export=' +
      exportDir +
      ' state=' +
      statePath,
  );
  for (const line of lines) log.log('  ' + line);
  log.log(
    '[vault-sync] counts=' +
      JSON.stringify(counts) +
      ' skippedNonMarkdownOrHidden=' +
      (vaultScan.skipped + exportScan.skipped),
  );
  if (!dryRun) await saveState(statePath, nextBase, now);
  return counts.conflict ? 3 : 0;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), process.env);
  if (args.error) {
    console.error('[vault-sync] ' + args.error);
    process.exitCode = 2;
    return;
  }
  process.exitCode = await run(args, console);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[vault-sync] fatal: ' + (err && err.message));
    process.exitCode = 1;
  });
}

module.exports = {
  STATE_VERSION,
  DEFAULT_STATE_NAME,
  sha256Hex,
  conflictCopyName,
  vaultDecision,
  parseArgs,
  scanDir,
  planSync,
  applyPlan,
  loadState,
  saveState,
  run,
};
