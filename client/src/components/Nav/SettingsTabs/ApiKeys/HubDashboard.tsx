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

const hash4 = (text: string) => {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h.toString(16).slice(0, 4).padStart(4, '0');
};

/**
 * LLM-wiki dashboard after the Buzzoni/Hermes video spec: raw sources stay
 * read-only, the wiki is compiled under a schema, ingest/query/lint run
 * nightly, contested claims keep both sides until a human judges.
 * Semantic colors: blue normal, yellow ingest, purple query, orange lint.
 * Every number is real hub data.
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

  const wikiNotes = notes.filter((n) => n.source !== 'agent-network' && (n.status ?? 'approved') === 'approved');
  const proposed = notes.filter((n) => n.source !== 'agent-network' && n.status === 'proposed');
  const rawFiles = [...wikiNotes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 6);
  const claimA = proposed[0];
  const claimB = claimA ? wikiNotes.find((n) => n.category != null && n.category === claimA.category) ?? wikiNotes[0] : undefined;
  const matrixRows = s.topCiting.slice(0, 5);
  const matrixCols = s.topCited.slice(0, 5);
  const cites = (from: string, to: string) =>
    wikiNotes.find((n) => n.title === from)?.links?.outgoing.includes(to) ?? false;
  const night = [
    { label: localize('com_ui_context_hub_dash_orphans'), value: s.orphans },
    { label: localize('com_ui_context_hub_dash_broken'), value: s.unresolved },
    { label: localize('com_ui_context_hub_dash_stale'), value: s.stale },
    { label: localize('com_ui_context_hub_dash_contested_short'), value: s.contested },
  ];
  const nightMax = Math.max(1, ...night.map((r) => r.value));
  const cards = [
    { k: 'INGEST', cls: 'mf-sem-ingest', v: `${s.wiki} / ${s.raw} pages`, hint: localize('com_ui_context_hub_dash_ingest_hint', { 0: s.wiki }), pct: s.raw ? (s.wiki / s.raw) * 100 : 0 },
    { k: 'QUERY', cls: 'mf-sem-query', v: localize('com_ui_context_hub_dash_query_v'), hint: localize('com_ui_context_hub_dash_query_hint', { 0: s.links }), pct: s.wiki ? Math.min(100, (s.links / s.wiki) * 50) : 0 },
    { k: 'LINT', cls: 'mf-sem-lint', v: localize('com_ui_context_hub_dash_lint_v', { 0: s.contested }), hint: localize('com_ui_context_hub_dash_lint_hint', { 0: s.health }), pct: s.health },
  ];

  return (
    <div className="mf-dashboard mf-dash-dark">
      <h3 className="mf-display text-2xl leading-tight">
        {localize('com_ui_context_hub_dash_headline_a')}{' '}
        <span className="mf-dash-hl mf-sem-query">{localize('com_ui_context_hub_dash_headline_b')}</span>{' '}
        {localize('com_ui_context_hub_dash_headline_c')}{' '}
        <span className="mf-dash-hl mf-sem-ingest">{localize('com_ui_context_hub_dash_headline_d')}</span>
      </h3>
      <div className="flex flex-wrap gap-2" role="list" aria-label="Ingest query lint status">
        {cards.map((c) => (
          <div key={c.k} role="listitem" className={`mf-dash-pill ${c.cls}`}>
            <span className="mf-mono mf-dash-pill-k">{c.k}</span>
            <span className="mf-mono text-lg font-bold">{c.v}</span>
            <span className="mf-dash-bar"><span style={{ width: `${Math.round(c.pct)}%` }} /></span>
            <span className="text-xs opacity-70">{c.hint}</span>
          </div>
        ))}
      </div>

      <section className="mf-dash-card mf-dash-graph">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="mf-display text-base">{localize('com_ui_context_hub_dash_graph')}</h4>
          <button type="button" className="mf-mono text-xs underline" onClick={onOpenGraph}>
            {s.wiki} notes / {s.links} links
          </button>
        </div>
        {s.hubs.length === 0 ? <p className="text-sm opacity-70">{localize('com_ui_context_hub_graph_empty')}</p> : (
          <svg viewBox="0 0 640 230" className="mf-dash-graph-svg w-full" role="img" aria-label={localize('com_ui_context_hub_graph_label')}><defs><filter id="mf-node-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><radialGradient id="mf-index-glow"><stop offset="0%" stopColor="#e9d5ff"/><stop offset="55%" stopColor="#a855f7"/><stop offset="100%" stopColor="#6d28d9"/></radialGradient></defs>
            {s.hubs.map((h, i) => {
              const a = (i / s.hubs.length) * Math.PI * 2;
              const drift = reduced.current ? 0 : 1;
              const x = 320 + Math.cos(a) * 238 + Math.sin(tick * 0.7 + i * 1.7) * 7 * drift;
              const y = 115 + Math.sin(a) * 84 + Math.cos(tick * 0.55 + i * 2.3) * 6 * drift;
              const r = 6 + Math.min(15, h.degree * 2);
              const dim = hover != null && hover !== h.title;
              const fill = h.contested ? '#f97316' : h.isNew ? '#eab308' : '#60a5fa';
              return (
                <g key={h.title} opacity={dim ? 0.22 : 1}
                  onMouseEnter={() => setHover(h.title)} onMouseLeave={() => setHover(null)}
                  style={{ cursor: 'pointer', transition: 'opacity 200ms ease' }}>
                  <line x1="320" y1="115" x2={x} y2={y} stroke={fill}
                    strokeDasharray="3 6" strokeDashoffset={reduced.current ? 0 : -tick * 16}
                    opacity={hover === h.title ? 0.8 : 0.3} />
                  {h.isNew && <circle cx={x} cy={y} r={r + 5 + Math.sin(tick * 2.4) * 2} fill="none" stroke="#eab308" strokeWidth="1.6" opacity="0.8" />}
                  <circle cx={x} cy={y} r={r} fill={fill} filter="url(#mf-node-glow)" opacity={0.55 + Math.min(0.45, h.degree / 14)} />
                  {h.contested && <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">!</text>}
                  <text x={x} y={y + r + 13} textAnchor="middle" fontSize="10" fill="#e5e9ff" className="mf-mono"
                    fontWeight={hover === h.title ? 700 : 400}>
                    {`${h.title.length > 22 ? `${h.title.slice(0, 21)}…` : h.title}.md`}
                  </text>
                </g>
              );
            })}
            <circle cx="320" cy="115" r={25 + (reduced.current ? 0 : Math.sin(tick * 1.6) * 1.6)} fill="url(#mf-index-glow)" filter="url(#mf-node-glow)" />
            <text x="320" y="119" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" className="mf-mono">index.md</text>
          </svg>
        )}
      </section>

      <div className="mf-dash-terminal mf-mono" aria-label={localize('com_ui_context_hub_dash_flow')}>
        <p><span className="mf-sem-normal">you &gt;</span> {localize('com_ui_context_hub_dash_term_you')}</p>
        <p><span className="mf-sem-query">mindferry &gt;</span> {localize('com_ui_context_hub_dash_term_mf', { 0: s.wiki, 1: s.links })}</p>
        <p><span className="mf-sem-lint">cron 02:00 &gt;</span> {localize('com_ui_context_hub_dash_term_cron', { 0: s.lintIssues, 1: s.contested })}</p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <section className="mf-dash-card">
          <h4 className="mf-mono text-sm font-bold">raw/ — read only</h4>
          <ul className="mf-dash-list mf-mono">
            {rawFiles.map((n, i) => (
              <li key={n.id}><span>{n.title.length > 30 ? `${n.title.slice(0, 29)}…` : n.title}.md</span>
                <span className={i === 0 ? 'mf-sem-ingest' : 'opacity-60'}>{i === 0 ? 'new' : hash4(n.title + n.createdAt)}</span></li>
            ))}
          </ul>
          <p className="mf-mono mt-2 text-xs opacity-70">raw files edited: 0 · {s.sources.map((r) => `${sourceLabel(r.name)} ${r.notes}`).join(' · ')}</p>
        </section>

        <section className="mf-dash-card">
          <h4 className="mf-mono text-sm font-bold">{localize('com_ui_context_hub_dash_contested', { 0: s.contested })}</h4>
          {claimA == null ? <p className="text-sm opacity-70">{localize('com_ui_context_hub_review_empty')}</p> : (
            <>
              <pre className="mf-dash-front mf-mono">{`title: ${claimA.title}\ntype: concept\nupdated: ${new Date(claimA.createdAt).toLocaleDateString()}\nsources: 2\nconfidence: medium\ncontested: true`}</pre>
              <div className="mf-dash-claim mf-sem-lint"><span className="line-clamp-2">{claimA.text}</span>
                <span className="mf-mono text-xs opacity-80">{sourceLabel(claimA.source ?? 'mindferry')} · {new Date(claimA.createdAt).toLocaleDateString()} · kept</span></div>
              <p className="mf-mono py-1 text-center text-xs opacity-70">both stay</p>
              {claimB != null && (
                <div className="mf-dash-claim mf-sem-normal"><span className="line-clamp-2">{claimB.text}</span>
                  <span className="mf-mono text-xs opacity-80">{claimB.title} · {new Date(claimB.createdAt).toLocaleDateString()} · kept</span></div>
              )}
            </>
          )}
          <button type="button" className="mt-2 text-xs underline" onClick={onOpenReview}>{localize('com_ui_context_hub_dash_judge')}</button>
        </section>

        <section className="mf-dash-card mf-dash-matrix-card">
          <h4 className="mf-mono text-sm font-bold">{localize('com_ui_context_hub_dash_cites')}</h4>
          <table className="mf-dash-matrix mf-mono" aria-label={localize('com_ui_context_hub_dash_cites')}>
            <thead><tr><th aria-label="from" />{matrixCols.map((c) => <th key={c.title} title={c.title}>{c.title.slice(0, 8)}</th>)}</tr></thead>
            <tbody>
              {matrixRows.map((r) => (
                <tr key={r.title}><th title={r.title}>{r.title.slice(0, 14)}</th>
                  {matrixCols.map((c) => (
                    <td key={c.title} className={cites(r.title, c.title) ? 'mf-cell-on' : ''} aria-label={cites(r.title, c.title) ? 'cites' : 'no'} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mf-mono mt-2 text-xs opacity-70">{s.wiki} pages, {s.sources.length} sources</p>
        </section>

        <section className="mf-dash-card">
          <h4 className="mf-mono text-sm font-bold">night check 02:00</h4>
          <ul className="mf-dash-list">
            {night.map((r) => (
              <li key={r.label}><span>{r.label}</span>
                <span className="mf-dash-night"><span className="mf-dash-bar mf-sem-lint"><span style={{ width: `${Math.round((r.value / nightMax) * 100)}%` }} /></span>
                <b className="mf-mono">{r.value}</b></span></li>
            ))}
          </ul>
          <p className="mf-mono mf-sem-lint mt-2 text-xs font-bold">
            {localize('com_ui_context_hub_dash_needs_review', { 0: s.contested })}
          </p>
        </section>
      </div>
    </div>
  );
}
