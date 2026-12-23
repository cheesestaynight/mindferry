import { useEffect, useMemo, useRef, useState } from 'react';
import { Spinner } from '@librechat/client';
import type { THubNote, THubSyncSource } from 'librechat-data-provider';
import { dashboardStats } from './dashboardStats';
import { sourceLabel } from './surface';
import { useLocalize } from '~/hooks';

type Props = {
  notes: THubNote[]; syncSources: THubSyncSource[]; threadCount: number;
  isLoading: boolean; isError: boolean; onOpenReview: () => void; onOpenGraph: () => void;
};

/**
 * LLM-wiki dashboard: raw sources stay immutable, the wiki is compiled from
 * them under a schema, and ingest / query / lint run nightly. Contested
 * claims wait for a human judge. Every number here is real hub data.
 */
export default function HubDashboard({ notes, syncSources, threadCount, isLoading, isError, onOpenReview, onOpenGraph }: Props) {
  const localize = useLocalize();
  const s = useMemo(() => dashboardStats(notes, syncSources, threadCount), [notes, syncSources, threadCount]);
  const [tick, setTick] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const reduced = useRef(false);
  useEffect(() => {
    reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced.current) return;
    let raf = 0; const start = performance.now();
    const loop = (t: number) => { setTick((t - start) / 1000); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  if (isLoading) return <div className="flex justify-center py-10"><Spinner className="h-6 w-6" /></div>;
  if (isError) return <p className="py-6 text-center text-sm">{localize('com_ui_context_hub_browse_notes_load_error')}</p>;
  const pills = [
    { k: 'INGEST', v: s.raw, hint: localize('com_ui_context_hub_dash_ingest_hint', { 0: s.wiki }) },
    { k: 'QUERY', v: s.links, hint: localize('com_ui_context_hub_dash_query_hint', { 0: s.topCited.length }) },
    { k: 'LINT', v: s.lintIssues, hint: localize('com_ui_context_hub_dash_lint_hint', { 0: s.health }) },
  ];
  const flow = ['Raw sources, immutable', 'Wiki, compiled', 'SCHEMA rules', 'Ingest · Query · Lint nightly', 'You judge contested claims'];
  return (
    <div className="mf-agents-paper mf-dashboard">
      <div className="flex flex-wrap gap-2" role="list" aria-label="Ingest query lint status">
        {pills.map((p) => (
          <div key={p.k} role="listitem" className="mf-dash-pill">
            <span className="mf-mono mf-dash-pill-k">{p.k}</span>
            <span className="mf-display text-2xl">{p.v}</span>
            <span className="text-xs opacity-70">{p.hint}</span>
          </div>
        ))}
        <div className="mf-dash-pill mf-dash-pill-health">
          <span className="mf-mono mf-dash-pill-k">{localize('com_ui_context_hub_dash_health')}</span>
          <span className="mf-display text-2xl">{s.health}%</span>
          <span className="text-xs opacity-70">{localize('com_ui_context_hub_dash_health_hint')}</span>
        </div>
      </div>

      <div className="mf-dash-flow" aria-label={localize('com_ui_context_hub_dash_flow')}>
        {flow.map((step, i) => (
          <span key={step} className="flex items-center gap-2">
            <span className="mf-dash-step">{step}</span>
            {i < flow.length - 1 && <span aria-hidden="true" className="opacity-50">→</span>}
          </span>
        ))}
      </div>

      <section className="mf-dash-card">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="mf-display text-lg">{localize('com_ui_context_hub_dash_graph')}</h3>
          <button type="button" className="text-xs underline" onClick={onOpenGraph}>
            {localize('com_ui_context_hub_dash_open_graph', { 0: s.wiki, 1: s.links })}
          </button>
        </div>
        {s.hubs.length === 0 ? <p className="text-sm opacity-70">{localize('com_ui_context_hub_graph_empty')}</p> : (
          <svg viewBox="0 0 640 220" className="w-full" role="img" aria-label={localize('com_ui_context_hub_graph_label')}>
            {s.hubs.map((h, i) => {
              const a = (i / s.hubs.length) * Math.PI * 2;
              const drift = reduced.current ? 0 : 1;
              const x = 320 + Math.cos(a) * 240 + Math.sin(tick * 0.7 + i * 1.7) * 7 * drift;
              const y = 110 + Math.sin(a) * 82 + Math.cos(tick * 0.55 + i * 2.3) * 6 * drift;
              const r = 7 + Math.min(16, h.degree * 2);
              const dim = hover != null && hover !== h.title;
              return (
                <g key={h.title} opacity={dim ? 0.25 : 1}
                  onMouseEnter={() => setHover(h.title)} onMouseLeave={() => setHover(null)}
                  style={{ cursor: 'pointer', transition: 'opacity 200ms ease' }}>
                  <line x1="320" y1="110" x2={x} y2={y} stroke="currentColor"
                    strokeDasharray="4 6" strokeDashoffset={reduced.current ? 0 : -tick * 14}
                    opacity={hover === h.title ? 0.65 : 0.2} />
                  {h.isNew && <circle cx={x} cy={y} r={r + 5 + Math.sin(tick * 2.4) * 2} fill="none"
                    stroke="#0d7a6e" strokeWidth="1.6" opacity="0.75" />}
                  <circle cx={x} cy={y} r={r} fill={h.contested ? '#b91c1c' : 'rgb(var(--mf-ink))'}
                    opacity={0.4 + Math.min(0.6, h.degree / 12)} />
                  {h.contested && <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">!</text>}
                  <text x={x} y={y + r + 13} textAnchor="middle" fontSize="10" fill="currentColor"
                    fontWeight={hover === h.title ? 700 : 400}>
                    {h.title.length > 26 ? `${h.title.slice(0, 25)}…` : h.title}
                  </text>
                </g>
              );
            })}
            <circle cx="320" cy="110" r={26 + (reduced.current ? 0 : Math.sin(tick * 1.6) * 1.6)} fill="rgb(var(--mf-ink))" />
            <text x="320" y="114" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">Wiki</text>
          </svg>
        )}
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        <section className="mf-dash-card">
          <h3 className="mf-display text-base">{localize('com_ui_context_hub_dash_raw')}</h3>
          <ul className="mf-dash-list">
            {s.sources.map((r) => (
              <li key={r.name}><span>{sourceLabel(r.name)}</span>
                <span className="mf-mono">{r.notes} notes · {r.threads} chats · {r.health}</span></li>
            ))}
          </ul>
        </section>
        <section className="mf-dash-card">
          <h3 className="mf-display text-base">{localize('com_ui_context_hub_dash_contested', { 0: s.contested })}</h3>
          {s.contestedTitles.length === 0
            ? <p className="text-sm opacity-70">{localize('com_ui_context_hub_review_empty')}</p>
            : <ul className="mf-dash-list">{s.contestedTitles.map((t) => <li key={t}><span>{t}</span></li>)}</ul>}
          <button type="button" className="mt-2 text-xs underline" onClick={onOpenReview}>
            {localize('com_ui_context_hub_dash_judge')}
          </button>
        </section>
        <section className="mf-dash-card">
          <h3 className="mf-display text-base">{localize('com_ui_context_hub_dash_cites')}</h3>
          <ul className="mf-dash-list">
            {s.topCited.map((r) => <li key={`c-${r.title}`}><span>{r.title}</span><span className="mf-mono">← {r.cites}</span></li>)}
            {s.topCiting.map((r) => <li key={`o-${r.title}`}><span>{r.title}</span><span className="mf-mono">→ {r.cites}</span></li>)}
          </ul>
        </section>
        <section className="mf-dash-card">
          <h3 className="mf-display text-base">{localize('com_ui_context_hub_dash_night')}</h3>
          <ul className="mf-dash-list">
            <li><span>{localize('com_ui_context_hub_dash_orphans')}</span><span className="mf-mono">{s.orphans}</span></li>
            <li><span>{localize('com_ui_context_hub_dash_broken')}</span><span className="mf-mono">{s.unresolved}</span></li>
            <li><span>{localize('com_ui_context_hub_dash_stale')}</span><span className="mf-mono">{s.stale}</span></li>
            <li><span>{localize('com_ui_context_hub_dash_contested_short')}</span><span className="mf-mono">{s.contested}</span></li>
          </ul>
          {s.brokenTitles.length > 0 && <p className="mt-2 text-xs opacity-70">{s.brokenTitles.join(' · ')}</p>}
        </section>
      </div>
    </div>
  );
}
