import { useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { THubNote } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type Pos = { x: number; y: number };
const projectOf = (n: THubNote) => n.category ?? n.source ?? 'Other';

/** Obsidian-style graph: drag nodes, filter by project/category, click to focus neighbours. */
export default function HubGraph({ notes }: { notes: THubNote[] }) {
  const localize = useLocalize();
  const [focus, setFocus] = useState<string | null>(null);
  const [project, setProject] = useState('');
  const [moved, setMoved] = useState<Record<string, Pos>>({});
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const projects = useMemo(() => [...new Set(notes.map(projectOf))].sort(), [notes]);
  const { nodes, edges } = useMemo(() => {
    const pool = project ? notes.filter((n) => projectOf(n) === project) : notes;
    const linked = pool.filter((n) => (n.links?.outgoing.length ?? 0) + (n.links?.backlinks.length ?? 0) > 0);
    const shown = (linked.length > 0 ? linked : pool).slice(0, 80);
    const byTitle = new Map(shown.map((n) => [n.title.toLowerCase(), n]));
    const r = Math.min(190, 60 + shown.length * 4);
    const nodes = shown.map((note, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, shown.length);
      const base = { x: 300 + r * Math.cos(a), y: 210 + r * 0.78 * Math.sin(a) };
      return { note, ...(moved[note.id] ?? base) };
    });
    const edges: Array<{ from: string; to: string }> = [];
    for (const n of shown) for (const t of n.links?.outgoing ?? []) {
      const target = byTitle.get(t.toLowerCase());
      if (target && target.id !== n.id) edges.push({ from: n.id, to: target.id });
    }
    return { nodes, edges };
  }, [notes, project, moved]);
  const pos = new Map(nodes.map((n) => [n.note.id, n]));
  const neighbours = new Set<string>();
  if (focus) { neighbours.add(focus); edges.forEach((e) => { if (e.from === focus) neighbours.add(e.to); if (e.to === focus) neighbours.add(e.from); }); }
  const toSvg = (e: PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: ((e.clientX - rect.left) / rect.width) * 600, y: ((e.clientY - rect.top) / rect.height) * 420 };
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-text-secondary text-xs" htmlFor="hub-graph-project">{localize('com_ui_context_hub_graph_project')}</label>
        <select id="hub-graph-project" value={project} onChange={(e) => { setProject(e.target.value); setFocus(null); }}
          className="border-border-light bg-surface-primary text-text-primary rounded-lg border px-2 py-1 text-sm">
          <option value="">{localize('com_ui_context_hub_browse_filter_all')}</option>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {Object.keys(moved).length > 0 && (
          <button type="button" onClick={() => setMoved({})} className="text-text-secondary hover:text-text-primary text-xs underline underline-offset-2">
            {localize('com_ui_context_hub_graph_reset')}
          </button>
        )}
      </div>
      {nodes.length === 0 ? (
        <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_graph_empty')}</p>
      ) : (
        <svg ref={svgRef} viewBox="0 0 600 420" className="mf-panel border-border-light bg-surface-secondary/40 w-full touch-none rounded-3xl border shadow-sm" role="img" aria-label={localize('com_ui_context_hub_graph_label')}
          onPointerMove={(e) => { if (!drag.current) return; const p = toSvg(e); setMoved((m) => ({ ...m, [drag.current!.id]: { x: Math.max(12, Math.min(588, p.x - drag.current!.dx)), y: Math.max(12, Math.min(408, p.y - drag.current!.dy)) } })); }}
          onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}>
          {edges.map((e, i) => { const a = pos.get(e.from)!; const b = pos.get(e.to)!; const dim = focus != null && !(neighbours.has(e.from) && neighbours.has(e.to));
            const lit = focus != null && neighbours.has(e.from) && neighbours.has(e.to);
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" className={`mf-edge ${lit ? 'text-accent-primary' : 'text-text-tertiary'}`} strokeWidth={lit ? 1.8 : 1} strokeOpacity={dim ? 0.07 : lit ? 0.85 : 0.4} />; })}
          {nodes.map(({ note, x, y }) => (
            <g key={note.id} className="mf-node cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => { const p = toSvg(e); drag.current = { id: note.id, dx: p.x - x, dy: p.y - y }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
              onClick={() => setFocus(focus === note.id ? null : note.id)}>
              {focus === note.id && <circle cx={x} cy={y} r={16} className="fill-current text-accent-primary" opacity={0.16} />}
              <circle cx={x} cy={y} r={focus === note.id ? 9 : 6} className={`fill-current ${focus === note.id || (focus != null && neighbours.has(note.id)) ? 'text-accent-primary' : 'text-text-primary'}`} opacity={focus && !neighbours.has(note.id) ? 0.22 : 1} />
              <title>{note.title}</title>
              {(focus === note.id || (focus != null && neighbours.has(note.id)) || (focus == null && nodes.length <= 14)) && <text x={x + 9} y={y + 3} fontSize="10" className="fill-current text-text-secondary">{note.title.length > 28 ? `${note.title.slice(0, 28)}…` : note.title}</text>}
            </g>
          ))}
        </svg>
      )}
      <p className="text-text-secondary text-xs">{localize('com_ui_context_hub_graph_hint', { 0: nodes.length, 1: edges.length })}</p>
    </div>
  );
}
