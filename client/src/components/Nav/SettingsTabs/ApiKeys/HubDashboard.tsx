import { useEffect, useMemo, useState } from 'react';
import { Spinner } from '@librechat/client';
import type { THubNote, THubSyncSource } from 'librechat-data-provider';
import { useHubAgentNetworkQuery, useHubNotebooksQuery } from '~/data-provider';
import { dashboardStats } from './dashboardStats';
import { sourceLabel } from './surface';
import { useLocalize } from '~/hooks';

type Props = {
  notes: THubNote[]; syncSources: THubSyncSource[]; threadCount: number;
  isLoading: boolean; isError: boolean; onOpenReview: () => void; onOpenGraph: () => void;
};

const trunc = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const day = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });

/**
 * Neon Dusk dashboard (demo poster layout): dark stage, pink live accents,
 * lavender structure, square hairline panels, mono labels. Every figure is
 * real hub data (notes, sync, agents, notebooks); theme sliders only change
 * presentation. Featured callout cycles under user control (prev/next/pause).
 */
export default function HubDashboard({ notes, syncSources, threadCount, isLoading, isError, onOpenReview, onOpenGraph }: Props) {
  const localize = useLocalize();
  const agentsQuery = useHubAgentNetworkQuery();
  const booksQuery = useHubNotebooksQuery();
  const s = useMemo(() => dashboardStats(notes, syncSources, threadCount), [notes, syncSources, threadCount]);
  const [hue, setHue] = useState(0);
  const [glow, setGlow] = useState(70);
  const [density, setDensity] = useState(50);
  const [graphCount, setGraphCount] = useState(8);
  const [featIdx, setFeatIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  const wiki = useMemo(
    () => notes.filter((n) => n.source !== 'agent-network' && (n.status ?? 'approved') === 'approved'),
    [notes],
  );
  const featured = useMemo(
    () => [...wiki].sort((a, b) =>
      ((b.links?.backlinks.length ?? 0) + (b.links?.outgoing.length ?? 0)) -
      ((a.links?.backlinks.length ?? 0) + (a.links?.outgoing.length ?? 0))).slice(0, 5),
    [wiki],
  );
  useEffect(() => {
    if (paused || reduced || featured.length < 2) return undefined;
    const id = window.setInterval(() => setFeatIdx((i) => (i + 1) % featured.length), 6000);
    return () => window.clearInterval(id);
  }, [paused, reduced, featured.length]);

  if (isLoading) return <div className="flex justify-center py-10"><Spinner className="h-6 w-6" /></div>;
  if (isError) return <p className="py-6 text-center text-sm">{localize('com_ui_context_hub_browse_notes_load_error')}</p>;

  const agents = agentsQuery.data?.agents ?? [];
  const tasks = agentsQuery.data?.tasks ?? [];
  const books = booksQuery.data?.notebooks ?? [];
  const feat = featured[Math.min(featIdx, Math.max(0, featured.length - 1))];
  const cards = s.hubs.slice(0, graphCount);
  const byCat = new Map<string, number>();
  for (const n of wiki) byCat.set(n.category ?? sourceLabel(n.source ?? 'mindferry'), (byCat.get(n.category ?? sourceLabel(n.source ?? 'mindferry')) ?? 0) + 1);
  const vault = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const recent = [...wiki].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5);
  const ticker = tasks.length > 0
    ? [...tasks].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 8)
        .map((t) => `${agents.find((a) => a.id === t.assignee)?.name ?? t.assignee} · ${t.title} · ${t.status.replace('_', ' ')}`)
    : agents.map((a) => `${a.name} · ${a.status}`);
  const pad = 0.55 + density / 100;
  const style = {
    '--nd-glow': String(glow / 100),
    '--nd-pad': `${pad.toFixed(2)}rem`,
    filter: hue === 0 ? undefined : `hue-rotate(${hue}deg)`,
  } as React.CSSProperties;

  const slider = (label: string, value: number, set: (v: number) => void, min: number, max: number) => (
    <label className="nd-slider">
      <span>{label}<b>{value}</b></span>
      <input type="range" min={min} max={max} value={value} aria-label={label}
        onChange={(e) => set(Number(e.target.value))} />
    </label>
  );
  const panel = (title: string, body: React.ReactNode, live = false) => (
    <section className="nd-panel">
      <h4 className="nd-panel-head"><span className={live ? 'nd-dot nd-dot-live' : 'nd-dot'} aria-hidden="true" />{title}</h4>
      {body}
    </section>
  );
  const rows = (items: Array<[string, string]>) => (
    <ul className="nd-rows">{items.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}</ul>
  );

  return (
    <div className="nd" style={style}>
      <header className="nd-header">
        <div>
          <p className="nd-brand">MINDFERRY <span>/</span> SECOND BRAIN</p>
          <p className="nd-sub">{localize('com_ui_context_hub_dash_nd_sub')}</p>
        </div>
        <dl className="nd-stats">
          {[
            [localize('com_ui_context_hub_dash_nd_notes'), s.wiki],
            [localize('com_ui_context_hub_dash_nd_links'), s.links],
            [localize('com_ui_context_hub_dash_nd_agents'), agents.length],
            [localize('com_ui_context_hub_dash_nd_orphans'), s.orphans],
          ].map(([k, v]) => (
            <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </header>
      <div className="nd-rule" aria-hidden="true" />

      <section className="nd-stage" aria-label={localize('com_ui_context_hub_dash_graph')}>
        <svg className="nd-web" viewBox="0 0 1000 460" preserveAspectRatio="none" aria-hidden="true">
          {cards.map((c, i) => {
            const a = (i / Math.max(1, cards.length)) * Math.PI * 2 - Math.PI / 2;
            const x = 500 + Math.cos(a) * 400; const y = 230 + Math.sin(a) * 175;
            return (
              <g key={c.title}>
                <line x1="500" y1="230" x2={x} y2={y} className="nd-spoke" />
                <circle cx={x} cy={y} r="3.5" className={c.contested ? 'nd-node-live' : 'nd-node'} />
              </g>
            );
          })}
        </svg>
        <div className="nd-core" aria-hidden="true"><span className="nd-crystal" /><span className="nd-core-label">index.md</span></div>
        {cards.map((c, i) => {
          const a = (i / Math.max(1, cards.length)) * Math.PI * 2 - Math.PI / 2;
          const left = 50 + Math.cos(a) * 40; const top = 50 + Math.sin(a) * 38;
          const note = wiki.find((n) => n.title === c.title);
          return (
            <article key={c.title} className={`nd-card${c.contested ? ' nd-card-live' : ''}`}
              style={{ left: `${left}%`, top: `${top}%` }}>
              <h5>{trunc(c.title, 34)}</h5>
              <p>{note ? trunc(note.text.replace(/\s+/g, ' '), 72) : ''}</p>
              <span className="nd-pill">{note?.category ?? sourceLabel(note?.source ?? 'mindferry')}</span>
              <span className="nd-card-meta">{c.degree} links{c.isNew ? ' · new' : ''}</span>
            </article>
          );
        })}
        {feat != null && (
          <aside className="nd-featured" aria-live={paused || reduced ? 'polite' : 'off'}>
            <p className="nd-featured-head">{localize('com_ui_context_hub_dash_nd_featured')}</p>
            <h5>{trunc(feat.title, 60)}</h5>
            <p className="nd-featured-text">{trunc(feat.text.replace(/\s+/g, ' '), 180)}</p>
            <p className="nd-card-meta">
              {sourceLabel(feat.source ?? 'mindferry')} · {day(feat.createdAt)} ·{' '}
              {(feat.links?.outgoing.length ?? 0) + (feat.links?.backlinks.length ?? 0)} links
            </p>
            <div className="nd-featured-controls">
              <button type="button" aria-label={localize('com_ui_context_hub_dash_nd_prev')}
                onClick={() => setFeatIdx((i) => (i - 1 + featured.length) % featured.length)}>←</button>
              <button type="button" aria-pressed={paused}
                onClick={() => setPaused((p) => !p)}>
                {localize(paused ? 'com_ui_context_hub_dash_nd_resume' : 'com_ui_context_hub_dash_nd_pause')}
              </button>
              <button type="button" aria-label={localize('com_ui_context_hub_dash_nd_next')}
                onClick={() => setFeatIdx((i) => (i + 1) % featured.length)}>→</button>
              <span>{Math.min(featIdx, featured.length - 1) + 1}/{featured.length}</span>
            </div>
          </aside>
        )}
        <button type="button" className="nd-open-graph" onClick={onOpenGraph}>
          {localize('com_ui_context_hub_dash_open_graph', { 0: s.wiki, 1: s.links })}
        </button>
      </section>


      <section className="nd-factory" aria-label={localize('com_ui_context_hub_dash_nd_factory')}>
        <div className="nd-factory-head">
          <h4 className="nd-panel-head"><span className="nd-dot nd-dot-live" aria-hidden="true" />
            {localize('com_ui_context_hub_dash_nd_factory')}</h4>
          <ol className="nd-pipeline">
            {['INGEST', 'TRIAGE', 'BUILD', 'REVIEW', 'SHIP'].map((stage, i) => (
              <li key={stage} className={i === 3 && s.contested + tasks.filter((t) => t.status === 'review').length > 0 ? 'nd-stage-live' : ''}>
                {stage}{i < 4 && <span aria-hidden="true"> →</span>}
              </li>
            ))}
          </ol>
        </div>
        <div className="nd-kanban">
          {(['todo', 'in_progress', 'review', 'done'] as const).map((col) => {
            const colTasks = tasks.filter((t) => t.status === col);
            return (
              <div key={col} className={`nd-col${col === 'review' ? ' nd-col-live' : ''}`}>
                <h5>{col.replace('_', ' ').toUpperCase()}<b>{colTasks.length}</b></h5>
                {colTasks.length === 0
                  ? <p className="nd-empty">{localize('com_ui_context_hub_dash_nd_empty_col')}</p>
                  : colTasks.slice(0, 4).map((t) => (
                    <article key={t.id} className="nd-task">
                      <p>{trunc(t.title, 64)}</p>
                      <span className="nd-card-meta">
                        {agents.find((a) => a.id === t.assignee)?.name ?? t.assignee} · {day(t.updatedAt)}
                        {t.evidence.length > 0 ? ` · ${t.evidence.length} evidence` : ''}
                      </span>
                    </article>
                  ))}
              </div>
            );
          })}
        </div>
      </section>

      <div className="nd-panels">
        {panel('VAULT', rows(vault.map(([k, v]) => [trunc(k, 26), String(v)])))}
        {panel('AGENTS', agents.length === 0
          ? <p className="nd-empty">{localize('com_ui_context_hub_dash_nd_loading')}</p>
          : rows(agents.slice(0, 6).map((a) => [a.name, a.status])), true)}
        {panel('THEME', (
          <div>
            {slider(localize('com_ui_context_hub_dash_nd_hue'), hue, setHue, -60, 60)}
            {slider(localize('com_ui_context_hub_dash_nd_glow'), glow, setGlow, 0, 100)}
            {slider(localize('com_ui_context_hub_dash_nd_density'), density, setDensity, 0, 100)}
            {slider(localize('com_ui_context_hub_dash_nd_graph'), graphCount, setGraphCount, 4, 12)}
          </div>
        ))}
        {panel('SYNC', rows(s.sources.slice(0, 6).map((r) => [sourceLabel(r.name), `${r.notes} · ${r.health}`])))}
        {panel('GRAPH HEALTH', (
          <div>
            {rows([
              [localize('com_ui_context_hub_dash_orphans'), String(s.orphans)],
              [localize('com_ui_context_hub_dash_broken'), String(s.unresolved)],
              [localize('com_ui_context_hub_dash_stale'), String(s.stale)],
              [localize('com_ui_context_hub_dash_contested_short'), String(s.contested)],
            ])}
            <p className="nd-health"><b>{s.health}%</b> {localize('com_ui_context_hub_dash_nd_healthy')}</p>
            {s.contested > 0 && (
              <button type="button" className="nd-link" onClick={onOpenReview}>
                {localize('com_ui_context_hub_dash_judge')} ({s.contested})
              </button>
            )}
          </div>
        ), s.contested > 0)}
        {panel('CLIPPER / RECENT', rows(recent.map((n) => [trunc(n.title, 26), day(n.createdAt)])))}
        {panel('NOTEBOOKS', books.length === 0
          ? <p className="nd-empty">{localize('com_ui_context_hub_dash_nd_loading')}</p>
          : rows(books.slice(0, 6).map((b) => [trunc(b.topic, 26), String(b.noteCount)])))}
        {panel('API / PLUGIN', (
          <pre className="nd-code">{`GET /api/hub/notes
GET /api/hub/notebooks
GET /api/hub/agents
MCP: search_context
     read_notes · append_note`}</pre>
        ))}
      </div>

      {ticker.length > 0 && (
        <footer className="nd-ticker" aria-label={localize('com_ui_context_hub_dash_nd_activity')}>
          <span className="nd-ticker-label">LIVE</span>
          <div className="nd-ticker-viewport">
            <div className={`nd-ticker-track${reduced ? ' nd-ticker-still' : ''}`}>
              {[...ticker, ...ticker].map((t, i) => <span key={i}>{t}</span>)}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
