import { useEffect, useMemo, useState } from 'react';
import { Button } from '@librechat/client';
import type { DashboardHub } from '../dashboardStats';
import { useLocalize, useReducedMotion } from '~/hooks';
import { formatDay, noteTopic, trim } from './format';
import { sourceLabel } from '../surface';
import { cn } from '~/utils';

const ADVANCE_MS = 6000;
/** Names the vault's index at the true center of the graph stage. */
const CORE_LABEL = 'index.md';

type Side = 'left' | 'right';

type PlacedHub = {
  hub: DashboardHub;
  position: number;
  side: Side;
  row: number;
  rows: number;
};

/** Anchor point where a card's inner port sits in the 100 x 100 hero stage viewBox. */
export function cardAnchor(side: Side, row: number, rows: number): { x: number; y: number } {
  const x = side === 'left' ? 28 : 72;
  const y = ((row + 0.5) / Math.max(1, rows)) * 100;
  return { x, y };
}

/** Radial spoke from the central (50, 50) glowing core crystal to a flanking note card port. */
export function spokePath(side: Side, row: number, rows: number): string {
  const { x, y } = cardAnchor(side, row, rows);
  const bend = side === 'left' ? 39 : 61;
  return `M50 50 C${bend} 50 ${bend} ${y} ${x} ${y}`;
}

