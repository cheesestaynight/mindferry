import type { Response } from 'express';
import type { HubNoteRecord } from '@librechat/data-schemas';
import type { ServerRequest } from '../../types/http';
import type { LibraryTextGenerator } from '../llm';
import { createFakeLibraryMethods } from './helpers/fakeLibraryMethods';
import {
  assembleCitedAnswer,
  buildCitedPrompt,
  documentSource,
  excerptAround,
  groundingFor,
  noteSource,
  validateCitations,
} from '../cited';
import { createLibraryService } from '../service';
import { createLibraryHandlers } from '../routes';

const user = 'u1';
const HASH = 'a'.repeat(64);
const DOC_TEXT =
  'Memory decays on a forgetting curve. Spacing reviews over days slows the decay and ' +
  'sleep consolidates what was learned during the day, so review before sleep helps recall.';

const note: HubNoteRecord = {
  id: 'note-1',
  title: 'Spacing research',
  text: 'Spacing reviews beats cramming for long-term memory retention in every trial we saved.',
  source: 'muse',
  category: 'learning',
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
};

describe('citation metadata from retrieved records', () => {
  it('carries note id, title, source, category, date and an exact excerpt', () => {
    const source = noteSource(note, 'memory spacing');
    expect(source.citation).toMatchObject({
      kind: 'note',
      id: 'note-1',
      title: 'Spacing research',
      source: 'muse',
      category: 'learning',
      date: '2026-12-01T00:00:00.000Z',
    });
    expect(note.text).toContain(source.citation.excerpt.replace(/…/g, ''));
  });

  it('cuts the excerpt around the matching passage, verbatim', () => {
    const text = `${'filler words here. '.repeat(40)}the needle passage sits here.${' more filler.'.repeat(40)}`;
    const excerpt = excerptAround(text, 'needle', 120);
    expect(excerpt).toContain('the needle passage sits here.');
    expect(excerpt.length).toBeLessThanOrEqual(122);
  });

  it('numbers sources in retrieval order in the prompt', () => {
    const prompt = buildCitedPrompt('memory?', [noteSource(note, 'memory')]);
    expect(prompt).toContain('[1] “Spacing research” (muse · learning · 2026-12-01)');
    expect(prompt).toContain('never invent a source');
  });

  it('tells the model not to claim sources when retrieval found nothing', () => {
    const prompt = buildCitedPrompt('anything?', []);
    expect(prompt).toContain('general knowledge');
    expect(prompt).toContain('do not claim any source');
  });
});

describe('validating model markers', () => {
  it('strips invented markers and keeps real ones', () => {
    const { answer, cited } = validateCitations('Real claim [1]. Invented claim [9].', 2);
    expect(answer).toBe('Real claim [1]. Invented claim.');
    expect(cited).toEqual([1]);
  });

  it('keeps the valid half of a combined marker', () => {
    const { answer, cited } = validateCitations('Both say so [1, 7].', 2);
    expect(answer).toBe('Both say so [1].');
    expect(cited).toEqual([1]);
  });

  it('normalizes a combined marker to one chip per source', () => {
    const { answer, cited } = validateCitations('Both say so [1, 2].', 2);
    expect(answer).toBe('Both say so [1][2].');
    expect(cited).toEqual([1, 2]);
  });

  it('derives grounding from retrieval and surviving markers only', () => {
    expect(groundingFor(3, 1)).toBe('library');
    expect(groundingFor(0, 0)).toBe('general');
    expect(groundingFor(3, 0)).toBe('no_source');
  });

  it('returns only cited citations, with their retrieved metadata', () => {
    const sources = [noteSource(note, 'memory'), noteSource({ ...note, id: 'note-2' }, 'memory')];
    const result = assembleCitedAnswer('Spacing wins [2].', sources);
    expect(result.grounding).toBe('library');
    expect(result.retrievedCount).toBe(2);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]).toMatchObject({ index: 2, id: 'note-2', source: 'muse' });
  });

  it('labels an answer citing nothing retrieved as no_source', () => {
    const result = assembleCitedAnswer('Trust me [4].', [noteSource(note, 'memory')]);
    expect(result.grounding).toBe('no_source');
    expect(result.citations).toEqual([]);
    expect(result.answer).not.toContain('[4]');
  });
});

function reply() {
  const out = { status: 0, body: undefined as unknown };
  const response = {
    status(code: number) {
      out.status = code;
      return response;
    },
    json(body: unknown) {
      out.body = body;
      return response;
    },
    end() {
      return response;
    },
  } as unknown as Response;
  return { response, out };
}

