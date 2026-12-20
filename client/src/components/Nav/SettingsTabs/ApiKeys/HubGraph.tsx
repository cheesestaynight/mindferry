import { useMemo, useState } from 'react';
import type { THubNote } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

/** Obsidian-style graph: notes as nodes on a ring, wikilinks as edges. Click a node to focus its neighbours. */
export default function HubGraph({ notes }: { notes: THubNote[] }) {
  const localize = useLocalize();
  const [focus, setFocus] = useState<string | null>(null);
  const { nodes, edges } = useMemo(() => {
    const linked = notes.filter(
      (n) => (n.links?.outgoing.length ?? 0) + (n.links?.backlinks.length ?? 0) > 0,
    );
    const shown = (linked.length > 0 ? linked : notes).slice(0, 80);
    const byTitle = new Map(shown.map((n) => [n.title.toLowerCase(), n]));
    const cx = 300;
    const cy = 210;
    const r = Math.min(190, 60 + shown.length * 4);
    const nodes = shown.map((note, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, shown.length);
      return { note, x: cx + r * Math.cos(a), y: cy + r * 0.78 * Math.sin(a) };
    });
    const pos = new Map(nodes.map((n) => [n.note.id, n]));
    const edges: Array<{ from: string; to: string }> = [];
    for (const n of shown) {
      for (const t of n.links?.outgoing ?? []) {
        const target = byTitle.get(t.toLowerCase());
        if (target && target.id !== n.id) edges.push({ from: n.id, to: target.id });
      }
    }
    return { nodes, edges, pos };
  }, [notes]);
  if (nodes.length === 0) {
    return <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_graph_empty')}</p>;
  }
  const pos = new Map(nodes.map((n) => [n.note.id, n]));
  const neighbours = new Set<string>();
  if (focus) {
    neighbours.add(focus);
    edges.forEach((e) => {
      if (e.from === focus) neighbours.add(e.to);
      if (e.to === focus) neighbours.add(e.from);
    });
  }
  return (
    <div>
      <svg viewBox="0 0 600 420" className="w-full" role="img" aria-label={localize('com_ui_context_hub_graph_label')}>
        {edges.map((e, i) => {
          const a = pos.get(e.from)!;
          const b = pos.get(e.to)!;
          const dim = focus != null && !(neighbours.has(e.from) && neighbours.has(e.to));
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" className="text-text-tertiary" strokeOpacity={dim ? 0.08 : 0.45} />;
        })}
        {nodes.map(({ note, x, y }) => (
          <g key={note.id} onClick={() => setFocus(focus === note.id ? null : note.id)} className="cursor-pointer">
            <circle cx={x} cy={y} r={focus === note.id ? 8 : 5} className="fill-current text-text-primary" opacity={focus && !neighbours.has(note.id) ? 0.25 : 1} />
            <title>{note.title}</title>
            {(focus === note.id || nodes.length <= 24) && (
              <text x={x + 8} y={y + 3} fontSize="10" className="fill-current text-text-secondary">
                {note.title.length > 28 ? `${note.title.slice(0, 28)}…` : note.title}
              </text>
            )}
          </g>
        ))}
      </svg>
      <p className="text-text-secondary text-xs">
        {localize('com_ui_context_hub_graph_hint', { 0: nodes.length, 1: edges.length })}
      </p>
    </div>
  );
}
