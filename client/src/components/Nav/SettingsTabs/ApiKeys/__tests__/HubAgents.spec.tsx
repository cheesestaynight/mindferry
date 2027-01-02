import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { dataService } from 'librechat-data-provider';
import type { THubAgent, THubAgentRoom, THubAgentTask } from 'librechat-data-provider';
import { createEvent, fireEvent, render, screen, waitFor, within } from 'test/layout-test-utils';
import HubAgents from '../HubAgents';

const mockQuery = jest.fn();
/** The package's exports are getters; a plain copy lets each request be spied on. */
jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});
jest.mock('~/data-provider', () => ({
  ...jest.requireActual('~/data-provider'),
  useHubAgentNetworkQuery: () => mockQuery(),
}));

const agent = (id: string, name: string, provider: string, skills: string[] = []): THubAgent => ({
  id,
  name,
  provider,
  role: 'Worker',
  color: '#a78bfa',
  status: 'online',
  skills,
  sharing: { scope: 'project-updates', canRead: ['kem'], requiresReview: true },
});
const AGENTS = [
  agent('kem', 'Kem', 'Muse', ['operations', 'verification']),
  agent('lyra', 'Lyra', 'Claude Duet', ['code', 'review']),
  agent('mimi', 'Mimi', 'Hermes Agent', ['vps']),
  agent('openclaw', 'OpenClaw', 'OpenClaw', ['background']),
];
const task = (
  id: string,
  title: string,
  status: THubAgentTask['status'],
  patch: Partial<THubAgentTask> = {},
): THubAgentTask => ({
  id,
  title,
  detail: '',
  status,
  assignee: 'kem',
  createdBy: 'vincent',
  createdAt: '2026-12-30T00:00:00Z',
  updatedAt: '2026-12-30T01:00:00Z',
  evidence: [{ label: 'PR', detail: '#81', by: 'kem', at: '2026-12-30T01:00:00Z' }],
  handoffs: [],
  ...patch,
});
const TASKS = [
  task('t1', 'Build board', 'todo'),
  task('t2', 'Ship factory', 'review'),
  task('t3', 'Old idea', 'rejected'),
];
const room = (patch: Partial<THubAgentRoom> = {}): THubAgentRoom => ({
  id: 'r1',
  name: 'Launch',
  project: 'MindFerry',
  leadAgentId: 'lyra',
  members: ['kem', 'lyra'],
  todos: [],
  tokenBudget: 100,
  estimatedTokens: 10,
  usedTokens: 10,
  budgetState: 'ok',
  maxRounds: 5,
  round: 1,
  spokenInRound: [],
  roundState: 'open',
  messages: [],
  createdAt: '2026-12-30T00:00:00Z',
  updatedAt: '2026-12-30T00:00:00Z',
  ...patch,
});

const network = (tasks = TASKS, rooms: THubAgentRoom[] = [], agents = AGENTS) => {
  const of = (status: THubAgentTask['status']) => tasks.filter((item) => item.status === status);
  return {
    isLoading: false,
    isError: false,
    data: {
      agents,
      tasks,
      rooms,
      board: {
        todo: of('todo'),
        in_progress: of('in_progress'),
        review: of('review'),
        done: of('done'),
        rejected: of('rejected'),
      },
      reviewQueue: of('review'),
      connections: [],
      ownerId: 'u1',
    },
  };
};

let createTask: jest.SpiedFunction<typeof dataService.createHubAgentTask>;
let updateTask: jest.SpiedFunction<typeof dataService.updateHubAgentTask>;
let reviewTask: jest.SpiedFunction<typeof dataService.reviewHubAgentTask>;
let updateAgent: jest.SpiedFunction<typeof dataService.updateHubAgentRules>;
let addAgent: jest.SpiedFunction<typeof dataService.addHubAgent>;
let createRoom: jest.SpiedFunction<typeof dataService.createHubAgentRoom>;
let updateRoom: jest.SpiedFunction<typeof dataService.updateHubAgentRoom>;

const column = (name: string) => within(screen.getByTestId(`column-${name}`));
const station = (name: string) => within(screen.getByRole('listitem', { name }));
const dataTransfer = { setData: jest.fn(), getData: jest.fn(), effectAllowed: '' };

