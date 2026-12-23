import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CONTEXT_HUB_MAX_SEARCH_LIMIT,
  CONTEXT_HUB_DEFAULT_SEARCH_LIMIT,
  CONTEXT_HUB_DEFAULT_SNIPPET_LENGTH,
  CONTEXT_HUB_DEFAULT_MAX_ARCHIVE_BYTES,
} from 'librechat-data-provider';
import type { HubStore, HubNote, HubThreadSummary } from './store';
import type { HubOpenInChat, HubOpenInChatResult } from './chat';
import type { LibraryMcpService } from '../../library/mcp';
import type { HubProvider } from '../thread';
import { renderThreadMarkdown, renderThreadOutlineMarkdown } from '../render';
import { registerLibraryMcpTools } from '../../library/mcp';
import { HUB_PROVIDERS, HUB_SURFACES } from '../thread';
import { HubArchiveInputError } from './store';
import { snippetAround } from './snippet';
import { buildLinkIndex } from '../links';
import { renderComponent, renderComponentList } from '../boethaComponents';

/**
 * The hub's MCP surface. One server serves every client that speaks MCP — a
 * chat client that mounts it as a connector and a coding agent that mounts it
 * as a server both read the same archive and write notes the other can read,
 * which is what lets the two sides share context without either reaching into
 * the other's storage.
 */

export interface HubMcpServerOptions {
  store: HubStore;
  /** Ceiling for `search_context`; a larger request is clamped to it. */
  searchLimit?: number;
  snippetLength?: number;
  /**
   * Read-only profile: no write tool is registered at all (`append_note`,
   * `archive_thread`, `open_in_chat` stay absent whatever the allow flags
   * say). This is the profile for outbound access from a user's own AI
   * client; the library tools are read-only either way.
   */
  readOnly?: boolean;
  /** When false, `append_note` is not registered. */
  allowNotes?: boolean;
  /** When true, append_note lands in the human review queue as proposed. */
  proposeNotes?: boolean;
  /** When false, `archive_thread` is not registered — a client can still read
   *  and write notes, but cannot add a full conversation to the archive. */
  allowArchive?: boolean;
  /** Largest conversation `archive_thread` accepts, in UTF-8 bytes of turn text. */
  maxArchiveBytes?: number;
  /** Opens an archived thread as a MindFerry chat. When absent, `open_in_chat` is not registered. */
  openInChat?: HubOpenInChat;
  /** The caller's reading library. When absent, the library tools are not registered. */
  library?: { userId: string; service: LibraryMcpService };
  name?: string;
  version?: string;
}

const TEXT = 'text' as const;

const asText = (text: string) => ({ content: [{ type: TEXT, text }] });

function formatNoteMatch(note: HubNote, query: string, snippetLength: number): string {
  const at = note.text.toLowerCase().indexOf(query.trim().toLowerCase());
  const meta = [
    note.createdAt.toISOString(),
    note.source,
    note.category,
    note.surface,
    note.sessionTag,
  ].filter(Boolean);
  const lines = [`- ${note.title}`, `  note: ${note.id}`, `  ${meta.join(' · ')}`];
  if (note.threadId) {
    lines.push(`  thread: ${note.threadId}`);
  }
  lines.push(`  match: ${snippetAround(note.text, Math.max(at, 0), snippetLength)}`);
  return lines.join('\n');
}

function describeOpenedChat(id: string, result: HubOpenInChatResult): string {
  switch (result.status) {
    case 'opened':
      return [
        `Opened "${id}" as a MindFerry chat (${result.messageCount} messages).`,
        `conversationId: ${result.conversationId}`,
        result.url ? `link: ${result.url}` : undefined,
      ]
        .filter(Boolean)
        .join('\n');
    case 'not_found':
      return `No archived conversation has id "${id}".`;
    case 'empty':
      return `"${id}" has no text a chat could continue from.`;
    case 'refused':
      return `MindFerry refused to open "${id}" as a chat: ${result.message}`;
  }
}

function formatSummary(summary: HubThreadSummary): string {
  const lines = [
    `- ${summary.title}`,
    `  id: ${summary.id}`,
    `  provider: ${summary.provider}`,
    `  surface: ${summary.surface ?? 'chat'}`,
    `  updated: ${summary.updatedAt.toISOString()}`,
    `  messages: ${summary.messageCount}`,
  ];
  if (summary.snippet) {
    lines.push(`  match: ${summary.snippet}`);
  }
  return lines.join('\n');
}

