import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Spinner } from '@librechat/client';
import { contextHubMcpEndpoint } from 'librechat-data-provider';
import type { THubNote, THubSyncSource } from 'librechat-data-provider';
import type { CSSProperties, ReactNode } from 'react';
import type { Look } from './neon/Theme';
import type { Row } from './neon/Panel';
import {
  useGetStartupConfig,
  useHubNotebooksQuery,
  useHubAgentNetworkQuery,
  useLibraryDocumentsQuery,
} from '~/data-provider';
import { formatDay, noteTopic, trim } from './neon/format';
import Theme, { DEFAULT_LOOK } from './neon/Theme';
import { dashboardStats } from './dashboardStats';
import { STATUS_LABELS } from './factory/model';
import { Panel, Rows } from './neon/Panel';
import { sourceLabel } from './surface';
import { useLocalize } from '~/hooks';
import Header from './neon/Header';
import Ticker from './neon/Ticker';
import Hero from './neon/Hero';

type DashboardTarget = 'agents' | 'graph' | 'notebooks' | 'notes' | 'review' | 'sync';

type Props = {
  notes: THubNote[];
  syncSources: THubSyncSource[];
  threadCount: number;
  isLoading: boolean;
  isError: boolean;
  isSyncLoading?: boolean;
  isSyncError?: boolean;
  onOpen: (tab: DashboardTarget) => void;
};

const PANEL_ROWS = 6;

const API_REFERENCE = `GET /api/hub/notes
GET /api/hub/notebooks
GET /api/hub/agents
GET /api/hub/sync-status
MCP search_context
MCP get_thread
MCP read_notes
MCP append_note`;

function vaultRows(notes: THubNote[]): Row[] {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const topic = noteTopic(note);
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, PANEL_ROWS)
    .map(([topic, count]) => ({ id: topic, label: topic, value: String(count) }));
}

/**
 * The Second Brain dashboard, built to docs/second-brain-design.md. Every figure comes from the
 * hub; a request that is loading or failed says so in its own panel, so it never reads as zero.
 */
