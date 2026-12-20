import { Types } from 'mongoose';
import type {
  HubNoteInput,
  HubNoteRecord,
  HubNoteSurface,
  HubThreadRecord,
  HubMessageRecord,
  HubDataDeleteResult,
  HubThreadSearchQuery,
  HubThreadSearchResult,
  HubThreadChatLink,
  HubOAuthClientInput,
  HubOAuthClientRecord,
} from '~/types';
import type { IHubThread, IHubMessage } from '~/schema/hubThread';
import type { IHubOAuthClient } from '~/schema/hubOAuthClient';
import type { IHubNote } from '~/schema/hubNote';
import { tenantSafeBulkWrite } from '~/utils/tenantBulkWrite';
import logger from '~/config/winston';

export interface HubMethods {
  upsertHubThread: (userId: string, thread: HubThreadRecord) => Promise<void>;
  getHubThread: (userId: string, id: string) => Promise<HubThreadRecord | null>;
  searchHubThreads: (
    userId: string,
    params: HubThreadSearchQuery,
  ) => Promise<HubThreadSearchResult[]>;
  /** Most-recently-updated threads first, for browsing the archive without a search term. */
  listHubThreads: (
    userId: string,
    limit: number,
    surface?: HubNoteSurface,
  ) => Promise<HubThreadSearchResult[]>;
  /** Oldest first. With `limit`, the most recent `limit` notes, still oldest first. */
  listHubNotes: (userId: string, threadId?: string, limit?: number) => Promise<HubNoteRecord[]>;
  /** One of the user's own notes; `null` when the id is malformed or names another user's note. */
  getHubNote: (userId: string, id: string) => Promise<HubNoteRecord | null>;
  appendHubNote: (userId: string, note: HubNoteInput) => Promise<HubNoteRecord>;
  /** Deletes one of the user's own notes; `false` when the id is malformed or names no note of theirs. */
  deleteHubNote: (userId: string, id: string) => Promise<boolean>;
  updateHubNote: (userId: string, id: string, patch: { title?: string; text?: string; status?: 'proposed'|'approved'|'rejected'; category?: string }) => Promise<HubNoteRecord | null>;
  /** Best text match first; same term semantics as `searchHubThreads`. */
  searchHubNotes: (userId: string, query: string, limit: number) => Promise<HubNoteRecord[]>;
  /** How many of the user's notes carry `source`, or all of them when it is omitted. */
  countHubNotes: (userId: string, source?: string) => Promise<number>;
  /** Deletes every note of the user's carrying `source`; returns how many went. */
  deleteHubNotesBySource: (userId: string, source: string) => Promise<number>;
  deleteAllHubData: (userId: string) => Promise<HubDataDeleteResult>;
  /** Records chats opened from the user's own threads; a link to a thread they do not have is ignored. */
  linkHubThreadChats: (userId: string, links: HubThreadChatLink[]) => Promise<void>;
  /** Dynamic client registration (RFC 7591) is unauthenticated by design —
   *  no userId scoping, since a registered client belongs to the hub's OAuth
   *  server as a whole, not to whichever user's browser completes it. */
  registerHubOAuthClient: (client: HubOAuthClientInput) => Promise<HubOAuthClientRecord>;
  getHubOAuthClient: (clientId: string) => Promise<HubOAuthClientRecord | null>;
}

function toObjectId(userId: string): Types.ObjectId {
  return new Types.ObjectId(userId);
}

function buildSearchText(thread: HubThreadRecord): string {
  const pieces = [thread.title];
  for (const message of thread.messages) {
    for (const segment of message.segments) {
      pieces.push(segment.text);
    }
  }
  return pieces.join('\n');
}

function toMessageRecord(message: IHubMessage): HubMessageRecord {
  return {
    id: message.id,
    role: message.role,
    createdAt: message.createdAt,
    segments: message.segments.map((segment) => ({
      kind: segment.kind,
      text: segment.text,
      language: segment.language,
      name: segment.name,
    })),
    parentId: message.parentId,
    model: message.model,
  };
}

