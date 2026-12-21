'use strict';
// MindFerry weekly Map/MOC regeneration (second-brain batch).
//
// Reads the owner's hub notes from MongoDB, renders the map note with the
// existing renderWeeklyMap logic (@librechat/api hub/secondBrain, which
// filters to approved notes and delegates to renderMapNote in hub/links),
// and upserts it back as a single hub note titled "Map" with source "moc".
// The map note itself is excluded from its own input. Regeneration is
// gated by mocDue: it writes only when the map note is missing, was last
// rendered >= 7 days ago, or the rendered content drifted from what is
// stored. Hub notes carry no updatedAt, so the render time is recorded in
// a trailing HTML-comment marker in the note text
// (<!-- moc-rendered: <ISO> -->); the drift comparison strips that marker
// from the stored text before comparing, so the marker alone never counts
// as drift.
//
// Owner filter: ONLY notes with userId ObjectId("6ab749ca509ec21a7a2594e9")
// (Vincent, the owner account) are read, the same filter export-vault.js
// uses. --user <objectId> overrides it for a different account.
//
// No SyncRun is claimed: the SyncRun source enum is raindrop/skyloom/vault
// (packages/data-schemas/src/schema/syncRun.ts) and claiming 'vault' would
// misreport vault-export health on the admin Health page. The cron log
// line below is the run record.
//
// Usage (inside the backend container):
//   docker exec mindferry-backend node /app/api/server/scripts/weekly-moc.js
//   docker exec mindferry-backend node /app/api/server/scripts/weekly-moc.js --check
//   docker exec mindferry-backend node /app/api/server/scripts/weekly-moc.js --dry-run [--print]
//   docker exec mindferry-backend node /app/api/server/scripts/weekly-moc.js --force
//
// --check connects, counts the owner's notes, reports whether a
// regeneration is due, and exits without writing. --dry-run prints the
// plan (and the rendered map itself with --print) without writing.
// --force regenerates even when mocDue says not due.
//
// Cron install: see install-weekly-moc-cron.sh next to this file
// (--print shows the crontab line, --install adds it idempotently).
//
// Exit codes: 2 when MONGO_URI is not set or arguments are invalid,
// 1 on a fatal error, 0 on success (including "not due, skipped").
// Standalone cron use (docker exec): register the "~" alias like
// api/server/index.js does. Best-effort so the pure helpers stay
// requireable (and testable) outside the container, where module-alias
// may not be installed; the database requires stay lazy inside main().
const path = require('path');
try {
  require('module-alias')({ base: path.resolve(__dirname, '../..') });
} catch {
  // Outside the container image: alias registration is only needed by the
  // lazy requires in main(), which will fail loudly there if unavailable.
}

const OWNER_USER_ID = '6ab749ca509ec21a7a2594e9';
const MAP_TITLE = 'Map';
const MAP_SOURCE = 'moc';
const MAP_CATEGORY = 'Maps';
const MARKER_RE = /\n?<!-- moc-rendered: ([^>]+) -->\n?$/;

function parseArgs(argv) {
  const args = {
    user: null,
    title: MAP_TITLE,
    check: false,
    dryRun: false,
    print: false,
    force: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--user' && argv[i + 1]) {
      args.user = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--title' && argv[i + 1]) {
      args.title = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--check') {
      args.check = true;
    } else if (argv[i] === '--dry-run') {
      args.dryRun = true;
    } else if (argv[i] === '--print') {
      args.print = true;
    } else if (argv[i] === '--force') {
      args.force = true;
    } else {
      return { error: 'unknown or incomplete argument: ' + argv[i] };
    }
  }
  if (args.user && !/^[0-9a-fA-F]{24}$/.test(args.user)) {
    return { error: '--user must be a 24-character hex ObjectId' };
  }
  return args;
}

/** Hub note record -> LinkableNote shape renderWeeklyMap/renderMapNote take. */
function toLinkable(note) {
  return {
    id: note.id,
    title: note.title,
    body: note.text,
    category: note.category,
    source: note.source,
    status: note.status,
  };
}

/**
 * The stored map note for `title`: the one this script maintains carries
 * source "moc". A same-titled note from any other source is a human note
 * and is never adopted or overwritten; a fresh "moc" note is created
 * instead (duplicate titles are already possible in the hub).
 */
function findMapNote(notes, title) {
  return notes.find((note) => note.title === title && note.source === MAP_SOURCE) || null;
}

