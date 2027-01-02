import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import {
  Tabs,
  Input,
  Button,
  Spinner,
  TabsList,
  TabsContent,
  TabsTrigger,
} from '@librechat/client';
import type {
  THubNote,
  THubContinueRequest,
  THubSurface,
  THubThreadSummary,
  TListHubThreadsResponse,
} from 'librechat-data-provider';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  HUB_SURFACES,
  SURFACE_LABEL_KEYS,
  matchesSurface,
  sourceLabel,
  surfaceOf,
  taxonomyLabel,
} from './surface';
import { useListHubThreadsQuery, useListHubNotesQuery, useCreateHubDailyNoteMutation, useHubAgentNetworkQuery, useHubSyncStatusQuery, useReviewHubNoteMutation } from '~/data-provider';
import HubGraph from './HubGraph';
import HubThreadDetail from './HubThreadDetail';
import HubNoteList from './HubNoteList';
import HubNoteTable from './HubNoteTable';
import HubNotebooks from './HubNotebooks';
import HubAgents from './HubAgents';
import HubDashboard from './HubDashboard';
import { useLocalize } from '~/hooks';
import store from '~/store';

function ThreadRow({ thread, onSelect }: { thread: THubThreadSummary; onSelect: () => void }) {
  const localize = useLocalize();
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="mf-row hover:bg-surface-secondary flex w-full flex-col gap-0.5 px-4 py-3 text-left"
      >
        <span className="text-text-primary text-sm font-medium">{thread.title}</span>
        <span className="text-text-secondary text-xs">
          {localize(SURFACE_LABEL_KEYS[surfaceOf(thread.surface, thread.source)])} · {thread.provider}
          {taxonomyLabel(thread.source, thread.category)
            ? ` · ${taxonomyLabel(thread.source, thread.category)}`
            : ''}{' '}
          ·{' '}
          {new Date(thread.updatedAt).toLocaleString()} ·{' '}
          {localize('com_ui_context_hub_browse_message_count', { 0: thread.messageCount })}
        </span>
        {thread.snippet != null && (
          <span className="text-text-tertiary line-clamp-2 text-xs">{thread.snippet}</span>
        )}
      </button>
    </li>
  );
}

type ThreadsSectionProps = {
  query: string;
  threadsQuery: UseQueryResult<TListHubThreadsResponse>;
  /** Only threads from this archive source, when set. */
  source?: string;
  onSelect: (id: string) => void;
};

/** Early-returns instead of a nested ternary for the loading/error/empty/list states. */
function ThreadsSection({ query, threadsQuery, source, onSelect }: ThreadsSectionProps) {
  const localize = useLocalize();

  if (threadsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner className="text-text-secondary h-6 w-6" />
      </div>
    );
  }
  if (threadsQuery.isError) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm">
        {localize('com_ui_context_hub_browse_load_error')}
      </p>
    );
  }

  const threads = (threadsQuery.data?.threads ?? []).filter(
    (thread) => source === undefined || thread.source === source,
  );
  if (threads.length === 0) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm">
        {localize(
          query
            ? 'com_ui_context_hub_browse_empty_search'
            : 'com_ui_context_hub_browse_empty_threads',
        )}
      </p>
    );
  }

  return (
    <ul className="mf-stagger divide-border-light border-border-light divide-y overflow-hidden rounded-2xl border shadow-sm">
      {threads.map((thread) => (
        <ThreadRow key={thread.id} thread={thread} onSelect={() => onSelect(thread.id)} />
      ))}
    </ul>
  );
}

/** Chats come first: they are what "Continue in chat" works from, and notes are long enough to bury them. */
type ArchiveTab = 'dashboard' | 'chats' | 'notes' | 'notebooks' | 'agents' | 'graph' | 'review' | 'sync';

function matchesQuery(note: THubNote, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  return note.title.toLowerCase().includes(needle) || note.text.toLowerCase().includes(needle);
}

/**
 * The endpoint and model to run a continued chat on: the ones in use in the
 * chat the person has open. Agent and assistant chats are left out — they
 * need an agent or assistant id a plain conversation doesn't have — so the
 * server picks the deployment's default instead.
 */
function continueTargetOf(
  conversation: { endpoint?: string | null; model?: string | null } | null,
): THubContinueRequest | undefined {
  const endpoint = conversation?.endpoint;
  const model = conversation?.model;
  if (!endpoint || !model || isAgentsEndpoint(endpoint) || isAssistantsEndpoint(endpoint)) {
    return undefined;
  }
  return { endpoint, model };
}