function toThreadRecord(doc: IHubThread): HubThreadRecord {
  return {
    id: doc.id,
    provider: doc.provider,
    surface: doc.surface,
    source: doc.source,
    category: doc.category,
    sourceId: doc.sourceId,
    title: doc.title,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    messages: doc.messages.map(toMessageRecord),
  };
}

/** `chat` is also what a thread archived before surfaces were recorded reads as. */
function surfaceFilter(surface: HubNoteSurface): Record<string, unknown> {
  if (surface === 'chat') {
    return { $or: [{ surface: 'chat' }, { surface: { $exists: false } }] };
  }
  return { surface };
}

function toSearchResult(doc: IHubThread): HubThreadSearchResult {
  return {
    id: doc.id,
    provider: doc.provider,
    surface: doc.surface,
    source: doc.source,
    category: doc.category,
    title: doc.title,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    messageCount: doc.messages.length,
    searchText: doc.searchText,
    ...(doc.chatConversationIds?.length
      ? { chatConversationIds: [...doc.chatConversationIds] }
      : {}),
  };
}

function toOAuthClientRecord(doc: IHubOAuthClient): HubOAuthClientRecord {
  return {
    clientId: doc.clientId,
    clientName: doc.clientName,
    redirectUris: doc.redirectUris,
    createdAt: doc.createdAt,
  };
}

function toNoteRecord(doc: IHubNote): HubNoteRecord {
  return {
    id: (doc._id as Types.ObjectId).toString(),
    title: doc.title,
    text: doc.text,
    threadId: doc.threadId,
    surface: doc.surface,
    source: doc.source,
    category: doc.category,
    sessionTag: doc.sessionTag,
    status: doc.status ?? 'approved',
    createdAt: doc.createdAt,
  };
}