export function createHubMcpServer(options: HubMcpServerOptions): McpServer {
  const {
    store,
    searchLimit = CONTEXT_HUB_DEFAULT_SEARCH_LIMIT,
    snippetLength = CONTEXT_HUB_DEFAULT_SNIPPET_LENGTH,
    readOnly = false,
    allowNotes: allowNotesOption = true,
    proposeNotes = false,
    allowArchive: allowArchiveOption = true,
    maxArchiveBytes = CONTEXT_HUB_DEFAULT_MAX_ARCHIVE_BYTES,
    openInChat,
    library,
    name = 'mindferry',
    version = '1.0.0',
  } = options;

  const allowNotes = !readOnly && allowNotesOption;
  const allowArchive = !readOnly && allowArchiveOption;

  const server = new McpServer({ name, version });

  server.registerTool(
    'search_context',
    {
      title: 'Search archived conversations',
      description:
        'Search conversations archived from every connected assistant, and the notes clients have written. Returns thread ids to pass to get_thread; a matching note is listed separately with the thread it is anchored to, if any.',
      inputSchema: {
        query: z.string().min(1).describe('Text to look for in titles and message content'),
        providers: z
          .array(z.enum(HUB_PROVIDERS))
          .optional()
          .describe('Restrict the search to these providers'),
        surface: z
          .enum(HUB_SURFACES)
          .optional()
          .describe(
            'Only conversations from this client: chat (claude.ai and imported exports), code (Claude Code), agent, or other',
          ),
        limit: z.number().int().min(1).max(CONTEXT_HUB_MAX_SEARCH_LIMIT).optional(),
      },
    },
    async ({ query, providers, surface, limit }) => {
      const cap = Math.min(limit ?? searchLimit, searchLimit);
      const [summaries, noteMatches] = await Promise.all([
        store.searchThreads({
          query,
          providers: providers as HubProvider[] | undefined,
          surface,
          limit: cap,
          snippetLength,
        }),
        providers?.length ? Promise.resolve([]) : store.searchNotes(query, cap),
      ]);
      if (summaries.length === 0 && noteMatches.length === 0) {
        return asText(`No archived conversation matches "${query}".`);
      }
      const sections = [summaries.map(formatSummary).join('\n\n')];
      if (noteMatches.length > 0) {
        const notes = noteMatches.map((note) => formatNoteMatch(note, query, snippetLength));
        sections.push(`Notes (pass the thread id to read_notes):\n${notes.join('\n\n')}`);
      }
      return asText(sections.filter(Boolean).join('\n\n'));
    },
  );

  server.registerTool(
    'get_thread_outline',
    {
      title: "Read one archived conversation's outline",
      description:
        'List every message in an archived conversation as a compact timeline — id, role, ' +
        'timestamp, and a short preview — without the full content. Cheaper than get_thread for ' +
        'a long conversation: read the outline first, then pass just the message ids you need to ' +
        "get_thread's messageIds parameter instead of fetching the whole thing.",
      inputSchema: {
        id: z.string().min(1).describe('Thread id from search_context, such as "claude:abc123"'),
      },
    },
    async ({ id }) => {
      const thread = await store.getThread(id);
      if (!thread) {
        return asText(`No archived conversation has id "${id}".`);
      }
      return asText(renderThreadOutlineMarkdown(thread));
    },
  );

  server.registerTool(
    'get_thread',
    {
      title: 'Read one archived conversation',
      description:
        'Return an archived conversation as Markdown, including reasoning and tool segments the ' +
        'provider exported. Returns every message by default; for a long conversation, call ' +
        'get_thread_outline first and pass messageIds to fetch only the turns that matter.',
      inputSchema: {
        id: z.string().min(1).describe('Thread id from search_context, such as "claude:abc123"'),
        messageIds: z
          .array(z.string().min(1))
          .max(200)
          .optional()
          .describe(
            'Only return these message ids, from get_thread_outline — the cheaper way to read ' +
              'a long conversation. Omit to return every message.',
          ),
      },
    },
    async ({ id, messageIds }) => {
      const thread = await store.getThread(id);
      if (!thread) {
        return asText(`No archived conversation has id "${id}".`);
      }
      return asText(renderThreadMarkdown(thread, { messageIds }));
    },
  );

  server.registerTool(
    'read_notes',
    {
      title: 'Read hub notes',
      description:
        'Read notes written into the hub, optionally only those anchored to one thread. Notes are how one client leaves context for another.',
      inputSchema: {
        threadId: z.string().min(1).optional().describe('Only notes anchored to this thread'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Only the most recent notes, up to this many. Omit to read every note.'),
      },
    },
    async ({ threadId, limit }) => {
      const notes = await store.listNotes(threadId, limit);
      if (notes.length === 0) {
        return asText(
          threadId ? `No notes are anchored to "${threadId}".` : 'The hub has no notes.',
        );
      }
      const rendered = notes.map((note) => {
        const meta = [
          note.createdAt.toISOString(),
          note.source,
          note.category,
          note.surface,
          note.sessionTag,
          note.threadId,
        ].filter(Boolean);
        return `## ${note.title}\n${meta.join(' · ')}\n\n${note.text}`;
      });
      return asText(rendered.join('\n\n'));
    },
  );

  server.registerTool(
    'get_note',
    {
      title: 'Read one hub note',
      description:
        'Read one hub note in full by id — the id search_context or read_notes returned. Use it to open a note a search matched instead of re-reading every note.',
      inputSchema: {
        id: z.string().min(1).describe('Note id from search_context or read_notes'),
      },
    },
    async ({ id }) => {
      const [note, all] = await Promise.all([store.getNote(id), store.listNotes()]);
      if (!note) {
        return asText(`No hub note has id "${id}".`);
      }
      const meta = [
        note.createdAt.toISOString(),
        note.source,
        note.category,
        note.surface,
        note.sessionTag,
        note.threadId,
      ].filter(Boolean);
      const links = buildLinkIndex(
        all.map((entry) => ({ id: entry.id, title: entry.title, body: entry.text })),
      ).get(note.id);
      const sections = [`## ${note.title}\n${meta.join(' · ')}\n\n${note.text}`];
      if (links && (links.outgoing.length || links.backlinks.length || links.unresolved.length)) {
        const lines = ['### Links'];
        if (links.outgoing.length) {
          lines.push(`- Links to: ${links.outgoing.map((t) => `[[${t}]]`).join(', ')}`);
        }
        if (links.backlinks.length) {
          lines.push(`- Backlinks: ${links.backlinks.map((t) => `[[${t}]]`).join(', ')}`);
        }
        if (links.unresolved.length) {
          lines.push(`- Unresolved: ${links.unresolved.map((t) => `[[${t}]]`).join(', ')}`);
        }
        sections.push(lines.join('\n'));
      }
      return asText(sections.join('\n\n'));
    },
  );

  const taxonomyTool = (kind: 'sources' | 'categories') =>
    server.registerTool(
      kind === 'sources' ? 'list_sources' : 'list_categories',
      {
        title: kind === 'sources' ? 'List note sources' : 'List note categories',
        description:
          kind === 'sources'
            ? 'List the origin systems (source values) across the hub notes, with how many notes each has — a map of where the archive came from before searching it.'
            : 'List the project/topic categories across the hub notes, with how many notes each has — a map of what the archive covers before searching it.',
        inputSchema: {},
      },
      async () => {
        const taxonomy = await store.listNoteTaxonomy();
        const rows = taxonomy[kind];
        if (rows.length === 0) {
          return asText(`No hub note carries a ${kind === 'sources' ? 'source' : 'category'} yet.`);
        }
        return asText(rows.map((row) => `- ${row.value}: ${row.count}`).join('\n'));
      },
    );
  taxonomyTool('sources');
  taxonomyTool('categories');

  server.registerTool(
    'list_components',
    {
      title: 'List Boetha UI components',
      description:
        'List the named Boetha UI components behind MindFerry Agent Network (agent orb, swipe review card, spring motion and more), optionally by category. Build with these instead of inventing look-alikes; indigo ink on warm paper is the identity.',
      inputSchema: {
        category: z.enum(['agent', 'board', 'review', 'notebook', 'motion']).optional(),
      },
    },
    async ({ category }) => asText(renderComponentList(category)),
  );

  server.registerTool(
    'get_component',
    {
      title: 'Read one Boetha UI component',
      description:
        'Read one Boetha component by id from list_components: description, CSS classes, props and usage rules.',
      inputSchema: {
        id: z.string().min(1).describe('Component id, such as "swipe-review-card"'),
      },
    },
    async ({ id }) => asText(renderComponent(id)),
  );

  if (allowNotes) {
    server.registerTool(
      'append_note',
      {
        title: 'Write a note into the hub',
        description:
          'Record a durable note other clients can read, optionally anchored to an archived thread.',
        inputSchema: {
          title: z.string().min(1).describe('Short label for the note'),
          text: z.string().min(1).describe('The note body, in Markdown'),
          threadId: z.string().min(1).optional().describe('Anchor the note to this thread'),
          surface: z
            .enum(HUB_SURFACES)
            .optional()
            .describe(
              'Which client is writing this note — claude.ai chat, Claude Code, an external agent, or other',
            ),
          sessionTag: z
            .string()
            .max(200)
            .optional()
            .describe('Free text distinguishing this session from others of the same surface'),
        },
      },
      async ({ title, text, threadId, surface, sessionTag }) => {
        const note = await store.appendNote({ title, text, threadId, surface, sessionTag, ...(proposeNotes ? { status: 'proposed' as const } : {}) });
        return asText(`Saved note ${note.id}.`);
      },
    );
  }

  if (allowArchive) {
    server.registerTool(
      'archive_thread',
      {
        title: 'Archive a full conversation',
        description:
          'Archive this conversation into the hub verbatim, turn by turn — not a summary. ' +
          'Use append_note for a short summary instead; use this when the user wants the ' +
          'conversation itself kept, the way "Save to MindFerry" keeps one from this app\'s own UI. ' +
          'Pass the same sourceId again later to update this thread instead of creating a new one. ' +
          'A conversation too long for one call goes in parts under one sourceId: the first ' +
          'part with startAt 0, each next part with startAt set to the number of turns sent so far.',
        inputSchema: {
          title: z.string().min(1).describe('A short, descriptive title for the conversation'),
          surface: z
            .enum(HUB_SURFACES)
            .optional()
            .describe(
              'Which client is archiving this: chat for claude.ai, code for Claude Code, agent for an external agent. Shown next to the conversation when browsing.',
            ),
          sourceId: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
              "A stable id for this conversation (e.g. the calling client's own conversation id). Reusing it updates the existing thread; omitting it always creates a new one.",
            ),
          messages: z
            .array(
              z.object({
                role: z.enum(['user', 'assistant']),
                text: z.string().min(1).max(200_000),
              }),
            )
            .min(1)
            .max(2000)
            .describe('Every turn, in order, verbatim — not a summary or excerpt'),
          startAt: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe(
              'For a conversation sent in parts: the index of the first turn in messages (0 for ' +
                'the first part). The turns before it are kept from earlier parts. Needs the same ' +
                'sourceId on every part. Omit to send the whole conversation in this call.',
            ),
        },
      },
      async ({ title, sourceId, surface, messages, startAt }) => {
        const bytes = messages.reduce(
          (total, message) => total + Buffer.byteLength(message.text),
          0,
        );
        if (bytes > maxArchiveBytes) {
          return {
            isError: true,
            ...asText(
              `This conversation is ${bytes} bytes, over the ${maxArchiveBytes}-byte limit for one archived thread. Archive it as several threads with different sourceIds instead.`,
            ),
          };
        }
        if (startAt !== undefined && startAt > 0 && !sourceId) {
          return {
            isError: true,
            ...asText('A part after the first needs the sourceId the first part used.'),
          };
        }
        try {
          const summary = await store.archiveThread({
            title,
            sourceId,
            surface,
            messages,
            startAt,
            maxBytes: maxArchiveBytes,
          });
          return asText(`Archived thread ${summary.id} (${summary.messageCount} messages).`);
        } catch (error) {
          if (error instanceof HubArchiveInputError) {
            return { isError: true, ...asText(error.message) };
          }
          throw error;
        }
      },
    );
  }

  if (openInChat && !readOnly) {
    server.registerTool(
      'open_in_chat',
      {
        title: 'Open an archived conversation as a MindFerry chat',
        description:
          "Turn an archived conversation into an ordinary chat in the person's MindFerry chat " +
          'list, so they can open it there and keep talking — the "Continue in chat" button, by ' +
          'prompt. Pass the thread id archive_thread or search_context returned. Each call makes ' +
          'a new chat, so call it once per conversation and only when the person asks for the ' +
          'chat in MindFerry; the archived thread itself is not changed.',
        inputSchema: {
          id: z
            .string()
            .min(1)
            .describe(
              'Thread id from archive_thread or search_context, such as "mindferry:abc123"',
            ),
        },
      },
      async ({ id }) => {
        const result = await openInChat(id);
        const text = describeOpenedChat(id, result);
        return result.status === 'opened' ? asText(text) : { isError: true, ...asText(text) };
      },
    );
  }

  if (library) {
    registerLibraryMcpTools(server, library.userId, library.service);
  }

  return server;
}