export default function HubDashboard({
  notes,
  syncSources,
  threadCount,
  isLoading,
  isError,
  isSyncLoading = false,
  isSyncError = false,
  onOpen,
}: Props) {
  const localize = useLocalize();
  const network = useHubAgentNetworkQuery();
  const notebooks = useHubNotebooksQuery();
  const { data: startupConfig } = useGetStartupConfig();
  const libraryEnabled = startupConfig?.libraryEnabled === true;
  const clips = useLibraryDocumentsQuery(
    { kind: 'article', sort: 'created', limit: 5 },
    { enabled: libraryEnabled },
  );
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  const stats = useMemo(
    () => dashboardStats(notes, syncSources, threadCount),
    [notes, syncSources, threadCount],
  );
  const wiki = useMemo(
    () =>
      notes.filter(
        (note) => note.source !== 'agent-network' && (note.status ?? 'approved') === 'approved',
      ),
    [notes],
  );
  const vault = useMemo(() => vaultRows(wiki), [wiki]);

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }
  if (isError) {
    return (
      <p className="py-6 text-center text-sm" role="alert">
        {localize('com_ui_context_hub_browse_notes_load_error')}
      </p>
    );
  }

  const agents = network.data?.agents ?? [];
  const tasks = network.data?.tasks ?? [];
  const reviewCount = tasks.filter((task) => task.status === 'review').length;
  const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;

  const body = (
    state: { isLoading: boolean; isError: boolean },
    rows: Row[],
    empty: string,
  ): ReactNode => {
    if (state.isError) {
      return (
        <p className="nd-pink" role="alert">
          {localize('com_ui_context_hub_nd_load_failed')}
        </p>
      );
    }
    if (state.isLoading) {
      return <p className="nd-note">{localize('com_ui_context_hub_nd_loading')}</p>;
    }
    return rows.length === 0 ? <p className="nd-note">{empty}</p> : <Rows rows={rows} />;
  };

  const open = (tab: DashboardTarget, label: string) => (
    <div className="nd-actions">
      <Button size="sm" variant="outline" onClick={() => onOpen(tab)}>
        {label}
      </Button>
    </div>
  );

  const taskFeed = tasks.map((task) => ({
    id: `task-${task.id}`,
    at: Date.parse(task.updatedAt) || 0,
    text: `${nameOf(task.assignee)} · ${trim(task.title, 72)} · ${localize(
      STATUS_LABELS[task.status],
    )}`,
  }));
  const noteFeed = wiki.map((note) => ({
    id: `note-${note.id}`,
    at: Date.parse(note.createdAt) || 0,
    text: `${noteTopic(note)} · ${trim(note.title, 72)} · ${formatDay(note.createdAt)}`,
  }));
  const latest = [...taskFeed, ...noteFeed]
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
    .map(({ id, text }) => ({ id, text }));

  const style = {
    '--nd-glow': String(look.glow / 100),
    '--nd-pad': `${(0.6 + look.density / 125).toFixed(2)}rem`,
    '--nd-filter': look.hue === 0 ? 'none' : `hue-rotate(${look.hue}deg)`,
  } as CSSProperties;

  return (
    <div className="nd dark" style={style}>
      <div className="nd-body">
        <Header
          brand={['MINDFERRY', 'SECOND BRAIN']}
          subtitle={localize('com_ui_context_hub_dash_nd_sub')}
          stats={[
            { label: localize('com_ui_context_hub_dash_nd_notes'), value: stats.wiki },
            { label: localize('com_ui_context_hub_dash_nd_links'), value: stats.links },
            {
              label: localize('com_ui_context_hub_dash_nd_agents'),
              value: network.data == null ? '–' : agents.length,
              live: reviewCount > 0,
            },
            {
              label: localize('com_ui_context_hub_dash_nd_orphans'),
              value: stats.orphans,
              live: stats.contested > 0,
            },
          ]}
        />
        <Hero
          hubs={stats.hubs.slice(0, look.cards)}
          notes={stats.wiki}
          links={stats.links}
          onOpenGraph={() => onOpen('graph')}
        />
        <div className="nd-panels">
          <Panel title={localize('com_ui_context_hub_nd_panel_vault')} count={stats.wiki}>
            {body(
              { isLoading: false, isError: false },
              vault,
              localize('com_ui_context_hub_nd_no_notes'),
            )}
            {open('notes', localize('com_ui_context_hub_nd_open_notes'))}
          </Panel>
          <Panel
            title={localize('com_ui_context_hub_nd_panel_agents')}
            count={network.data == null ? undefined : agents.length}
            live={reviewCount > 0}
          >
            {body(
              network,
              agents.slice(0, PANEL_ROWS).map((agent) => ({
                id: agent.id,
                label: agent.name,
                value: agent.status,
              })),
              localize('com_ui_context_hub_nd_no_agents'),
            )}
            {network.data != null && (
              <p className={reviewCount > 0 ? 'nd-pink' : 'nd-note'}>
                {localize('com_ui_context_hub_nd_agent_load', { 0: tasks.length, 1: reviewCount })}
              </p>
            )}
            {open('agents', localize('com_ui_context_hub_nd_open_agents'))}
          </Panel>
          <Theme look={look} onChange={setLook} />
          <Panel
            title={localize('com_ui_context_hub_nd_panel_sync')}
            count={isSyncLoading || isSyncError ? undefined : syncSources.length}
          >
            {body(
              { isLoading: isSyncLoading, isError: isSyncError },
              syncSources.slice(0, PANEL_ROWS).map((row) => ({
                id: row.source,
                label: sourceLabel(row.source),
                value: `${row.notes} · ${row.health}`,
              })),
              localize('com_ui_context_hub_nd_no_sync'),
            )}
            {open('sync', localize('com_ui_context_hub_nd_open_sync'))}
          </Panel>
          <Panel
            title={localize('com_ui_context_hub_nd_panel_health')}
            count={`${stats.health}%`}
            live={stats.contested > 0}
          >
            <Rows
              rows={[
                {
                  id: 'orphans',
                  label: localize('com_ui_context_hub_dash_orphans'),
                  value: String(stats.orphans),
                },
                {
                  id: 'broken',
                  label: localize('com_ui_context_hub_dash_broken'),
                  value: String(stats.unresolved),
                },
                {
                  id: 'stale',
                  label: localize('com_ui_context_hub_dash_stale'),
                  value: String(stats.stale),
                },
                {
                  id: 'contested',
                  label: localize('com_ui_context_hub_dash_contested_short'),
                  value: String(stats.contested),
                },
              ]}
            />
            {stats.contested > 0 && open('review', localize('com_ui_context_hub_dash_judge'))}
          </Panel>
          <Panel title={localize('com_ui_context_hub_nd_panel_clipper')}>
            {libraryEnabled ? (
              <>
                {body(
                  clips,
                  (clips.data?.documents ?? []).map((clip) => ({
                    id: clip.id,
                    label: trim(clip.title, 48),
                    value: formatDay(clip.createdAt),
                  })),
                  localize('com_ui_context_hub_nd_no_clips'),
                )}
                <div className="nd-actions">
                  <Button size="sm" variant="outline" asChild>
                    <Link to="/library">{localize('com_ui_context_hub_nd_open_library')}</Link>
                  </Button>
                </div>
              </>
            ) : (
              <p className="nd-note">{localize('com_ui_context_hub_nd_library_off')}</p>
            )}
          </Panel>
          <Panel
            title={localize('com_ui_context_hub_nd_panel_notebooks')}
            count={notebooks.data == null ? undefined : (notebooks.data.notebooks ?? []).length}
          >
            {body(
              notebooks,
              (notebooks.data?.notebooks ?? []).slice(0, PANEL_ROWS).map((book) => ({
                id: book.topic,
                label: trim(book.topic, 48),
                value: String(book.noteCount),
              })),
              localize('com_ui_context_hub_nd_no_notebooks'),
            )}
            {open('notebooks', localize('com_ui_context_hub_nd_open_notebooks'))}
          </Panel>
          <Panel title={localize('com_ui_context_hub_nd_panel_api')}>
            <p className="nd-label">{localize('com_ui_context_hub_endpoint')}</p>
            <code className="nd-code">{contextHubMcpEndpoint()}</code>
            <pre className="nd-code">{API_REFERENCE}</pre>
          </Panel>
        </div>
        <Ticker items={latest} />
      </div>
    </div>
  );
}
