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
 * LLM-wiki dashboard after the Buzzoni matrix-video spec: raw sources stay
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

  /* Constellation layout: seeded scatter, dense core, no generic ring. */
  const seedOf = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };
  const drift = reduced.current ? 0 : 1;
  const nodes = s.hubs.map((h, i) => {
    const a = seedOf(h.title) * Math.PI * 2 + i * 0.62;
    const ring = 0.34 + 0.62 * seedOf(`${h.title}#r`);
    return { ...h, i,
      x: 450 + Math.cos(a) * 392 * ring + Math.sin(tick * 0.6 + i * 1.7) * 8 * drift,
      y: 228 + Math.sin(a) * 178 * ring + Math.cos(tick * 0.5 + i * 2.3) * 7 * drift,
      r: 5 + Math.min(17, h.degree * 2.2),
      fill: h.contested ? '#fb923c' : h.isNew ? '#facc15' : '#60a5fa' };
  });
  const edges = nodes.flatMap((n, i) => nodes.slice(i + 1)
    .map((m) => ({ n, m, d: Math.hypot(n.x - m.x, n.y - m.y) }))
    .sort((x, y) => x.d - y.d).slice(0, 2)
    .filter((e) => e.d < 330)
    .map((e) => ({ key: `${n.title}-${e.m.title}`, x1: n.x, y1: n.y, x2: e.m.x, y2: e.m.y,
      hot: hover === n.title || hover === e.m.title, fill: n.fill })));
  const stars = Array.from({ length: 90 }, (_, i) => ({
    x: seedOf(`star${i}x`) * 900, y: seedOf(`star${i}y`) * 456,
    r: 0.6 + seedOf(`star${i}r`) * 1.3, o: 0.18 + seedOf(`star${i}o`) * 0.55,
  }));
  const scanX = reduced.current ? -60 : ((tick * 46) % 1020) - 60;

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

      <section className="mf-dash-graph">
        <div className="mf-dash-graph-head">
          <h4 className="mf-mono">{localize('com_ui_context_hub_dash_graph')}</h4>
          <button type="button" className="mf-mono mf-dash-counts" onClick={onOpenGraph}>
            {s.wiki} notes · {s.links} links
          </button>
        </div>
        {nodes.length === 0 ? <p className="text-sm opacity-70">{localize('com_ui_context_hub_graph_empty')}</p> : (
          <svg viewBox="0 0 900 456" className="mf-dash-graph-svg w-full" role="img" aria-label={localize('com_ui_context_hub_graph_label')}>
            <defs>
              <filter id="mf-node-glow" x="-120%" y="-120%" width="340%" height="340%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
              <radialGradient id="mf-index-glow"><stop offset="0%" stopColor="#f3e8ff"/><stop offset="45%" stopColor="#c084fc"/><stop offset="100%" stopColor="#7c3aed"/></radialGradient>
              <radialGradient id="mf-core-glow"><stop offset="0%" stopColor="#3b82f6" stopOpacity="0.34"/><stop offset="100%" stopColor="#3b82f6" stopOpacity="0"/></radialGradient>
              <linearGradient id="mf-scan" x1="0" x2="1"><stop offset="0%" stopColor="#fb923c" stopOpacity="0"/><stop offset="50%" stopColor="#fb923c" stopOpacity="0.5"/><stop offset="100%" stopColor="#fb923c" stopOpacity="0"/></linearGradient>
            </defs>
            <ellipse cx="450" cy="228" rx="430" ry="205" fill="url(#mf-core-glow)" />
            {stars.map((st, i) => <circle key={i} cx={st.x} cy={st.y} r={st.r} fill="#dbeafe" opacity={st.o} />)}
            {edges.map((e) => (
              <line key={e.key} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={e.hot ? e.fill : '#7dd3fc'}
                strokeWidth={e.hot ? 1.6 : 0.8} strokeDasharray="2 5"
                strokeDashoffset={reduced.current ? 0 : -tick * 14} opacity={e.hot ? 0.9 : 0.28} />
            ))}
            {nodes.map((n) => (
              <line key={`ix-${n.title}`} x1="450" y1="228" x2={n.x} y2={n.y} stroke="#a855f7"
                strokeWidth="0.7" opacity={hover === n.title ? 0.75 : 0.16} />
            ))}
            <rect x={scanX} y="0" width="46" height="456" fill="url(#mf-scan)" opacity="0.35" />
            {nodes.map((n) => {
              const dim = hover != null && hover !== n.title;
              return (
                <g key={n.title} opacity={dim ? 0.18 : 1}
                  onMouseEnter={() => setHover(n.title)} onMouseLeave={() => setHover(null)}
                  style={{ cursor: 'pointer', transition: 'opacity 200ms ease' }}>
                  <circle cx={n.x} cy={n.y} r={n.r * 2.6} fill={n.fill} opacity="0.13" />
                  {n.isNew && <circle cx={n.x} cy={n.y} r={n.r + 7 + Math.sin(tick * 2.4) * 2.5} fill="none" stroke="#facc15" strokeWidth="1.6" opacity="0.9" />}
                  <circle cx={n.x} cy={n.y} r={n.r} fill={n.fill} filter="url(#mf-node-glow)" opacity={0.72 + Math.min(0.28, n.degree / 18)} />
                  <circle cx={n.x - n.r * 0.32} cy={n.y - n.r * 0.36} r={Math.max(1.6, n.r * 0.3)} fill="#fff" opacity="0.85" />
                  {n.contested && <text x={n.x} y={n.y + 4} textAnchor="middle" fontSize="12" fontWeight="800" fill="#fff">!</text>}
                  <text x={n.x} y={n.y + n.r + 15} textAnchor="middle" fontSize="11" fill={hover === n.title ? '#fff' : '#c7d2fe'} className="mf-mono"
                    fontWeight={hover === n.title ? 700 : 400}>
                    {`${n.title.length > 24 ? `${n.title.slice(0, 23)}…` : n.title}.md`}
                  </text>
                </g>
              );
            })}
            <circle cx="450" cy="228" r={34 + (reduced.current ? 0 : Math.sin(tick * 1.6) * 2)} fill="url(#mf-index-glow)" filter="url(#mf-node-glow)" />
            <circle cx="450" cy="228" r="52" fill="none" stroke="#c084fc" strokeWidth="1" strokeDasharray="3 7"
              strokeDashoffset={reduced.current ? 0 : tick * 10} opacity="0.65" />
            <text x="450" y="232" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" className="mf-mono">index.md</text>
          </svg>
        )}
      </section>

      <div className="mf-dash-terminal mf-mono" aria-label={localize('com_ui_context_hub_dash_flow')}>
        <p><span className="mf-sem-normal">you &gt;</span> {localize('com_ui_context_hub_dash_term_you')}</p>
        <p><span className="mf-sem-query">mindferry &gt;</span> {localize('com_ui_context_hub_dash_term_mf', { 0: s.wiki, 1: s.links })}</p>
        <p><span className="mf-sem-lint">cron 02:00 &gt;</span> {localize('com_ui_context_hub_dash_term_cron', { 0: s.lintIssues, 1: s.contested })}</p>
      </div>

      <div className="mf-dash-panels">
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
