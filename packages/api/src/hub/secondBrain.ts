import { createHash } from 'crypto';
import { renderMapNote, type LinkableNote } from './links';

/** Agent-note review queue: agent writes land as proposals until a human decides. */
export type NoteReviewStatus = 'proposed' | 'approved' | 'rejected';
export function reviewTransition(
  current: NoteReviewStatus | undefined,
  decision: 'approve' | 'reject',
): NoteReviewStatus {
  if ((current ?? 'approved') !== 'proposed') {
    throw new Error(`Note is ${current ?? 'approved'}, not proposed`);
  }
  return decision === 'approve' ? 'approved' : 'rejected';
}
export const isVisibleNote = (n: { status?: NoteReviewStatus }): boolean =>
  (n.status ?? 'approved') === 'approved';

/** Map/MOC auto weekly: regenerate when missing, stale (>7d), or content drifted. */
export function mocDue(lastRenderedAt: Date | undefined, now: Date, current?: string, next?: string): boolean {
  if (!lastRenderedAt || now.getTime() - lastRenderedAt.getTime() >= 7 * 864e5) return true;
  return current !== undefined && next !== undefined && current !== next;
}
export const renderWeeklyMap = (notes: LinkableNote[]): string =>
  renderMapNote(notes.filter((n) => isVisibleNote(n as { status?: NoteReviewStatus })));

/** Sync status board aggregation. */
export interface SyncSourceStatus { source: string; notes: number; threads: number; lastAt?: Date; proposed: number }
export function syncBoard(rows: SyncSourceStatus[], now: Date): Array<SyncSourceStatus & { staleDays: number | null; health: string }> {
  return rows.map((r) => ({
    ...r,
    staleDays: r.lastAt ? Math.floor((now.getTime() - r.lastAt.getTime()) / 864e5) : null,
    health: !r.lastAt ? 'never' : now.getTime() - r.lastAt.getTime() > 8 * 864e5 ? 'stale' : 'ok',
  })).sort((a, b) => b.notes + b.threads - (a.notes + a.threads));
}

/** Auto taxonomy: keyword rules over the 12 hub categories, abstains when unsure. */
const RULES: Array<[string, RegExp]> = [
  ['Smart Care', /smart ?care|robot lite|doll|watch|elderly|nursing/i],
  ['SBuddy', /sbuddy|renovation|flyer|coquitlam/i],
  ['PetVee', /petvee|pawdoc|pet food/i],
  ['Trading & Thị trường', /polymarket|solana|memecoin|bitcoin|trading/i],
  ['Tìm việc & Thu nhập', /job hunt|resume|interview|application|upwork/i],
  ['Game', /chronicle|eclipse|game|stage|sprite/i],
  ['Sáng tạo nội dung', /wishing well|wattpad|saki|novel|video clip/i],
  ['Kinh doanh & Quán', /feb cafe|restaurant|cafe|menu/i],
  ['AI Agents & Hạ tầng', /hermes|openclaw|vps|docker|agent/i],
  ['Boetha & MindFerry', /mindferry|boetha|skyloom|lobbyone|kit \d|n8n/i],
  ['Ops', /cron|backup|deploy|sync|health check/i],
  ['Cá nhân & Việc chung', /cpap|health|family|trip|visa/i],
];
export function autoCategory(title: string, text: string): string | undefined {
  const hay = `${title}\n${text.slice(0, 2000)}`;
  const hits = RULES.filter(([, re]) => re.test(hay));
  return hits.length === 1 ? hits[0][0] : undefined;
}

/** L3 token project/trust: scoped, expiring, revocable-by-rotation tokens; trust decays. */
export interface ScopedToken { project: string; scopes: string[]; issuedAt: number; ttlMs: number; secretHash: string }
export const hashToken = (secret: string): string => createHash('sha256').update(secret).digest('hex');
export function tokenAllowed(t: ScopedToken, project: string, scope: string, now: number): boolean {
  return t.project === project && t.scopes.includes(scope) && now < t.issuedAt + t.ttlMs;
}
export function trustScore(events: Array<{ ok: boolean; at: number }>, now: number): number {
  let score = 0.5;
  for (const e of events) {
    const ageDays = Math.max(0, (now - e.at) / 864e5);
    const w = Math.pow(0.5, ageDays / 30);
    score += (e.ok ? 0.1 : -0.25) * w;
  }
  return Math.min(1, Math.max(0, score));
}

/** Two-way vault sync conflict handling: never silently overwrite. */
export type VaultSide = { hash: string; updatedAt: number; deleted?: boolean };
export type VaultDecision = 'none' | 'push' | 'pull' | 'conflict' | 'delete-remote' | 'delete-local';
export function vaultDecision(base: VaultSide | undefined, local: VaultSide, remote: VaultSide): VaultDecision {
  const lChanged = !base || local.hash !== base.hash || !!local.deleted !== !!base.deleted;
  const rChanged = !base || remote.hash !== base.hash || !!remote.deleted !== !!base.deleted;
  if (!lChanged && !rChanged) return 'none';
  if (lChanged && !rChanged) return local.deleted ? 'delete-remote' : 'push';
  if (!lChanged && rChanged) return remote.deleted ? 'delete-local' : 'pull';
  if (local.hash === remote.hash && !!local.deleted === !!remote.deleted) return 'none';
  return 'conflict';
}
export const conflictCopyName = (path: string, at: Date): string =>
  path.replace(/(\.md)?$/, `.conflict-${at.toISOString().slice(0, 10)}.md`);
