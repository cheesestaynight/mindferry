import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import type { THubNote, THubSyncSource } from 'librechat-data-provider';
import { act, fireEvent, render, screen, within } from 'test/layout-test-utils';
import HubDashboard from '../HubDashboard';

const mockNetwork = jest.fn();
const mockNotebooks = jest.fn();
const mockClips = jest.fn();
const mockConfig = jest.fn();

jest.mock('~/data-provider', () => ({
  ...jest.requireActual('~/data-provider'),
  useHubAgentNetworkQuery: () => mockNetwork(),
  useHubNotebooksQuery: () => mockNotebooks(),
  useLibraryDocumentsQuery: (...args: unknown[]) => mockClips(...args),
  useGetStartupConfig: () => mockConfig(),
}));

const setReducedMotion = (matches: boolean) => {
  jest.spyOn(window, 'matchMedia').mockImplementation(
    (media) =>
      ({
        media,
        matches: matches && media.includes('reduced-motion'),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
      }) as unknown as MediaQueryList,
  );
};

const loaded = <T,>(data: T) => ({ data, isLoading: false, isError: false });
const loading = { data: undefined, isLoading: true, isError: false };
const failed = { data: undefined, isLoading: false, isError: true };

const note = (title: string, patch: Partial<THubNote> = {}): THubNote => ({
  id: title,
  title,
  text: `Body of ${title}`,
  source: 'muse',
  category: 'Boetha',
  createdAt: '2026-12-29T00:00:00Z',
  links: { outgoing: [], backlinks: [], unresolved: [] },
  ...patch,
});
const NOTES = [
  note('Alpha', { links: { outgoing: [], backlinks: ['Beta', 'Gamma'], unresolved: [] } }),
  note('Beta', { links: { outgoing: ['Alpha'], backlinks: [], unresolved: [] } }),
  note('Gamma', { category: 'Smart Care' }),
];

const task = (status: string) => ({
  id: 't1',
  title: 'Ship dashboard',
  assignee: 'kem',
  status,
  updatedAt: '2026-12-30T00:00:00Z',
});

const setup = (props: Partial<React.ComponentProps<typeof HubDashboard>> = {}) => {
  const onOpen = jest.fn();
  render(
    <HubDashboard
      notes={NOTES}
      syncSources={[]}
      threadCount={0}
      isLoading={false}
      isError={false}
      onOpen={onOpen}
      {...props}
    />,
  );
  return { onOpen };
};
const panel = (name: string) => within(screen.getByRole('region', { name }));
const callout = () => within(screen.getByRole('article'));