/**
 * The archive, for a person who wants to look at what's in it directly,
 * without going through an MCP client — the counterpart to
 * `search_context`/`get_thread`/`read_notes`. Search, a filter by the client
 * a conversation came from, the notes, and one conversation open in full
 * with "Continue in chat". Hosted by the Browse dialog in Settings and by the
 * Archive panel in the sidebar; `onContinued` lets the host tidy up (close
 * itself) once the new chat has been made and opened.
 */
type HubArchiveBrowserProps = {
  onContinued?: () => void;
  /** A search term the host already owns; given, the browser shows no search field of its own. */
  query?: string;
  /** Leave out MindFerry chats that are still in the chat list, for a host that lists those itself. */
  excludeLive?: boolean;
  /** Tab to open on, for deep links such as Agent Network (?tab=agents). */
  initialTab?: ArchiveTab;
};

export default function HubArchiveBrowser({
  onContinued,
  query: hostQuery,
  excludeLive = false,
  initialTab = 'dashboard',
}: HubArchiveBrowserProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const conversation = useRecoilValue(store.conversationByIndex(0));
  const continueTarget = continueTargetOf(conversation);
  const [ownQuery, setOwnQuery] = useState('');
  const query = hostQuery ?? ownQuery;
  const [surface, setSurface] = useState<THubSurface | undefined>(undefined);
  const [source, setSource] = useState<string | undefined>(undefined);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [tab, setTab] = useState<ArchiveTab>(initialTab);
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  const [noteView, setNoteView] = useState<'list' | 'table'>('list');
  const searchRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const clipperHref = `javascript:(()=>{const k=localStorage.getItem('mindferryClipKey')||prompt('MindFerry clip key');if(!k)return;localStorage.setItem('mindferryClipKey',k);const h=document.documentElement.outerHTML.slice(0,500000);fetch('${typeof window !== 'undefined' ? window.location.origin : ''}/api/library/clip',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+k},body:JSON.stringify({url:location.href,html:h})}).then(r=>alert(r.ok?'Clipped to MindFerry':'Clip failed: '+r.status)).catch(e=>alert('Clip failed'))})()`;

  const threadsQuery = useListHubThreadsQuery(
    { q: query || undefined, limit: 50, surface, excludeLive: excludeLive || undefined },
    { keepPreviousData: true },
  );
  const notesQuery = useListHubNotesQuery();
  const syncQuery = useHubSyncStatusQuery();
  const agentsQuery = useHubAgentNetworkQuery();
  const reviewMutation = useReviewHubNoteMutation();
  const dailyMutation = useCreateHubDailyNoteMutation({
    onSuccess: () => setTab('notes'),
  });

  const allNotes = notesQuery.data?.notes ?? [];
  const sources = [
    ...new Set(
      [...allNotes, ...(threadsQuery.data?.threads ?? [])]
        .map((row) => row.source)
        .filter((value): value is string => value != null && value !== 'agent-network'),
    ),
  ].sort();
  // Every tab reads the same filtered set, so a filter button visibly changes
  // the dashboard, graph, review queue and notebooks, not only Notes/Chats.
  const matchesFilters = (
    note: THubNote,
    surfaceFilter: THubSurface | undefined,
    sourceFilter: string | undefined,
  ): boolean =>
    matchesQuery(note, query) &&
    matchesSurface(note.surface, surfaceFilter, note.source) &&
    (sourceFilter === undefined || note.source === sourceFilter);
  const approvedNotes = allNotes.filter(
    (note) => note.source !== 'agent-network' && (note.status ?? 'approved') === 'approved',
  );
  const notes = approvedNotes
    .filter((note) => matchesFilters(note, surface, source))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const filteredNotes = allNotes.filter((note) => matchesFilters(note, surface, source));
  const filterActive = surface !== undefined || source !== undefined || query.trim() !== '';
  const surfaceCount = (option: THubSurface | undefined): number =>
    approvedNotes.filter((note) => matchesFilters(note, option, source)).length;
  const sourceCount = (option: string | undefined): number =>
    approvedNotes.filter((note) => matchesFilters(note, surface, option)).length;
  const visibleThreads = (threadsQuery.data?.threads ?? []).filter(
    (thread) => source === undefined || thread.source === source,
  );
  const threadCount = visibleThreads.length;
  const proposed = allNotes.filter(
    (note) =>
      note.status === 'proposed' &&
      note.source !== 'agent-network' &&
      matchesFilters(note, surface, source),
  );
  const syncSources = (syncQuery.data?.sources ?? []).filter(
    (row) =>
      (source === undefined || row.source === source) &&
      matchesSurface(undefined, surface, row.source),
  );
  const pickSurface = (option: THubSurface | undefined) => {
    setSurface(option);
    if (tab === 'agents') {
      setTab('notes');
    }
  };
  const pickSource = (option: string | undefined) => {
    setSource(option);
    if (tab === 'agents') {
      setTab('notes');
    }
  };
  const openChat = (conversationId: string) => {
    onContinued?.();
    navigate(`/c/${conversationId}`);
  };

  if (selectedThreadId != null) {
    return (
      <HubThreadDetail
        threadId={selectedThreadId}
        onBack={() => setSelectedThreadId(null)}
        continueTarget={continueTarget}
        onContinued={openChat}
      />
    );
  }

  return (
    <div className="mf-rise flex min-h-0 flex-1 flex-col gap-4 px-1 py-1">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-text-primary mf-display text-[28px] font-semibold tracking-tight">{localize('com_ui_context_hub_second_brain_title')}</h2>
          <p className="text-text-secondary text-xs">{localize('com_ui_context_hub_second_brain_hint')}</p>
        </div>
        <a href={clipperHref} draggable onClick={(e) => e.preventDefault()}
          className="mf-lift border-border-light bg-surface-secondary text-text-primary hover:bg-surface-hover rounded-full border px-3.5 py-1.5 text-xs font-medium"
          title={localize('com_ui_context_hub_clipper_hint')}>
          {localize('com_ui_context_hub_clipper_install')}
        </a>
      </div>
      {hostQuery === undefined && (
        <div className="relative">
          <Search
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            ref={searchRef}
            value={query}
            onChange={(event) => setOwnQuery(event.target.value)}
            placeholder={localize('com_ui_context_hub_browse_search_placeholder')}
            className="pr-16 pl-9"
            aria-label={localize('com_ui_search')}
          />
          <kbd className="border-border-light text-text-tertiary pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded border px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
        </div>
      )}
      <div
        role="group"
        aria-label={localize('com_ui_context_hub_browse_filter_label')}
        className="flex flex-wrap gap-2"
      >
        <Button
          variant={surface === undefined ? 'default' : 'outline'}
          size="sm"
          aria-pressed={surface === undefined}
          className="mf-chip"
          onClick={() => pickSurface(undefined)}
        >
          {localize('com_ui_context_hub_browse_filter_all')} · {surfaceCount(undefined)}
        </Button>
        {HUB_SURFACES.map((option) => (
          <Button
            key={option}
            variant={surface === option ? 'default' : 'outline'}
            size="sm"
            aria-pressed={surface === option}
            className="mf-chip"
            onClick={() => pickSurface(option)}
          >
            {localize(SURFACE_LABEL_KEYS[option])} · {surfaceCount(option)}
          </Button>
        ))}
      </div>
      {sources.length > 1 && (
        <div
          role="group"
          aria-label={localize('com_ui_context_hub_browse_source_filter_label')}
          className="flex flex-wrap gap-2"
        >
          <Button
            variant={source === undefined ? 'default' : 'outline'}
            size="sm"
            aria-pressed={source === undefined}
            className="mf-chip"
            onClick={() => pickSource(undefined)}
          >
            {localize('com_ui_context_hub_browse_filter_all')} · {sourceCount(undefined)}
          </Button>
          {sources.map((option) => (
            <Button
              key={option}
              variant={source === option ? 'default' : 'outline'}
              size="sm"
              aria-pressed={source === option}
              className="mf-chip"
              onClick={() => pickSource(option)}
            >
              {sourceLabel(option)} · {sourceCount(option)}
            </Button>
          ))}
        </div>
      )}
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as ArchiveTab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList
          aria-label={localize('com_ui_context_hub_browse_tabs_label')}
          className="bg-surface-secondary flex w-full justify-start overflow-x-auto rounded-2xl p-1 lg:grid lg:grid-cols-8"
        >
          <TabsTrigger value="dashboard" className="mf-tab mf-tab-dashboard shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_dashboard')}
          </TabsTrigger>
          <TabsTrigger value="chats" className="mf-tab mf-tab-chats shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_chats', { 0: threadCount })}
          </TabsTrigger>
          <TabsTrigger value="notes" className="mf-tab mf-tab-notes shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_notes', { 0: notes.length })}
          </TabsTrigger>
          <TabsTrigger value="notebooks" className="mf-tab mf-tab-notebooks shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_notebooks')}
          </TabsTrigger>
          <TabsTrigger value="agents" className="mf-tab mf-tab-agents shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_agents', {
              0: agentsQuery.data?.agents.length ?? '–',
            })}
          </TabsTrigger>
          <TabsTrigger value="graph" className="mf-tab mf-tab-graph shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_graph')}
          </TabsTrigger>
          <TabsTrigger value="review" className="mf-tab mf-tab-review shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_review', { 0: proposed.length })}
          </TabsTrigger>
          <TabsTrigger value="sync" className="mf-tab mf-tab-sync shrink-0 lg:min-w-0">
            {localize('com_ui_context_hub_browse_tab_sync')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="dashboard" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <HubDashboard notes={filteredNotes} syncSources={syncSources}
            threadCount={threadCount} isLoading={notesQuery.isLoading} isError={notesQuery.isError}
            isSyncLoading={syncQuery.isLoading} isSyncError={syncQuery.isError} onOpen={setTab} />
        </TabsContent>
        <TabsContent value="chats" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <ThreadsSection
            query={query}
            threadsQuery={threadsQuery}
            source={source}
            onSelect={setSelectedThreadId}
          />
        </TabsContent>
        <TabsContent value="notebooks" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <HubNotebooks allowedNoteIds={filterActive ? notes.map((note) => note.id) : undefined} />
        </TabsContent>
        <TabsContent value="agents" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <HubAgents />
        </TabsContent>
        <TabsContent value="graph" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <HubGraph notes={notes} />
        </TabsContent>
        <TabsContent value="review" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          {proposed.length === 0 ? (
            <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_review_empty')}</p>
          ) : (
            <ul className="mf-stagger divide-border-light border-border-light divide-y overflow-hidden rounded-2xl border shadow-sm">
              {proposed.map((note) => (
                <li key={note.id} className="flex flex-col gap-2 px-4 py-3">
                  <span className="text-text-primary text-sm font-medium">{note.title}</span>
                  <span className="text-text-secondary line-clamp-3 text-xs">{note.text}</span>
                  <span className="flex gap-2">
                    <Button size="sm" disabled={reviewMutation.isLoading} onClick={() => reviewMutation.mutate({ id: note.id, decision: 'approve' })}>
                      {localize('com_ui_context_hub_review_approve')}
                    </Button>
                    <Button size="sm" variant="outline" disabled={reviewMutation.isLoading} onClick={() => reviewMutation.mutate({ id: note.id, decision: 'reject' })}>
                      {localize('com_ui_context_hub_review_reject')}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="sync" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          {syncQuery.isLoading ? (
            <div className="flex items-center justify-center py-10"><Spinner className="text-text-secondary h-6 w-6" /></div>
          ) : syncQuery.isError ? (
            <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_load_error')}</p>
          ) : (
            <ul className="mf-stagger divide-border-light border-border-light divide-y overflow-hidden rounded-2xl border shadow-sm">
              {syncSources.map((row) => (
                <li key={row.source} className="flex flex-col gap-0.5 px-4 py-3">
                  <span className="text-text-primary text-sm font-medium">{sourceLabel(row.source)} · {row.health}</span>
                  <span className="text-text-secondary text-xs">
                    {localize('com_ui_context_hub_sync_row', { 0: row.notes, 1: row.threads, 2: row.proposed })}
                    {row.lastAt ? ` · ${new Date(row.lastAt).toLocaleString()}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="notes" className="mf-panel mt-3 min-h-0 flex-1 overflow-y-auto p-0">
          <div className="mb-3 flex flex-wrap justify-between gap-2">
            <div className="flex gap-1" role="group" aria-label={localize('com_ui_context_hub_note_view')}>
              <Button variant={noteView === 'list' ? 'default' : 'outline'} size="sm" onClick={() => setNoteView('list')}>{localize('com_ui_context_hub_note_view_list')}</Button>
              <Button variant={noteView === 'table' ? 'default' : 'outline'} size="sm" onClick={() => setNoteView('table')}>{localize('com_ui_context_hub_note_view_table')}</Button>
            </div>
            <Button variant="outline" size="sm" disabled={dailyMutation.isLoading}
              onClick={() => dailyMutation.mutate({ date: new Date().toLocaleDateString('en-CA') })}>
              {localize('com_ui_context_hub_daily_note')}
            </Button>
          </div>
          {noteView === 'table' ? <HubNoteTable notes={notes} /> : (
          <HubNoteList
            notes={notes}
            query={query}
            isLoading={notesQuery.isLoading}
            isError={notesQuery.isError}
            continueTarget={continueTarget}
            onContinued={openChat}
            onOpenThread={setSelectedThreadId}
          />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