function parseRenderedAt(text) {
  const match = MARKER_RE.exec(String(text || ''));
  if (!match) return undefined;
  const date = new Date(match[1].trim());
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function stripMarker(text) {
  return String(text || '').replace(MARKER_RE, '\n');
}

function withMarker(body, at) {
  const trimmed = String(body).replace(/\n+$/, '\n');
  return trimmed + '<!-- moc-rendered: ' + at.toISOString() + ' -->\n';
}

/**
 * Pure regeneration plan. `renderWeeklyMap` and `mocDue` are injected so
 * tests can supply fakes; main() passes the real @librechat/api exports.
 * Returns { due, reason, existing, inputCount, body } where body is the
 * full note text to store (rendered map + render-time marker).
 */
function planMoc(notes, { title, now, force, renderWeeklyMap, mocDue }) {
  const existing = findMapNote(notes, title);
  const input = notes.filter((note) => !existing || note.id !== existing.id);
  const rendered = renderWeeklyMap(input.map(toLinkable));
  const lastRenderedAt = existing ? parseRenderedAt(existing.text) : undefined;
  const current = existing ? stripMarker(existing.text) : undefined;
  const next = stripMarker(withMarker(rendered, now));
  const due = Boolean(force) || mocDue(lastRenderedAt, now, current, next);
  let reason;
  if (force) reason = 'forced';
  else if (!existing) reason = 'missing';
  else if (!lastRenderedAt) reason = 'no render marker';
  else if (now.getTime() - lastRenderedAt.getTime() >= 7 * 864e5) reason = 'stale (>=7d)';
  else if (current !== next) reason = 'content drifted';
  else reason = 'not due';
  return { due, reason, existing, inputCount: input.length, body: withMarker(rendered, now) };
}

/**
 * Applies a due plan through the data-schemas hub methods: update the
 * existing map note in place, or append it the first time. Returns
 * 'created' or 'updated'.
 */
async function applyMoc(methods, userId, title, plan) {
  if (plan.existing) {
    const updated = await methods.updateHubNote(userId, plan.existing.id, { text: plan.body });
    if (!updated) {
      throw new Error('map note ' + plan.existing.id + ' vanished before update');
    }
    return 'updated';
  }
  await methods.appendHubNote(userId, {
    title,
    text: plan.body,
    surface: 'agent',
    source: MAP_SOURCE,
    category: MAP_CATEGORY,
    sessionTag: 'weekly-moc',
    status: 'approved',
  });
  return 'created';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.error) {
    console.error('[weekly-moc] ' + args.error);
    process.exitCode = 2;
    return;
  }
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('[weekly-moc] MONGO_URI is not set');
    process.exitCode = 2;
    return;
  }
  // Lazy requires: the pure helpers above stay requireable (and testable)
  // without a database connection or a built @librechat/api.
  const mongoose = require('mongoose');
  mongoose.set('autoIndex', false);
  const { createModels, createMethods } = require('@librechat/data-schemas');
  const { renderWeeklyMap, mocDue } = require('@librechat/api');
  const userId = args.user || OWNER_USER_ID;
  await mongoose.connect(uri);
  try {
    createModels(mongoose);
    const methods = createMethods(mongoose);
    const notes = await methods.listHubNotes(userId);
    const plan = planMoc(notes, {
      title: args.title,
      now: new Date(),
      force: args.force,
      renderWeeklyMap,
      mocDue,
    });
    const summary =
      '[weekly-moc] user=' +
      userId +
      ' notes=' +
      notes.length +
      ' input=' +
      plan.inputCount +
      ' map=' +
      (plan.existing ? plan.existing.id : 'none') +
      ' due=' +
      plan.due +
      ' (' +
      plan.reason +
      ')';
    if (args.check) {
      console.log(summary + ' check only, nothing written');
      return;
    }
    if (args.dryRun) {
      console.log(summary + ' dry-run, nothing written');
      if (args.print) console.log(plan.body);
      return;
    }
    if (!plan.due) {
      console.log(summary + ' skipped');
      return;
    }
    const action = await applyMoc(methods, userId, args.title, plan);
    console.log(summary + ' ' + action);
  } finally {
    await mongoose.disconnect().catch(() => undefined);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[weekly-moc] fatal: ' + (err && err.message));
    process.exitCode = 1;
  });
}

module.exports = {
  OWNER_USER_ID,
  MAP_TITLE,
  MAP_SOURCE,
  MAP_CATEGORY,
  parseArgs,
  toLinkable,
  findMapNote,
  parseRenderedAt,
  stripMarker,
  withMarker,
  planMoc,
  applyMoc,
};