/** Cross-link arc between two displayed hero notes that cite one another in note.links. */
export function crossLinkPath(from: PlacedHub, to: PlacedHub): string {
  const a = cardAnchor(from.side, from.row, from.rows);
  const b = cardAnchor(to.side, to.row, to.rows);
  const midY = (a.y + b.y) / 2;
  if (from.side === to.side) {
    const bowX = from.side === 'left' ? 38 : 62;
    return `M${a.x} ${a.y} Q${bowX} ${midY} ${b.x} ${b.y}`;
  }
  const offset = midY <= 50 ? -14 : 14;
  const controlY = Math.max(8, Math.min(92, midY + offset));
  return `M${a.x} ${a.y} Q50 ${controlY} ${b.x} ${b.y}`;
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
  const step = (by: number) => {
    if (count > 1) {
      setIndex((current + by + count) % count);
    }
  };

  const { leftCards, rightCards, crossLinks } = useMemo(() => {
    const rawLeft = hubs
      .map((hub, position) => ({ hub, position }))
      .filter(({ position }) => position % 2 === 0);
    const rawRight = hubs
      .map((hub, position) => ({ hub, position }))
      .filter(({ position }) => position % 2 === 1);

    const left: PlacedHub[] = rawLeft.map((item, row) => ({
      ...item,
      side: 'left',
      row,
      rows: rawLeft.length,
    }));
    const right: PlacedHub[] = rawRight.map((item, row) => ({
      ...item,
      side: 'right',
      row,
      rows: rawRight.length,
    }));

    const all = [...left, ...right];
    const byTitle = new Map(all.map((entry) => [entry.hub.note.title.toLowerCase(), entry]));
    const seen = new Set<string>();
    const edges: Array<{ key: string; from: PlacedHub; to: PlacedHub }> = [];

    for (const entry of all) {
      const refs = [
        ...(entry.hub.note.links?.outgoing ?? []),
        ...(entry.hub.note.links?.backlinks ?? []),
      ];
      for (const targetTitle of refs) {
        const match = byTitle.get(targetTitle.toLowerCase());
        if (!match || match.position === entry.position) {
          continue;
        }
        const low = Math.min(entry.position, match.position);
        const high = Math.max(entry.position, match.position);
        const key = `${low}-${high}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        edges.push({
          key,
          from: entry.position === low ? entry : match,
          to: entry.position === low ? match : entry,
        });
      }
    }

    return { leftCards: left, rightCards: right, crossLinks: edges };
  }, [hubs]);

  const columns = [
    { side: 'left' as const, cards: leftCards },
    { side: 'right' as const, cards: rightCards },
  ];
  const linkCount = (degree: number) => localize('com_ui_context_hub_nd_link_count', { 0: degree });
  const featuredOut = featured?.note.links?.outgoing.length ?? 0;
  const featuredBack = featured?.note.links?.backlinks.length ?? 0;

  return (
    <section className="nd-hero" aria-label={localize('com_ui_context_hub_dash_graph')}>
      <div className="nd-hero-bar">
        <div className="nd-actions">
          <span className="nd-hero-title">{localize('com_ui_context_hub_nd_graph_topology')}</span>
          {crossLinks.length > 0 && (
            <span className="nd-tag">
              {localize('com_ui_context_hub_nd_cross_links', { 0: crossLinks.length })}
            </span>
          )}
        </div>
        <div className="nd-actions">
          <div className="nd-legend" aria-hidden="true">
            <span className="nd-legend-item">
              <span className="nd-swatch nd-swatch-core" />
              {localize('com_ui_context_hub_nd_legend_core')}
            </span>
            <span className="nd-legend-item">
              <span className="nd-swatch" />
              {localize('com_ui_context_hub_nd_legend_linked')}
            </span>
            <span className="nd-legend-item">
              <span className="nd-swatch nd-swatch-pink" />
              {localize('com_ui_context_hub_nd_legend_review')}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={onOpenGraph}>
            {localize('com_ui_context_hub_dash_open_graph', { 0: notes, 1: links })}
          </Button>
        </div>
      </div>

      <div className="nd-hero-stage">
        <svg
          className="nd-spokes"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g data-spokes="halo">
            {crossLinks
              .filter(({ from, to }) => from.position === current || to.position === current)
              .map(({ key, from, to }) => (
                <path
                  key={`halo-cross-${key}`}
                  d={crossLinkPath(from, to)}
                  className="nd-spoke-halo"
                />
              ))}
            {columns.map(({ side, cards }) =>
              cards
                .filter(({ hub, position }) => position === current || hub.contested)
                .map(({ hub, row, rows }) => (
                  <path
                    key={`halo-core-${hub.note.id}`}
                    d={spokePath(side, row, rows)}
                    className="nd-spoke-halo"
                  />
                )),
            )}
          </g>
          <g data-spokes="cross">
            {crossLinks.map(({ key, from, to }) => (
              <path
                key={key}
                d={crossLinkPath(from, to)}
                className={cn(
                  'nd-cross',
                  (from.position === current || to.position === current) && 'nd-cross-on',
                )}
              />
            ))}
          </g>
          <g data-spokes="core">
            {columns.map(({ side, cards }) =>
              cards.map(({ hub, position, row, rows }) => (
                <path
                  key={hub.note.id}
                  d={spokePath(side, row, rows)}
                  className={cn((position === current || hub.contested) && 'nd-spoke-on')}
                />
              )),
            )}
          </g>
        </svg>

        <div className="nd-core-zone">
          <div className="nd-core">
            <div className="nd-core-rings" aria-hidden="true">
              <span className="nd-orbit-outer" />
              <span className="nd-orbit" />
              <span className="nd-crystal" />
            </div>
            <div className="nd-core-caption">
              <span className="nd-core-badge">{CORE_LABEL}</span>
              <span className="nd-meta">
                {localize('com_ui_context_hub_nd_core_summary', { 0: notes, 1: links })}
              </span>
              {featured == null && (
                <p className="nd-note">{localize('com_ui_context_hub_nd_no_notes')}</p>
              )}
            </div>
          </div>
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
                  <span className="nd-note">{trim(hub.note.text, 68)}</span>
                  <span className="nd-meta">
                    <span className={cn('nd-tag', hub.contested && 'nd-tag-pink')}>
                      {noteTopic(hub.note)}
                    </span>
                    <span>{linkCount(hub.degree)}</span>
                    {hub.isNew && (
                      <span className="nd-pink">{localize('com_ui_context_hub_nd_new')}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
      </div>

      {featured != null && (
        <article className="nd-featured" aria-live={playing ? 'off' : 'polite'}>
          <div className="nd-featured-main">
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
              <span className={cn('nd-tag', featured.contested && 'nd-tag-pink')}>
                {noteTopic(featured.note)}
              </span>
              {featured.note.category != null && (
                <span>{sourceLabel(featured.note.source ?? 'mindferry')}</span>
              )}
              <span>{formatDay(featured.note.createdAt)}</span>
              <span>
                {featured.degree > 0
                  ? localize('com_ui_context_hub_nd_links_breakdown', {
                      0: featured.degree,
                      1: featuredOut,
                      2: featuredBack,
                    })
                  : linkCount(0)}
              </span>
            </p>
          </div>
          <div className="nd-actions">
            <Button
              size="sm"
              variant="outline"
              disabled={count <= 1}
              aria-label={localize('com_ui_context_hub_dash_nd_prev')}
              onClick={() => step(-1)}
            >
              <span aria-hidden="true">←</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={count <= 1}
              onClick={() => setChoice(!playing)}
            >
              {localize(
                playing ? 'com_ui_context_hub_dash_nd_pause' : 'com_ui_context_hub_dash_nd_resume',
              )}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={count <= 1}
              aria-label={localize('com_ui_context_hub_dash_nd_next')}
              onClick={() => step(1)}
            >
              <span aria-hidden="true">→</span>
            </Button>
            <span className="nd-tag">
              {current + 1}/{count}
            </span>
          </div>
        </article>
      )}
    </section>
  );
}
