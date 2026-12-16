import type { Response } from 'express';
import type { ServerRequest } from '../types/http';
import {
  SAMPLE_NOTES,
  SAMPLE_NOTE_SOURCE,
  createHubAddSampleNotesHandler,
  createHubRemoveSampleNotesHandler,
  createHubSampleStatusHandler,
} from './sampleRoute';

function fakeRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    end: jest.fn().mockReturnThis(),
  };
}

function fakeReq(overrides: Record<string, unknown> = {}) {
  return {
    user: { id: 'user-a' },
    config: { contextHub: { enabled: true } },
    query: {},
    params: {},
    ...overrides,
  } as unknown as ServerRequest;
}

function fakeMethods() {
  return {
    appendHubNote: jest.fn().mockResolvedValue({ id: 'note-1' }),
    countHubNotes: jest.fn().mockResolvedValue(0),
    deleteHubNotesBySource: jest.fn().mockResolvedValue(0),
  };
}

describe('sample Library notes', () => {
  it('are all clearly labelled as samples', () => {
    expect(SAMPLE_NOTES.length).toBeGreaterThanOrEqual(3);
    for (const note of SAMPLE_NOTES) {
      expect(note.title.startsWith('Sample:')).toBe(true);
      expect(note.source).toBe(SAMPLE_NOTE_SOURCE);
      expect(note.text).toContain('sample note');
    }
  });

  it('carry the facts the starter prompts ask about', () => {
    const allText = SAMPLE_NOTES.map((note) => `${note.title}\n${note.text}`).join('\n');
    expect(allText).toContain('Harbor Bakery');
    expect(allText).toContain('March 14');
    expect(allText).toContain('4,800 dollars');
  });
});

describe('createHubSampleStatusHandler', () => {
  it('reports sample and own note counts for the caller only', async () => {
    const methods = fakeMethods();
    methods.countHubNotes.mockImplementation(async (_userId: string, source?: string) =>
      source === SAMPLE_NOTE_SOURCE ? 4 : 7,
    );
    const handler = createHubSampleStatusHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq(), res as unknown as Response);

    expect(methods.countHubNotes).toHaveBeenCalledWith('user-a', SAMPLE_NOTE_SOURCE);
    expect(methods.countHubNotes).toHaveBeenCalledWith('user-a');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ sampleCount: 4, ownNoteCount: 3 });
  });

  it('rejects with 404 when the hub is not enabled', async () => {
    const methods = fakeMethods();
    const handler = createHubSampleStatusHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq({ config: undefined }), res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(methods.countHubNotes).not.toHaveBeenCalled();
  });

  it('rejects with 401 when no user was resolved', async () => {
    const methods = fakeMethods();
    const handler = createHubSampleStatusHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq({ user: undefined }), res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(methods.countHubNotes).not.toHaveBeenCalled();
  });
});

describe('createHubAddSampleNotesHandler', () => {
  it('seeds every sample note under the caller', async () => {
    const methods = fakeMethods();
    const handler = createHubAddSampleNotesHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq(), res as unknown as Response);

    expect(methods.appendHubNote).toHaveBeenCalledTimes(SAMPLE_NOTES.length);
    for (const note of SAMPLE_NOTES) {
      expect(methods.appendHubNote).toHaveBeenCalledWith('user-a', note);
    }
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ created: true, sampleCount: SAMPLE_NOTES.length });
  });

  it('is idempotent when the caller already has sample notes', async () => {
    const methods = fakeMethods();
    methods.countHubNotes.mockResolvedValue(SAMPLE_NOTES.length);
    const handler = createHubAddSampleNotesHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq(), res as unknown as Response);

    expect(methods.appendHubNote).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      created: false,
      sampleCount: SAMPLE_NOTES.length,
    });
  });
});

describe('createHubRemoveSampleNotesHandler', () => {
  it('deletes only the caller sample notes and reports the count', async () => {
    const methods = fakeMethods();
    methods.deleteHubNotesBySource.mockResolvedValue(4);
    const handler = createHubRemoveSampleNotesHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq(), res as unknown as Response);

    expect(methods.deleteHubNotesBySource).toHaveBeenCalledWith('user-a', SAMPLE_NOTE_SOURCE);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ deleted: 4 });
  });

  it('rejects with 401 when no user was resolved', async () => {
    const methods = fakeMethods();
    const handler = createHubRemoveSampleNotesHandler({ methods });
    const res = fakeRes();

    await handler(fakeReq({ user: undefined }), res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(methods.deleteHubNotesBySource).not.toHaveBeenCalled();
  });
});
