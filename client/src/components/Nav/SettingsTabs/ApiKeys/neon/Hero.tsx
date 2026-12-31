import { useEffect, useState } from 'react';
import { Button } from '@librechat/client';
import type { DashboardHub } from '../dashboardStats';
import { useLocalize, useReducedMotion } from '~/hooks';
import { formatDay, noteTopic, trim } from './format';
import { sourceLabel } from '../surface';
import { cn } from '~/utils';

const ADVANCE_MS = 6000;
/** Names the vault's index at the middle of the graph. It is a label, not a file to open. */
const CORE_LABEL = 'index.md';

/** Where a spoke meets card `row` of `rows`, in the hero's 100 x 100 viewBox. The columns in
 *  neon.css end at 27 and start at 73, and each column splits its height evenly. */
export function spokePath(side: 'left' | 'right', row: number, rows: number): string {
  const y = ((row + 0.5) / rows) * 100;
  const [bend, x] = side === 'left' ? [38, 27] : [62, 73];
  return `M50 14 C${bend} 14 ${bend} ${y} ${x} ${y}`;
}

type HeroProps = { hubs: DashboardHub[]; notes: number; links: number; onOpenGraph: () => void };

export default function Hero({ hubs, notes, links, onOpenGraph }: HeroProps) {
  const localize = useLocalize();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  /** Null until the person chooses, so the system's motion setting decides the start. */
  const [choice, setChoice] = useState<boolean | null>(null);
  const count = hubs.length;
  const playing = (choice ?? !reduced) && count > 1;

  useEffect(() => {
    if (!playing) {
      return;
    }
    const id = window.setInterval(() => setIndex((i) => i + 1), ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [playing]);

  const current = count === 0 ? 0 : index % count;
  const featured = hubs[current];
  const step = (by: number) => setIndex((current + by + count) % count);
  const placed = hubs.map((hub, position) => ({ hub, position }));
  const columns = [
    { side: 'left' as const, cards: placed.filter(({ position }) => position % 2 === 0) },
    { side: 'right' as const, cards: placed.filter(({ position }) => position % 2 === 1) },
  ];
  const linkCount = (degree: number) => localize('com_ui_context_hub_nd_link_count', { 0: degree });

  return (
    <section className="nd-hero" aria-label={localize('com_ui_context_hub_dash_graph')}>
      <svg
        className="nd-spokes"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {columns.map(({ side, cards }) =>
          cards.map(({ hub, position }, row) => (
            <path
              key={hub.note.id}
              d={spokePath(side, row, cards.length)}
              className={cn(position === current && 'nd-spoke-on')}
            />
          )),
        )}
      </svg>
      <div className="nd-center">
        <div className="nd-core">
          <span className="nd-crystal" aria-hidden="true" />
          <span>{CORE_LABEL}</span>
        </div>
        {featured == null ? (
          <p className="nd-note">{localize('com_ui_context_hub_nd_no_notes')}</p>
        ) : (
          <article className="nd-panel nd-featured" aria-live={playing ? 'off' : 'polite'}>
            <p className="nd-label nd-pink">
              {localize(
                featured.contested
                  ? 'com_ui_context_hub_nd_featured_review'
                  : 'com_ui_context_hub_dash_nd_featured',
              )}
            </p>
            <h3>{featured.note.title}</h3>
            <p className="nd-note">{trim(featured.note.text, 200)}</p>
            <p className="nd-meta">
              <span className="nd-tag">{noteTopic(featured.note)}</span>
              {featured.note.category != null && (
                <span>{sourceLabel(featured.note.source ?? 'mindferry')}</span>
              )}
              <span>{formatDay(featured.note.createdAt)}</span>
              <span>{linkCount(featured.degree)}</span>
            </p>
            {count > 1 && (
              <div className="nd-actions">
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={localize('com_ui_context_hub_dash_nd_prev')}
                  onClick={() => step(-1)}
                >
                  <span aria-hidden="true">←</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setChoice(!playing)}>
                  {localize(
                    playing
                      ? 'com_ui_context_hub_dash_nd_pause'
                      : 'com_ui_context_hub_dash_nd_resume',
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={localize('com_ui_context_hub_dash_nd_next')}
                  onClick={() => step(1)}
                >
                  <span aria-hidden="true">→</span>
                </Button>
                <span className="nd-meta">
                  {current + 1}/{count}
                </span>
              </div>
            )}
          </article>
        )}
        <Button size="sm" variant="outline" onClick={onOpenGraph}>
          {localize('com_ui_context_hub_dash_open_graph', { 0: notes, 1: links })}
        </Button>
      </div>
      {columns.map(({ side, cards }) => (
        <ul key={side} className="nd-cards">
          {cards.map(({ hub, position }) => (
            <li key={hub.note.id}>
              <button
                type="button"
                aria-pressed={position === current}
                className={cn('nd-card', hub.contested && 'nd-live')}
                onClick={() => {
                  setIndex(position);
                  setChoice(false);
                }}
              >
                <strong>{trim(hub.note.title, 48)}</strong>
                <span className="nd-note">{trim(hub.note.text, 64)}</span>
                <span className="nd-meta">
                  <span className="nd-tag">{noteTopic(hub.note)}</span>
                  <span>{linkCount(hub.degree)}</span>
                  {hub.isNew && <span>{localize('com_ui_context_hub_nd_new')}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
