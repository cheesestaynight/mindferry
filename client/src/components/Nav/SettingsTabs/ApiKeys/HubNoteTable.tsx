import { useMemo, useState } from 'react';
import type { THubNote } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

type SortKey = 'title' | 'createdAt' | 'links' | 'project';
const projectOf = (n: THubNote) => n.category ?? n.source ?? '';
const linkCount = (n: THubNote) => (n.links?.outgoing.length ?? 0) + (n.links?.backlinks.length ?? 0);

/** Bases-style table: filter by project/category, sort by column. */
export default function HubNoteTable({ notes }: { notes: THubNote[] }) {
  const localize = useLocalize();
  const [project, setProject] = useState('');
  const [sort, setSort] = useState<SortKey>('createdAt');
  const [asc, setAsc] = useState(false);
  const projects = useMemo(() => [...new Set(notes.map(projectOf).filter(Boolean))].sort(), [notes]);
  const rows = useMemo(() => {
    const filtered = project ? notes.filter((n) => projectOf(n) === project) : [...notes];
    const dir = asc ? 1 : -1;
    filtered.sort((a, b) => {
      if (sort === 'title') return dir * a.title.localeCompare(b.title);
      if (sort === 'project') return dir * projectOf(a).localeCompare(projectOf(b));
      if (sort === 'links') return dir * (linkCount(a) - linkCount(b));
      return dir * (Date.parse(a.createdAt) - Date.parse(b.createdAt));
    });
    return filtered;
  }, [notes, project, sort, asc]);
  const head = (key: SortKey, label: string) => (
    <th className="px-3 py-2 text-left font-medium">
      <button type="button" aria-sort={sort === key ? (asc ? 'ascending' : 'descending') : undefined}
        onClick={() => { if (sort === key) setAsc(!asc); else { setSort(key); setAsc(key === 'title'); } }}
        className="hover:text-text-primary">
        {label}{sort === key ? (asc ? ' ↑' : ' ↓') : ''}
      </button>
    </th>
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label className="text-text-secondary text-xs" htmlFor="hub-table-project">{localize('com_ui_context_hub_graph_project')}</label>
        <select id="hub-table-project" value={project} onChange={(e) => setProject(e.target.value)}
          className="border-border-light bg-surface-primary text-text-primary rounded-lg border px-2 py-1 text-sm">
          <option value="">{localize('com_ui_context_hub_browse_filter_all')}</option>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <span className="text-text-tertiary text-xs">{rows.length}</span>
      </div>
      <div className="mf-panel border-border-light overflow-x-auto rounded-2xl border shadow-sm">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-surface-secondary text-text-secondary text-[11px] tracking-wide uppercase">
            <tr>{head('title', localize('com_ui_context_hub_table_title'))}{head('project', localize('com_ui_context_hub_graph_project'))}
              <th className="px-3 py-2 text-left font-medium">{localize('com_ui_context_hub_table_source')}</th>
              {head('links', localize('com_ui_context_hub_table_links'))}{head('createdAt', localize('com_ui_context_hub_table_created'))}</tr>
          </thead>
          <tbody className="divide-border-light divide-y">
            {rows.map((n) => (
              <tr key={n.id} className="mf-row hover:bg-surface-secondary">
                <td className="text-text-primary max-w-[240px] truncate px-3 py-2.5 font-medium" title={n.title}>{n.title}</td>
                <td className="text-text-secondary px-3 py-2">{projectOf(n)}</td>
                <td className="text-text-secondary px-3 py-2">{n.source ?? ''}</td>
                <td className="text-text-secondary px-3 py-2">{linkCount(n)}</td>
                <td className="text-text-secondary px-3 py-2 whitespace-nowrap">{new Date(n.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_empty_notes')}</p>}
      </div>
    </div>
  );
}
