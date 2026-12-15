/**
 * Jev outer-layer rerank for library search (A/B 2026-12-15).
 *
 * The $text candidate pool stays as-is; one Jev evaluation call scores the
 * top candidates for direct relevance to the query, and the top result is
 * swapped only when another candidate beats it by at least `swapMargin`
 * probability (0.30 in the A/B: standard set stayed 15/15 rank-1, 4/10
 * keyword-mismatched queries improved, none got clearly worse). The rest
 * of the ranking is untouched.
 *
 * Off by default (`contextHub.library.jevRerank.enabled`). Enabling needs
 * a Vercel AI Gateway API key in the server env as AI_GATEWAY_API_KEY —
 * there is no production-safe credential path in the repo today, so the
 * key is an operator-supplied env secret, never config-file content.
 * Fail-open: any error, timeout, or malformed response returns the
 * original ranking.
 */
import { logger } from '@librechat/data-schemas';

export const JEV_EVALUATE_URL = 'https://ai-gateway.vercel.sh/v1/evaluate';
export const JEV_MODEL = 'typesafe-ai/jev';
export const DEFAULT_JEV_SWAP_MARGIN = 0.3;
export const DEFAULT_JEV_TIMEOUT_MS = 2_000;
export const DEFAULT_JEV_CANDIDATE_LIMIT = 20;

export interface JevRerankOptions {
  enabled: boolean;
  swapMargin: number;
  timeoutMs: number;
  candidateLimit: number;
  /** Defaults to process.env.AI_GATEWAY_API_KEY. */
  apiKey?: string;
  fetchFn?: typeof fetch;
}

export interface JevCandidate {
  title: string;
  excerpt?: string | null;
}

/**
 * Pure swap decision: index of the candidate that should become top-1, or
 * 0 to keep the current ranking. A challenger must beat the current top
 * by at least `swapMargin`; ties keep the original order.
 */
export function decideJevSwap(probabilities: number[], swapMargin: number): number {
  if (probabilities.length < 2) {
    return 0;
  }
  let best = 0;
  for (let i = 1; i < probabilities.length; i++) {
    if (probabilities[i] > probabilities[best]) {
      best = i;
    }
  }
  if (best === 0) {
    return 0;
  }
  return probabilities[best] - probabilities[0] >= swapMargin ? best : 0;
}

/** Move the winning candidate to the front, keeping the rest in order. */
export function applyJevSwap<T>(candidates: T[], winnerIndex: number): T[] {
  if (winnerIndex <= 0 || winnerIndex >= candidates.length) {
    return candidates;
  }
  const next = [...candidates];
  const [winner] = next.splice(winnerIndex, 1);
  next.unshift(winner);
  return next;
}

/**
 * Rerank search candidates with one Jev call (one boolean question per
 * candidate). Returns the original array unchanged when disabled, when no
 * API key is configured, or on any failure.
 */
export async function jevRerankCandidates<T extends JevCandidate>(
  query: string,
  candidates: T[],
  options: JevRerankOptions,
): Promise<T[]> {
  const apiKey = options.apiKey ?? process.env.AI_GATEWAY_API_KEY;
  if (!options.enabled || !apiKey || candidates.length < 2) {
    return candidates;
  }
  const pool = candidates.slice(0, options.candidateLimit);
  const state = {
    query,
    candidates: pool.map((candidate, index) => ({
      index,
      title: candidate.title,
      excerpt: (candidate.excerpt ?? '').slice(0, 700),
    })),
  };
  const questions: Record<string, { type: 'boolean'; instructions: string }> = {};
  pool.forEach((_, index) => {
    questions[`c${index}`] = {
      type: 'boolean',
      instructions: `Is candidate ${index} in the state directly relevant to answering the query?`,
    };
  });
  try {
    const fetchFn = options.fetchFn ?? fetch;
    const response = await fetchFn(JEV_EVALUATE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: JEV_MODEL, state, questions }),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
    if (!response.ok) {
      logger.warn(`[library] Jev rerank HTTP ${response.status}; keeping original ranking`);
      return candidates;
    }
    const data = (await response.json()) as {
      answers?: Record<string, { probability?: unknown }>;
    };
    const probabilities = pool.map((_, index) => {
      const value = data.answers?.[`c${index}`]?.probability;
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    });
    const winner = decideJevSwap(probabilities, options.swapMargin);
    if (winner > 0) {
      logger.debug(
        `[library] Jev rerank swapped top-1 to candidate ${winner} ` +
          `(p=${probabilities[winner].toFixed(2)} vs ${probabilities[0].toFixed(2)})`,
      );
    }
    return applyJevSwap(candidates, winner);
  } catch (error) {
    logger.warn('[library] Jev rerank failed; keeping original ranking', error);
    return candidates;
  }
}