describe('HubDashboard', () => {
  beforeEach(() => {
    setReducedMotion(false);
    mockConfig.mockReturnValue({ data: { libraryEnabled: true } });
    mockClips.mockReturnValue(
      loaded({
        documents: [{ id: 'd1', title: 'Saved page', createdAt: '2026-12-28T00:00:00Z' }],
      }),
    );
    mockNotebooks.mockReturnValue(loaded({ notebooks: [{ topic: 'Notebook A', noteCount: 7 }] }));
    mockNetwork.mockReturnValue(
      loaded({
        agents: [{ id: 'kem', name: 'Kem', status: 'online' }],
        tasks: [task('in_progress')],
      }),
    );
  });
  afterEach(() => jest.useRealTimers());

  it('lays out the eight panels of the spec in order', () => {
    setup();
    const names = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent?.replace(/\d+%?$/, ''));
    expect(names.slice(-8)).toEqual([
      'VAULT',
      'AGENTS',
      'THEME',
      'SYNC',
      'GRAPH HEALTH',
      'CLIPPER',
      'NOTEBOOKS',
      'API',
    ]);
  });

  it('fills the panels from the hub', () => {
    const syncSources: THubSyncSource[] = [
      { source: 'muse', notes: 3, threads: 1, proposed: 0, staleDays: 0, health: 'ok' },
    ];
    setup({ syncSources });
    expect(panel('VAULT').getByText('Boetha').nextSibling).toHaveTextContent('2');
    expect(panel('AGENTS').getByText('Kem').nextSibling).toHaveTextContent('online');
    expect(panel('SYNC').getByText('Muse').nextSibling).toHaveTextContent('3 · ok');
    expect(panel('CLIPPER').getByText('Saved page')).toBeInTheDocument();
    expect(panel('NOTEBOOKS').getByText('Notebook A').nextSibling).toHaveTextContent('7');
    expect(panel('API').getByText(/\/api\/hub\/mcp$/)).toBeInTheDocument();
  });

  it('draws centered radial spokes, active glow halos, and real wikilink cross-links in the graph hero', () => {
    setup();
    const graph = within(screen.getByRole('region', { name: 'Knowledge graph' }));
    const cards = graph
      .getAllByRole('button', { pressed: undefined })
      .filter((button) => button.classList.contains('nd-card'));
    expect(cards).toHaveLength(3);
    expect(graph.getByText('index.md')).toBeInTheDocument();
    const coreSpokes = document.querySelectorAll('.nd-spokes [data-spokes="core"] path');
    expect(coreSpokes).toHaveLength(3);
    expect(coreSpokes[0]?.getAttribute('d')).toMatch(/^M50 50 /);
    const crossSpokes = document.querySelectorAll('.nd-spokes [data-spokes="cross"] path');
    expect(crossSpokes).toHaveLength(2);
    const haloSpokes = document.querySelectorAll('.nd-spokes [data-spokes="halo"] path');
    expect(haloSpokes.length).toBeGreaterThan(0);
    expect(graph.getByText('2 cross-links')).toBeInTheDocument();
    expect(callout().getByRole('heading')).toHaveTextContent('Alpha');
    expect(callout().getByText('2 links (0 out · 2 in)')).toBeInTheDocument();
  });

  it('keeps featured transport mounted and disabled when only one note exists', () => {
    setup({ notes: [note('Solo')] });
    expect(callout().getByText('1/1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous featured note' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next featured note' })).toBeDisabled();
  });

  it('moves the callout with previous, next and a selected card', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Next featured note' }));
    expect(callout().getByText('2/3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous featured note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous featured note' }));
    expect(callout().getByText('3/3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Alpha/ }));
    expect(callout().getByRole('heading')).toHaveTextContent('Alpha');
  });

  it('advances the callout until it is paused', () => {
    jest.useFakeTimers();
    setup();
    act(() => jest.advanceTimersByTime(6000));
    expect(callout().getByText('2/3')).toBeInTheDocument();
    fireEvent.click(callout().getByRole('button', { name: 'Pause' }));
    act(() => jest.advanceTimersByTime(30000));
    expect(callout().getByText('2/3')).toBeInTheDocument();
  });

  it('starts still under reduced motion and plays only when asked', () => {
    jest.useFakeTimers();
    setReducedMotion(true);
    setup();
    act(() => jest.advanceTimersByTime(30000));
    expect(callout().getByText('1/3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play updates' })).toBeInTheDocument();
    fireEvent.click(callout().getByRole('button', { name: 'Play' }));
    act(() => jest.advanceTimersByTime(6000));
    expect(callout().getByText('2/3')).toBeInTheDocument();
  });

  it('never shows a failed or loading request as empty or healthy', () => {
    mockNetwork.mockReturnValue(failed);
    mockNotebooks.mockReturnValue(loading);
    setup({ isSyncError: true });
    expect(panel('AGENTS').getByRole('alert')).toHaveTextContent('Could not load this.');
    expect(panel('SYNC').getByRole('alert')).toBeInTheDocument();
    expect(panel('SYNC').queryByText(/ok/)).not.toBeInTheDocument();
    expect(panel('NOTEBOOKS').getByText('Loading…')).toBeInTheDocument();
    expect(screen.getByText('–')).toBeInTheDocument();
  });

  it('leaves the Library alone when it is turned off', () => {
    mockConfig.mockReturnValue({ data: { libraryEnabled: false } });
    setup();
    expect(mockClips).toHaveBeenLastCalledWith(expect.anything(), { enabled: false });
    expect(panel('CLIPPER').getByText(/Library is turned off/)).toBeInTheDocument();
  });

  it('turns graph health live and links to Review when proposals wait', () => {
    const { onOpen } = setup({ notes: [...NOTES, note('Proposal', { status: 'proposed' })] });
    expect(screen.getByRole('region', { name: 'GRAPH HEALTH' })).toHaveClass('nd-live');
    fireEvent.click(panel('GRAPH HEALTH').getByRole('button', { name: 'Judge in Review' }));
    expect(onOpen).toHaveBeenCalledWith('review');
    expect(callout().getByText('Waiting for your review')).toBeInTheDocument();
  });

  it('changes the look with the sliders and resets it', () => {
    setup();
    const stage = document.querySelector<HTMLElement>('.nd');
    fireEvent.change(screen.getByLabelText('Glow'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('Hue'), { target: { value: '30' } });
    expect(stage?.style.getPropertyValue('--nd-glow')).toBe('0.2');
    expect(stage?.style.getPropertyValue('--nd-filter')).toBe('hue-rotate(30deg)');
    fireEvent.click(screen.getByRole('button', { name: 'Reset theme' }));
    expect(stage?.style.getPropertyValue('--nd-glow')).toBe('0.7');
    expect(stage?.style.getPropertyValue('--nd-filter')).toBe('none');
  });

  it('keeps the core node and ticker strip present when no notes or tasks exist', () => {
    mockNetwork.mockReturnValue(loaded({ agents: [], tasks: [] }));
    setup({ notes: [] });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByText('index.md')).toBeInTheDocument();
    expect(screen.getAllByText('No notes yet.').length).toBeGreaterThan(0);
    const ticker = within(screen.getByRole('region', { name: 'Recent agent activity' }));
    expect(ticker.getByText('LATEST')).toBeInTheDocument();
    expect(ticker.getByText('0 updates')).toBeInTheDocument();
    expect(ticker.getByText('No tasks or notes recorded yet.')).toBeInTheDocument();
  });
});