const req = (body: unknown) =>
  ({
    user: { id: user },
    config: { contextHub: { enabled: true, library: { enabled: true } } },
    body,
    query: {},
    params: {},
  }) as unknown as ServerRequest;

async function setup(answer: string) {
  const fake = createFakeLibraryMethods();
  const saved = await fake.methods.saveLibraryDocument(user, {
    urlKey: 'memory',
    normalizedUrl: 'https://example.test/memory',
    title: 'About memory',
    siteName: 'example.test',
    contentHtml: `<p>${DOC_TEXT}</p>`,
    text: DOC_TEXT,
    contentHash: HASH,
    wordCount: 30,
    readingMinutes: 2,
    fetchedAt: new Date(),
    tags: ['memory'],
    location: 'inbox',
  });
  const prompts: string[] = [];
  const generateText: LibraryTextGenerator = async (_req, request) => {
    prompts.push(request.prompt);
    return answer;
  };
  const service = createLibraryService({ methods: fake.methods });
  const handlers = createLibraryHandlers({
    service,
    generateText,
    searchNotes: async () => [note],
  });
  return { handlers, prompts, documentId: saved.document.id };
}

describe('cited ask handler', () => {
  it('grounds the answer in the retrieved document and note', async () => {
    const { handlers, prompts, documentId } = await setup(
      'Memory decays on a curve [1], and spacing beats cramming [2].',
    );
    const out = reply();
    await handlers.citedAsk(req({ question: 'Memory decays' }), out.response);
    expect(out.out.status).toBe(200);
    const body = out.out.body as {
      grounding: string;
      retrievedCount: number;
      citations: Array<Record<string, unknown>>;
    };
    expect(body.grounding).toBe('library');
    expect(body.retrievedCount).toBe(2);
    expect(body.citations[0]).toMatchObject({ index: 1, kind: 'document', id: documentId });
    expect(body.citations[1]).toMatchObject({
      index: 2,
      kind: 'note',
      id: 'note-1',
      source: 'muse',
      category: 'learning',
    });
    expect(prompts[0]).toContain('[1] “About memory”');
    expect(prompts[0]).toContain('[2] “Spacing research”');
  });

  it('never lets an invented citation reach the client', async () => {
    const { handlers } = await setup('A claim from nowhere [12].');
    const out = reply();
    await handlers.citedAsk(req({ question: 'Memory decays' }), out.response);
    const body = out.out.body as { grounding: string; answer: string; citations: unknown[] };
    expect(body.grounding).toBe('no_source');
    expect(body.answer).not.toContain('[12]');
    expect(body.citations).toEqual([]);
  });

  it('labels a question with no matches as general knowledge', async () => {
    const fake = createFakeLibraryMethods();
    const generateText: LibraryTextGenerator = async () => 'Paris is the capital of France.';
    const handlers = createLibraryHandlers({
      service: createLibraryService({ methods: fake.methods }),
      generateText,
      searchNotes: async () => [],
    });
    const out = reply();
    await handlers.citedAsk(req({ question: 'capital of France' }), out.response);
    const body = out.out.body as { grounding: string; retrievedCount: number };
    expect(body.grounding).toBe('general');
    expect(body.retrievedCount).toBe(0);
  });

  it('requires a question', async () => {
    const { handlers } = await setup('unused');
    const out = reply();
    await handlers.citedAsk(req({ question: '  ' }), out.response);
    expect(out.out.status).toBe(400);
  });
});

describe('document citation source', () => {
  it('uses site and collection as source and category', () => {
    const source = documentSource(
      {
        id: 'doc-1',
        title: 'Saved piece',
        siteName: 'example.test',
        source: { provider: 'raindrop', collection: 'Research' },
        createdAt: new Date('2026-11-02T00:00:00.000Z'),
      } as never,
      DOC_TEXT,
      'memory',
    );
    expect(source.citation).toMatchObject({
      kind: 'document',
      id: 'doc-1',
      source: 'example.test',
      category: 'Research',
      date: '2026-11-02T00:00:00.000Z',
    });
  });

  it('windows a long document around the matching passage, not its head', () => {
    const text = `${'opening filler. '.repeat(200)}the needle passage sits deep here.${' closing filler.'.repeat(200)}`;
    const source = documentSource(
      { id: 'doc-2', title: 'Long piece', createdAt: new Date() } as never,
      text,
      'needle',
    );
    expect(source.text).toContain('the needle passage sits deep here.');
    expect(source.citation.excerpt).toContain('the needle passage sits deep here.');
  });
});
