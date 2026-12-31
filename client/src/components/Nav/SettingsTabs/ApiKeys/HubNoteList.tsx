import { useId, useState } from 'react';
import { ChevronDown, MessageSquarePlus, MessagesSquare } from 'lucide-react';
import {
  Button,
  Spinner,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  useToastContext,
} from '@librechat/client';
import type { THubNote, THubContinueRequest } from 'librechat-data-provider';
import { useContinueHubNoteMutation, useUpdateHubNoteMutation } from '~/data-provider';
import DeleteNoteButton from './DeleteNoteButton';
import { NotificationSeverity } from '~/common';
import { SURFACE_LABEL_KEYS, surfaceOf, taxonomyLabel } from './surface';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type NoteRowProps = {
  note: THubNote;
  continueTarget?: THubContinueRequest;
  onContinued: (conversationId: string) => void;
  onOpenThread: (threadId: string) => void;
};

/**
 * One note, collapsed to its title and a short preview until opened, so a long
 * note doesn't bury the rest. Opened, its actions come before the text so they
 * stay in reach however long the note is.
 */
function NoteRow({ note, continueTarget, onContinued, onOpenThread }: NoteRowProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const updateMutation = useUpdateHubNoteMutation({ onSuccess: () => setEditing(false) });
  const titleId = useId();
  const detailsId = useId();
  const continueMutation = useContinueHubNoteMutation({
    onSuccess: ({ conversationId }) => {
      showToast({
        message: localize('com_ui_context_hub_continue_success'),
        status: NotificationSeverity.SUCCESS,
      });
      onContinued(conversationId);
    },
    onError: () => {
      showToast({
        message: localize('com_ui_context_hub_continue_note_error'),
        status: NotificationSeverity.ERROR,
      });
    },
  });

  return (
    <li>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          aria-labelledby={titleId}
          aria-describedby={detailsId}
          className="mf-row hover:bg-surface-secondary flex w-full items-start gap-2 px-4 py-3 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span id={titleId} className="text-text-primary text-sm font-medium">
              {note.title}
            </span>
            <span id={detailsId} className="flex flex-col gap-0.5">
              <span className="text-text-secondary text-xs">
                {new Date(note.createdAt).toLocaleString()}
                {` · ${localize(SURFACE_LABEL_KEYS[surfaceOf(note.surface, note.source)])}`}
                {taxonomyLabel(note.source, note.category)
                  ? ` · ${taxonomyLabel(note.source, note.category)}`
                  : ''}
              </span>
              {!open && (
                <span className="text-text-tertiary line-clamp-2 text-xs break-words">
                  {note.text}
                </span>
              )}
            </span>
          </span>
          <ChevronDown
            className={cn(
              'text-text-secondary mt-0.5 h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-3 px-4 pb-3">
          {note.sessionTag != null && (
            <p className="text-text-secondary text-xs break-words">{note.sessionTag}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={continueMutation.isLoading}
              onClick={() => continueMutation.mutate({ id: note.id, target: continueTarget })}
            >
              {continueMutation.isLoading ? (
                <Spinner className="h-4 w-4" />
              ) : (
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
              )}
              {localize('com_ui_context_hub_continue')}
            </Button>
            {note.threadId != null && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5"
                onClick={() => onOpenThread(note.threadId as string)}
              >
                <MessagesSquare className="h-4 w-4" aria-hidden="true" />
                {localize('com_ui_context_hub_browse_note_open_thread')}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => { setDraft(note.text); setEditing(!editing); }}>
              {localize('com_ui_context_hub_note_edit')}
            </Button>
            <DeleteNoteButton note={note} />
          </div>
          {editing ? (
            <div className="space-y-2">
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={10}
                aria-label={localize('com_ui_context_hub_note_edit')}
                className="border-border-light bg-surface-primary text-text-primary w-full rounded-lg border p-2 text-sm" />
              <div className="flex gap-2">
                <Button size="sm" disabled={updateMutation.isLoading}
                  onClick={() => updateMutation.mutate({ id: note.id, text: draft })}>
                  {localize('com_ui_save')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                  {localize('com_ui_cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-text-primary text-sm break-words whitespace-pre-wrap">{note.text}</p>
          )}
          {note.links != null &&
            (note.links.outgoing.length > 0 ||
              note.links.backlinks.length > 0 ||
              note.links.unresolved.length > 0) && (
              <div className="text-text-secondary space-y-0.5 text-xs break-words">
                {note.links.outgoing.length > 0 && (
                  <p>
                    {localize('com_ui_context_hub_browse_note_links_to', {
                      0: note.links.outgoing.join(', '),
                    })}
                  </p>
                )}
                {note.links.backlinks.length > 0 && (
                  <p>
                    {localize('com_ui_context_hub_browse_note_backlinks', {
                      0: note.links.backlinks.join(', '),
                    })}
                  </p>
                )}
                {note.links.unresolved.length > 0 && (
                  <p>
                    {localize('com_ui_context_hub_browse_note_unresolved_links', {
                      0: note.links.unresolved.join(', '),
                    })}
                  </p>
                )}
              </div>
            )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

type HubNoteListProps = {
  notes: THubNote[];
  query: string;
  isLoading: boolean;
  isError: boolean;
  continueTarget?: THubContinueRequest;
  onContinued: (conversationId: string) => void;
  onOpenThread: (threadId: string) => void;
};

/** The archive's notes, newest first as given, with their loading, error and empty states. */
export default function HubNoteList({
  notes,
  query,
  isLoading,
  isError,
  continueTarget,
  onContinued,
  onOpenThread,
}: HubNoteListProps) {
  const localize = useLocalize();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner className="text-text-secondary h-6 w-6" />
      </div>
    );
  }
  if (isError) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm">
        {localize('com_ui_context_hub_browse_notes_load_error')}
      </p>
    );
  }
  if (notes.length === 0) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm">
        {localize(
          query
            ? 'com_ui_context_hub_browse_empty_search'
            : 'com_ui_context_hub_browse_empty_notes',
        )}
      </p>
    );
  }

  return (
    <ul className="divide-border-light border-border-light divide-y overflow-hidden rounded-xl border">
      {notes.map((note) => (
        <NoteRow
          key={note.id}
          note={note}
          continueTarget={continueTarget}
          onContinued={onContinued}
          onOpenThread={onOpenThread}
        />
      ))}
    </ul>
  );
}