describe('HubAgents', () => {
  beforeEach(() => {
    createTask = jest.spyOn(dataService, 'createHubAgentTask');
    updateTask = jest.spyOn(dataService, 'updateHubAgentTask');
    reviewTask = jest.spyOn(dataService, 'reviewHubAgentTask');
    updateAgent = jest.spyOn(dataService, 'updateHubAgentRules');
    addAgent = jest.spyOn(dataService, 'addHubAgent');
    createRoom = jest.spyOn(dataService, 'createHubAgentRoom');
    updateRoom = jest.spyOn(dataService, 'updateHubAgentRoom');
    mockQuery.mockReturnValue(network());
    createTask.mockResolvedValue({ task: TASKS[0] });
    updateTask.mockResolvedValue({ task: TASKS[0] });
    reviewTask.mockResolvedValue({ task: TASKS[1] });
    updateAgent.mockResolvedValue({ agent: AGENTS[0] });
    addAgent.mockResolvedValue({ agent: AGENTS[0] });
    createRoom.mockResolvedValue({ room: room() });
    updateRoom.mockResolvedValue({ room: room() });
  });

  it('counts real tasks through the pipeline and marks review live', () => {
    render(<HubAgents />);
    const stages = within(screen.getByRole('list', { name: 'Software factory pipeline' }));
    const read = stages
      .getAllByRole('listitem')
      .map((stage) => [
        within(stage).getByRole('heading').textContent,
        stage.querySelector('strong')?.textContent,
      ]);
    expect(read).toEqual([
      ['INGEST', '3'],
      ['TRIAGE', '1'],
      ['BUILD', '0'],
      ['REVIEW', '1'],
      ['SHIP', '0'],
    ]);
    expect(stages.getByText('REVIEW').closest('li')).toHaveClass('nd-live');
  });

  it('gives every registered agent one numbered station with skills and room tags, and invents none', () => {
    mockQuery.mockReturnValue(
      network([task('t1', 'Room work', 'todo', { roomId: 'r1' })], [room()]),
    );
    render(<HubAgents />);
    expect(screen.getAllByText(/^STATION \d\d$/)).toHaveLength(4);
    expect(screen.getByText('STATION +')).toBeInTheDocument();
    expect(station('Kem').getByText('operations')).toBeInTheDocument();
    expect(station('Kem').getByText('Room: Launch')).toBeInTheDocument();
    expect(station('Lyra').getByText(/Claude Duet/)).toBeInTheDocument();
    expect(station('Mimi').getByText(/Hermes Agent/)).toBeInTheDocument();
    expect(column('todo').getByText('Room: Launch')).toBeInTheDocument();
  });

  it('ingests a new task with optional detail and room assignment', async () => {
    mockQuery.mockReturnValue(network(TASKS, [room()]));
    render(<HubAgents />);
    const board = within(screen.getByRole('region', { name: 'Task board' }));
    fireEvent.change(board.getByLabelText('Task title'), { target: { value: 'Wire room sync' } });
    fireEvent.change(board.getByLabelText('Detail (optional)'), {
      target: { value: 'Include round cap' },
    });
    fireEvent.change(board.getByLabelText('Room (optional)'), { target: { value: 'r1' } });
    fireEvent.submit(board.getByLabelText('Task title').closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Wire room sync',
          detail: 'Include round cap',
          assignee: 'kem',
          roomId: 'r1',
        }),
      ),
    );
  });

  it('puts tasks in their columns and keeps rejected work apart', () => {
    render(<HubAgents />);
    expect(column('todo').getByText('02 · TRIAGE QUEUE')).toBeInTheDocument();
    expect(column('todo').getByText('Build board')).toBeInTheDocument();
    expect(column('review').getByText('04 · APPROVAL GATE')).toBeInTheDocument();
    expect(column('review').getByText('Ship factory')).toBeInTheDocument();
    expect(column('review').getByText('Kem / Muse')).toBeInTheDocument();
    const rejected = within(screen.getByRole('region', { name: 'REJECTED' }));
    expect(rejected.getByText('Old idea')).toBeInTheDocument();
  });

  it('approves through the review gate and can undo', async () => {
    render(<HubAgents />);
    fireEvent.click(column('review').getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(reviewTask).toHaveBeenCalledWith('t2', 'approve'));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t2', { status: 'review' }));
  });

  it('keeps the card and says so when a decision fails', async () => {
    reviewTask.mockRejectedValue(new Error('offline'));
    render(<HubAgents />);
    fireEvent.click(column('review').getByRole('button', { name: 'Reject' }));
    expect(await column('review').findByRole('alert')).toHaveTextContent('did not go through');
    expect(column('review').getByText('Ship factory')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('accepts a drop into BUILD and refuses one into DONE', async () => {
    render(<HubAgents />);
    const card = column('todo').getByText('Build board').closest('li') as HTMLElement;
    fireEvent.dragStart(card, { dataTransfer });
    const done = screen.getByTestId('column-done');
    const over = createEvent.dragOver(done, { dataTransfer });
    fireEvent(done, over);
    expect(over.defaultPrevented).toBe(false);
    fireEvent.drop(done, { dataTransfer });
    expect(updateTask).not.toHaveBeenCalled();

    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.drop(screen.getByTestId('column-in_progress'), { dataTransfer });
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t1', { status: 'in_progress' }));
  });

  it('does not let a task in review be dragged past its gate', () => {
    render(<HubAgents />);
    expect(column('review').getByText('Ship factory').closest('li')).toHaveAttribute(
      'draggable',
      'false',
    );
    expect(column('review').queryByRole('button', { name: /Move/ })).not.toBeInTheDocument();
  });

  it('moves a task without dragging', async () => {
    render(<HubAgents />);
    fireEvent.click(column('todo').getByRole('button', { name: /^Move next: Build board/ }));
    await waitFor(() => expect(updateTask).toHaveBeenCalledWith('t1', { status: 'in_progress' }));
  });

  it('changes an agent’s review gate and sharing', async () => {
    render(<HubAgents />);
    const kem = station('Kem');
    expect(kem.getByText('Review gate on')).toBeInTheDocument();
    fireEvent.click(kem.getByLabelText('Results wait for my review'));
    await waitFor(() => expect(updateAgent).toHaveBeenCalledWith('kem', { requiresReview: false }));
    await waitFor(() => expect(kem.getByLabelText('Shares')).toBeEnabled());
    fireEvent.change(kem.getByLabelText('Shares'), { target: { value: 'none' } });
    await waitFor(() => expect(updateAgent).toHaveBeenCalledWith('kem', { scope: 'none' }));
  });

  it('adds an agent with its review gate on', async () => {
    render(<HubAgents />);
    fireEvent.change(screen.getByLabelText('Agent name'), { target: { value: 'New Bot' } });
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'QA runner' } });
    fireEvent.submit(screen.getByLabelText('Agent name').closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(addAgent).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-bot',
          name: 'New Bot',
          role: 'QA runner',
          requiresReview: true,
        }),
      ),
    );
  });

  it('creates a room with selected station members and keeps the lead locked in', async () => {
    render(<HubAgents />);
    const roomsPanel = within(screen.getByRole('region', { name: 'Rooms' }));
    expect(roomsPanel.getByRole('button', { name: '@kem' })).toBeInTheDocument();
    expect(roomsPanel.getByRole('button', { name: '@openclaw' })).toBeInTheDocument();
    fireEvent.change(roomsPanel.getByLabelText('Room name'), { target: { value: 'Factory Ops' } });
    expect(roomsPanel.getByRole('checkbox', { name: /Kem/ })).toBeDisabled();
    fireEvent.click(roomsPanel.getByRole('checkbox', { name: /OpenClaw/ }));
    fireEvent.submit(roomsPanel.getByLabelText('Room name').closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(createRoom).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Factory Ops',
          members: ['kem', 'lyra', 'mimi'],
        }),
      ),
    );
  });

  it('filters visible rooms with the room selector and updates a room station roster', async () => {
    mockQuery.mockReturnValue(
      network(TASKS, [room({ id: 'r1', name: 'Launch' }), room({ id: 'r2', name: 'Ops' })]),
    );
    render(<HubAgents />);
    const selector = within(screen.getByRole('group', { name: 'Select room' }));
    fireEvent.click(selector.getByRole('button', { name: 'Ops' }));
    expect(screen.queryByRole('listitem', { name: 'Launch' })).not.toBeInTheDocument();
    const ops = within(screen.getByRole('listitem', { name: 'Ops' }));
    fireEvent.click(ops.getByRole('checkbox', { name: /Mimi/ }));
    fireEvent.click(ops.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateRoom).toHaveBeenCalledWith(
        'r2',
        expect.objectContaining({
          leadAgentId: 'lyra',
          members: ['lyra', 'kem', 'mimi'],
        }),
      ),
    );
    fireEvent.click(selector.getByRole('button', { name: 'All rooms (2)' }));
    expect(screen.getByRole('listitem', { name: 'Launch' })).toBeInTheDocument();
  });

  it('stops a room at its budget until more is approved', async () => {
    mockQuery.mockReturnValue(network(TASKS, [room({ budgetState: 'ask', usedTokens: 120 })]));
    render(<HubAgents />);
    const launch = within(screen.getByRole('listitem', { name: 'Launch' }));
    fireEvent.change(launch.getByLabelText('Message the room, @agent or @all'), {
      target: { value: 'hello' },
    });
    expect(launch.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.click(launch.getByRole('button', { name: 'Approve more budget' }));
    await waitFor(() => expect(updateRoom).toHaveBeenCalledWith('r1', { approveBudget: true }));
  });

  it('reports a network that could not be loaded', () => {
    mockQuery.mockReturnValue({ isLoading: false, isError: true, data: undefined });
    render(<HubAgents />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
