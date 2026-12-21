'use strict';

/**
 * Focused tests for api/server/scripts/vault-sync.js (two-way vault
 * sync). Runs against real temp directories: dry-run writes nothing,
 * --apply pushes/pulls/adopts and records base hashes, conflicts keep
 * both originals and drop .conflict-YYYY-MM-DD.md copies, deletions
 * propagate only against a proven base.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, planSync, run, sha256Hex } = require('../vault-sync');

const NOW = new Date('2026-12-20T03:17:00.000Z');

let root;
let vault;
let exportDir;
let lines;
const log = { log: (line) => lines.push(line), error: (line) => lines.push(line) };

async function write(dir, rel, content) {
  const full = path.join(dir, ...rel.split('/'));
  await fsp.mkdir(path.dirname(full), { recursive: true });
  await fsp.writeFile(full, content, 'utf8');
}
const read = (dir, rel) => fsp.readFile(path.join(dir, ...rel.split('/')), 'utf8');
const exists = (dir, rel) => fs.existsSync(path.join(dir, ...rel.split('/')));
const sync = (apply) => run({ vault, exportDir, state: null, apply, now: NOW }, log);

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'vault-sync-'));
  vault = path.join(root, 'vault');
  exportDir = path.join(root, 'export');
  await fsp.mkdir(vault);
  await fsp.mkdir(exportDir);
  lines = [];
});

afterEach(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

describe('vault-sync parseArgs', () => {
  it('is dry-run by default and requires both dirs', () => {
    expect(parseArgs([], {}).error).toMatch(/--vault/);
    expect(parseArgs(['--vault', 'v', '--export', 'e'], {})).toMatchObject({ apply: false });
    expect(parseArgs(['--vault', 'v', '--export', 'e', '--apply'], {})).toMatchObject({
      apply: true,
    });
  });
});

describe('vault-sync planSync', () => {
  const side = (text) => ({ hash: sha256Hex(Buffer.from(text)) });
  it('covers the decision table', () => {
    const base = new Map([
      ['same.md', side('a')],
      ['vault-edit.md', side('a')],
      ['export-edit.md', side('a')],
      ['both-edit.md', side('a')],
      ['gone.md', side('a')],
    ]);
    const vaultFiles = new Map([
      ['same.md', side('a')],
      ['vault-edit.md', side('b')],
      ['export-edit.md', side('a')],
      ['both-edit.md', side('b')],
      ['new-vault.md', side('n')],
    ]);
    const exportFiles = new Map([
      ['same.md', side('a')],
      ['vault-edit.md', side('a')],
      ['export-edit.md', side('c')],
      ['both-edit.md', side('c')],
      ['new-export.md', side('n')],
    ]);
    const byRel = Object.fromEntries(
      planSync(vaultFiles, exportFiles, base).map((a) => [a.rel, a.action]),
    );
    expect(byRel).toEqual({
      'same.md': 'none',
      'vault-edit.md': 'push',
      'export-edit.md': 'pull',
      'both-edit.md': 'conflict',
      'gone.md': 'forget',
      'new-vault.md': 'push',
      'new-export.md': 'pull',
    });
  });
});

describe('vault-sync run', () => {
  it('dry-run writes nothing, not even the state file', async () => {
    await write(vault, 'Notes/a.md', 'vault a');
    await write(exportDir, 'Sources/b.md', 'export b');
    await expect(sync(false)).resolves.toBe(0);
    expect(lines.join('\n')).toMatch(/dry-run/);
    expect(exists(exportDir, 'Notes/a.md')).toBe(false);
    expect(exists(vault, 'Sources/b.md')).toBe(false);
    expect(exists(vault, '.mindferry-vault-sync.json')).toBe(false);
  });

  it('--apply pushes, pulls, adopts, records base, then is a no-op', async () => {
    await write(vault, 'Notes/a.md', 'vault a');
    await write(exportDir, 'Sources/b.md', 'export b');
    await write(vault, 'shared.md', 'same');
    await write(exportDir, 'shared.md', 'same');
    await expect(sync(true)).resolves.toBe(0);
    await expect(read(exportDir, 'Notes/a.md')).resolves.toBe('vault a');
    await expect(read(vault, 'Sources/b.md')).resolves.toBe('export b');
    const state = JSON.parse(await read(vault, '.mindferry-vault-sync.json'));
    expect(Object.keys(state.files).sort()).toEqual(['Notes/a.md', 'Sources/b.md', 'shared.md']);
    lines = [];
    await expect(sync(true)).resolves.toBe(0);
    expect(lines.join('\n')).toMatch(/"none":3/);
  });

  it('conflict keeps originals, drops dated copies, exits 3, no duplicate copies', async () => {
    await write(vault, 'note.md', 'base');
    await sync(true);
    await write(vault, 'note.md', 'vault edit');
    await write(exportDir, 'note.md', 'export edit');
    await expect(sync(true)).resolves.toBe(3);
    await expect(read(vault, 'note.md')).resolves.toBe('vault edit');
    await expect(read(exportDir, 'note.md')).resolves.toBe('export edit');
    await expect(read(vault, 'note.conflict-2026-12-20.md')).resolves.toBe('export edit');
    await expect(read(exportDir, 'note.conflict-2026-12-20.md')).resolves.toBe('vault edit');
    // Base untouched, so it re-reports; identical copies are not rewritten.
    await expect(sync(true)).resolves.toBe(3);
    expect(exists(vault, 'note.conflict-2026-12-20-2.md')).toBe(false);
    expect(lines.join('\n')).toMatch(/already present/);
  });

  it('propagates a deletion against a proven base, but not delete-vs-modify', async () => {
    await write(vault, 'del.md', 'base');
    await write(vault, 'keep.md', 'base');
    await sync(true);
    await fsp.unlink(path.join(exportDir, 'del.md'));
    await fsp.unlink(path.join(exportDir, 'keep.md'));
    await write(vault, 'keep.md', 'vault edit');
    await expect(sync(true)).resolves.toBe(3);
    expect(exists(vault, 'del.md')).toBe(false);
    await expect(read(vault, 'keep.md')).resolves.toBe('vault edit');
    await expect(read(exportDir, 'keep.conflict-2026-12-20.md')).resolves.toBe('vault edit');
    expect(exists(exportDir, 'keep.md')).toBe(false);
  });

  it('refuses nested dirs and a corrupt state file', async () => {
    await expect(
      run(
        { vault, exportDir: path.join(vault, 'inner'), state: null, apply: false, now: NOW },
        log,
      ),
    ).resolves.toBe(2);
    await write(vault, '.mindferry-vault-sync.json', '{not json');
    await expect(sync(true)).rejects.toThrow(/refusing to sync/);
  });
});