export function createHubMethods(mongoose: typeof import('mongoose')): HubMethods {
  async function upsertHubThread(userId: string, thread: HubThreadRecord): Promise<void> {
    const HubThread = mongoose.models.HubThread;
    try {
      await HubThread.updateOne(
        { userId: toObjectId(userId), id: thread.id },
        {
          $set: {
            userId: toObjectId(userId),
            id: thread.id,
            provider: thread.provider,
            ...(thread.surface ? { surface: thread.surface } : {}),
            ...(thread.source ? { source: thread.source } : {}),
            ...(thread.category ? { category: thread.category } : {}),
            sourceId: thread.sourceId,
            title: thread.title,
            createdAt: thread.createdAt,
            updatedAt: thread.updatedAt,
            messages: thread.messages,
            searchText: buildSearchText(thread),
            syncedAt: new Date(),
          },
        },
        { upsert: true },
      );
    } catch (error) {
      logger.error('[upsertHubThread] Error archiving thread:', error);
      throw error;
    }
  }

  async function getHubThread(userId: string, id: string): Promise<HubThreadRecord | null> {
    try {
      const HubThread = mongoose.models.HubThread;
      const doc = (await HubThread.findOne({
        userId: toObjectId(userId),
        id,
      }).lean()) as IHubThread | null;
      return doc ? toThreadRecord(doc) : null;
    } catch (error) {
      logger.error('[getHubThread] Error reading thread:', error);
      throw error;
    }
  }

  async function searchHubThreads(
    userId: string,
    params: HubThreadSearchQuery,
  ): Promise<HubThreadSearchResult[]> {
    const query = params.query.trim();
    if (query.length === 0) {
      return [];
    }
    try {
      const HubThread = mongoose.models.HubThread;
      const filter: Record<string, unknown> = {
        userId: toObjectId(userId),
        $text: { $search: query },
      };
      if (params.providers && params.providers.length > 0) {
        filter.provider = { $in: params.providers };
      }
      if (params.surface) {
        Object.assign(filter, surfaceFilter(params.surface));
      }

      const docs = (await HubThread.find(filter, { score: { $meta: 'textScore' } })
        .sort({ score: { $meta: 'textScore' } })
        .limit(params.limit)
        .lean()) as unknown as IHubThread[];

      return docs.map(toSearchResult);
    } catch (error) {
      logger.error('[searchHubThreads] Error searching threads:', error);
      throw error;
    }
  }

  async function listHubThreads(
    userId: string,
    limit: number,
    surface?: HubNoteSurface,
  ): Promise<HubThreadSearchResult[]> {
    try {
      const HubThread = mongoose.models.HubThread;
      const filter: Record<string, unknown> = { userId: toObjectId(userId) };
      if (surface) {
        Object.assign(filter, surfaceFilter(surface));
      }
      const docs = (await HubThread.find(filter)
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean()) as unknown as IHubThread[];

      return docs.map(toSearchResult);
    } catch (error) {
      logger.error('[listHubThreads] Error listing threads:', error);
      throw error;
    }
  }

  async function listHubNotes(
    userId: string,
    threadId?: string,
    limit?: number,
  ): Promise<HubNoteRecord[]> {
    try {
      const HubNote = mongoose.models.HubNote;
      const filter: Record<string, unknown> = { userId: toObjectId(userId) };
      if (threadId !== undefined) {
        filter.threadId = threadId;
      }
      if (limit === undefined) {
        const docs = (await HubNote.find(filter)
          .sort({ createdAt: 1 })
          .lean()) as unknown as IHubNote[];
        return docs.map(toNoteRecord);
      }
      const newest = (await HubNote.find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean()) as unknown as IHubNote[];
      return newest.reverse().map(toNoteRecord);
    } catch (error) {
      logger.error('[listHubNotes] Error listing notes:', error);
      throw error;
    }
  }

  async function getHubNote(userId: string, id: string): Promise<HubNoteRecord | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    try {
      const HubNote = mongoose.models.HubNote;
      const doc = (await HubNote.findOne({
        _id: new Types.ObjectId(id),
        userId: toObjectId(userId),
      }).lean()) as unknown as IHubNote | null;
      return doc ? toNoteRecord(doc) : null;
    } catch (error) {
      logger.error('[getHubNote] Error reading note:', error);
      throw error;
    }
  }

  async function searchHubNotes(
    userId: string,
    query: string,
    limit: number,
  ): Promise<HubNoteRecord[]> {
    const terms = query.trim();
    if (terms.length === 0) {
      return [];
    }
    try {
      const HubNote = mongoose.models.HubNote;
      const docs = (await HubNote.find(
        { userId: toObjectId(userId), $text: { $search: terms } },
        { score: { $meta: 'textScore' } },
      )
        .sort({ score: { $meta: 'textScore' } })
        .limit(limit)
        .lean()) as unknown as IHubNote[];
      return docs.map(toNoteRecord);
    } catch (error) {
      logger.error('[searchHubNotes] Error searching notes:', error);
      throw error;
    }
  }

  async function appendHubNote(userId: string, note: HubNoteInput): Promise<HubNoteRecord> {
    try {
      const HubNote = mongoose.models.HubNote;
      const doc = await HubNote.create({
        userId: toObjectId(userId),
        title: note.title,
        text: note.text,
        threadId: note.threadId,
        surface: note.surface,
        source: note.source,
        category: note.category,
        sessionTag: note.sessionTag,
        status: note.status ?? 'approved',
      });
      return toNoteRecord(doc);
    } catch (error) {
      logger.error('[appendHubNote] Error appending note:', error);
      throw error;
    }
  }

  async function deleteHubNote(userId: string, id: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) {
      return false;
    }
    try {
      const HubNote = mongoose.models.HubNote;
      const result = await HubNote.deleteOne({
        _id: new Types.ObjectId(id),
        userId: toObjectId(userId),
      });
      return (result.deletedCount ?? 0) > 0;
    } catch (error) {
      logger.error('[deleteHubNote] Error deleting note:', error);
      throw error;
    }
  }

  async function updateHubNote(userId: string, id: string, patch: { title?: string; text?: string; status?: 'proposed'|'approved'|'rejected'; category?: string }): Promise<HubNoteRecord | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const HubNote = mongoose.models.HubNote;
    const doc = await HubNote.findOneAndUpdate(
      { _id: new Types.ObjectId(id), userId: toObjectId(userId) },
      { $set: patch }, { new: true }).lean() as unknown as IHubNote | null;
    return doc ? toNoteRecord(doc) : null;
  }

  async function countHubNotes(userId: string, source?: string): Promise<number> {
    try {
      const HubNote = mongoose.models.HubNote;
      const filter: Record<string, unknown> = { userId: toObjectId(userId) };
      if (source !== undefined) {
        filter.source = source;
      }
      return await HubNote.countDocuments(filter);
    } catch (error) {
      logger.error('[countHubNotes] Error counting notes:', error);
      throw error;
    }
  }

  async function deleteHubNotesBySource(userId: string, source: string): Promise<number> {
    try {
      const HubNote = mongoose.models.HubNote;
      const result = await HubNote.deleteMany({ userId: toObjectId(userId), source });
      return result.deletedCount ?? 0;
    } catch (error) {
      logger.error('[deleteHubNotesBySource] Error deleting notes:', error);
      throw error;
    }
  }

  async function linkHubThreadChats(userId: string, links: HubThreadChatLink[]): Promise<void> {
    if (links.length === 0) {
      return;
    }
    try {
      const HubThread = mongoose.models.HubThread;
      await tenantSafeBulkWrite(
        HubThread,
        links.map((link) => ({
          updateOne: {
            filter: { userId: toObjectId(userId), id: link.threadId },
            update: { $addToSet: { chatConversationIds: link.conversationId } },
          },
        })),
        { ordered: false },
      );
    } catch (error) {
      logger.error('[linkHubThreadChats] Error linking chats to threads:', error);
      throw error;
    }
  }

  async function deleteAllHubData(userId: string): Promise<HubDataDeleteResult> {
    try {
      const HubThread = mongoose.models.HubThread;
      const HubNote = mongoose.models.HubNote;
      const [threads, notes] = await Promise.all([
        HubThread.deleteMany({ userId: toObjectId(userId) }),
        HubNote.deleteMany({ userId: toObjectId(userId) }),
      ]);
      return {
        deletedThreads: threads.deletedCount ?? 0,
        deletedNotes: notes.deletedCount ?? 0,
      };
    } catch (error) {
      logger.error('[deleteAllHubData] Error deleting hub data:', error);
      throw error;
    }
  }

  async function registerHubOAuthClient(
    client: HubOAuthClientInput,
  ): Promise<HubOAuthClientRecord> {
    try {
      const HubOAuthClient = mongoose.models.HubOAuthClient;
      const doc = await HubOAuthClient.create({
        clientId: client.clientId,
        clientName: client.clientName,
        redirectUris: client.redirectUris,
      });
      return toOAuthClientRecord(doc);
    } catch (error) {
      logger.error('[registerHubOAuthClient] Error registering OAuth client:', error);
      throw error;
    }
  }

  async function getHubOAuthClient(clientId: string): Promise<HubOAuthClientRecord | null> {
    try {
      const HubOAuthClient = mongoose.models.HubOAuthClient;
      const doc = (await HubOAuthClient.findOne({ clientId }).lean()) as IHubOAuthClient | null;
      return doc ? toOAuthClientRecord(doc) : null;
    } catch (error) {
      logger.error('[getHubOAuthClient] Error reading OAuth client:', error);
      throw error;
    }
  }

  return {
    upsertHubThread,
    getHubThread,
    searchHubThreads,
    listHubThreads,
    listHubNotes,
    getHubNote,
    searchHubNotes,
    appendHubNote,
    deleteHubNote,
    updateHubNote,
    countHubNotes,
    deleteHubNotesBySource,
    deleteAllHubData,
    linkHubThreadChats,
    registerHubOAuthClient,
    getHubOAuthClient,
  };
}
