import type { HubMethods, HubNoteInput } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '../types/http';
import { requireHubUserId } from './browseRoute';

/**
 * The sample Library: a small set of clearly labelled notes a new user can
 * add with one click, so their first Library search succeeds before they
 * have saved anything of their own. Samples carry `source: 'sample'`, which
 * is what makes them countable and removable as a set without touching the
 * user's own notes. Every handler acts only on the requesting user's notes.
 */

export const SAMPLE_NOTE_SOURCE = 'sample';

export const SAMPLE_NOTES: readonly HubNoteInput[] = [
  {
    title: 'Sample: Project plan, Harbor Bakery website',
    text: [
      'This is a sample note. It shows the kind of note MindFerry can search and answer from.',
      '',
      'Project: a new website for Harbor Bakery.',
      'Owner: Maya Chen.',
      'Launch date: March 14.',
      'Budget: 4,800 dollars, covering design, photos, and the first year of hosting.',
      'Milestones: menu pages drafted by February 7, food photos taken by February 20, online ordering tested by March 1, launch on March 14.',
      'Open question: whether to offer delivery at launch or start with pickup only.',
    ].join('\n'),
    surface: 'other',
    source: SAMPLE_NOTE_SOURCE,
    category: 'sample',
  },
  {
    title: 'Sample: Meeting notes, Harbor Bakery kickoff',
    text: [
      'This is a sample note from a kickoff meeting with Maya Chen and the Harbor Bakery team.',
      '',
      'Decisions:',
      '1. Online ordering comes first. Delivery can wait until after launch.',
      '2. The menu pages will list ingredients for every item, because customers ask about allergens often.',
      '3. Food photos are booked for February 20, after the morning bake.',
      '',
      'Action items: Maya sends the final menu text by February 7. The photographer confirms the February 20 booking this week. We review the ordering test results together on March 1.',
    ].join('\n'),
    surface: 'other',
    source: SAMPLE_NOTE_SOURCE,
    category: 'sample',
  },
  {
    title: 'Sample: Reading notes on doing focused work',
    text: [
      'This is a sample note with reading notes, the kind of thing you might save after finishing an article or a book chapter.',
      '',
      'Main ideas:',
      'Focus improves when the phone is in another room, not just face down on the desk.',
      'A short shutdown ritual at the end of the day makes the next morning start faster: write down open tasks, then close every tab.',
      'Ninety minute work blocks with a real break between them beat a full day of half attention.',
      '',
      'My takeaway: try the shutdown ritual for two weeks and see whether mornings feel easier.',
    ].join('\n'),
    surface: 'other',
    source: SAMPLE_NOTE_SOURCE,
    category: 'sample',
  },
  {
    title: 'Sample: Personal preferences',
    text: [
      'This is a sample note for personal facts you want MindFerry to remember.',
      '',
      'Coffee: flat white, no sugar.',
      'Travel: window seat on flights, aisle seat on trains.',
      'Work: quiet mornings for writing, meetings after lunch where possible.',
      'Gift ideas for Maya: cookbooks, especially ones about bread.',
    ].join('\n'),
    surface: 'other',
    source: SAMPLE_NOTE_SOURCE,
    category: 'sample',
  },
];

export interface CreateHubSampleLibraryHandlerDeps {
  methods: Pick<HubMethods, 'appendHubNote' | 'countHubNotes' | 'deleteHubNotesBySource'>;
}

async function sampleStatus(
  methods: CreateHubSampleLibraryHandlerDeps['methods'],
  userId: string,
): Promise<{ sampleCount: number; ownNoteCount: number }> {
  const [sampleCount, totalCount] = await Promise.all([
    methods.countHubNotes(userId, SAMPLE_NOTE_SOURCE),
    methods.countHubNotes(userId),
  ]);
  return { sampleCount, ownNoteCount: Math.max(totalCount - sampleCount, 0) };
}

/** `GET /api/hub/notes/sample` — how many sample notes and own notes the caller has. */
export function createHubSampleStatusHandler(
  deps: CreateHubSampleLibraryHandlerDeps,
): (req: ServerRequest, res: Response) => Promise<void> {
  const { methods } = deps;
  return async (req, res) => {
    const userId = requireHubUserId(req, res);
    if (!userId) {
      return;
    }
    res.status(200).json(await sampleStatus(methods, userId));
  };
}

/**
 * `POST /api/hub/notes/sample` — adds the sample notes to the caller's own
 * Library. Idempotent: a caller who already has sample notes gets them left
 * as they are, so a double click never duplicates the set.
 */
export function createHubAddSampleNotesHandler(
  deps: CreateHubSampleLibraryHandlerDeps,
): (req: ServerRequest, res: Response) => Promise<void> {
  const { methods } = deps;
  return async (req, res) => {
    const userId = requireHubUserId(req, res);
    if (!userId) {
      return;
    }
    const existing = await methods.countHubNotes(userId, SAMPLE_NOTE_SOURCE);
    if (existing > 0) {
      res.status(200).json({ created: false, sampleCount: existing });
      return;
    }
    for (const note of SAMPLE_NOTES) {
      await methods.appendHubNote(userId, note);
    }
    res.status(201).json({ created: true, sampleCount: SAMPLE_NOTES.length });
  };
}

/** `DELETE /api/hub/notes/sample` — removes the caller's sample notes, and only those. */
export function createHubRemoveSampleNotesHandler(
  deps: CreateHubSampleLibraryHandlerDeps,
): (req: ServerRequest, res: Response) => Promise<void> {
  const { methods } = deps;
  return async (req, res) => {
    const userId = requireHubUserId(req, res);
    if (!userId) {
      return;
    }
    const deleted = await methods.deleteHubNotesBySource(userId, SAMPLE_NOTE_SOURCE);
    res.status(200).json({ deleted });
  };
}
