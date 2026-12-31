import { useState } from 'react';
import { Button, Input, Spinner } from '@librechat/client';
import type { THubMindMapNode } from 'librechat-data-provider';
import { useHubNotebooksQuery, useHubNotebookQuery, useAskHubNotebookMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

/* Soft pastel topic tints, NotebookLM-style. Original palette, no Google assets. */
const TINTS = ['mf-nb-tint-0', 'mf-nb-tint-1', 'mf-nb-tint-2', 'mf-nb-tint-3', 'mf-nb-tint-4', 'mf-nb-tint-5'];
const tintFor = (topic: string): string => {
  let hash = 0;
  for (let i = 0; i < topic.length; i++) {
    hash = (hash * 31 + topic.charCodeAt(i)) >>> 0;
  }
  return TINTS[hash % TINTS.length];
};

function MindMap({ node, depth = 0 }: { node: THubMindMapNode; depth?: number }) {
  return (
    <li>
      <span
        className={
          depth === 0
            ? 'mf-nb-mm-root text-text-primary inline-block rounded-full px-3 py-1 text-sm font-semibold'
            : depth === 1
              ? 'text-text-primary inline-block rounded-full bg-surface-active px-2.5 py-0.5 text-xs font-medium'
              : 'text-text-secondary text-xs'
        }
      >
        {node.label}
      </span>
      {node.children != null && node.children.length > 0 && (
        <ul className="border-border-light ml-4 mt-1.5 flex flex-col gap-1.5 border-l pl-3">
          {node.children.map((child) => (
            <MindMap key={child.label} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function PaneTitle({ children, count }: { children: string; count?: number }) {
  return (
    <h3 className="text-text-primary flex items-baseline gap-2 text-[15px] font-semibold tracking-tight">
      {children}
      {count != null && <span className="text-text-tertiary text-xs font-normal">{count}</span>}
    </h3>
  );
}

/** Topic notebooks in a clean three-pane layout: Sources, Chat, Studio.
 *  Summary and answers cite the notebook sources; agent results wait in
 *  Review until approved. Audio overview uses the browser's own voices. */
export default function HubNotebooks({ allowedNoteIds }: { allowedNoteIds?: string[] }) {
  const localize = useLocalize();
  const booksQuery = useHubNotebooksQuery();
  const [topic, setTopic] = useState<string | undefined>(undefined);
  const [question, setQuestion] = useState('');
  const detailQuery = useHubNotebookQuery(topic);
  const askMutation = useAskHubNotebookMutation();
  const detail = detailQuery.data?.notebook;
  const allowed = allowedNoteIds ? new Set(allowedNoteIds) : undefined;
  const books = (booksQuery.data?.notebooks ?? [])
    .map((book) =>
      allowed
        ? { ...book, noteIds: book.noteIds.filter((id) => allowed.has(id)) }
        : book,
    )
    .filter((book) => !allowed || book.noteIds.length > 0)
    .map((book) => ({ ...book, noteCount: allowed ? book.noteIds.length : book.noteCount }));

  const playAudio = () => {
    if (!detail || typeof speechSynthesis === 'undefined') {
      return;
    }
    speechSynthesis.cancel();
    for (const line of detail.audio.lines) {
      const utterance = new SpeechSynthesisUtterance(line.text);
      utterance.rate = 1.02;
      utterance.pitch = line.speaker === 'Host A' ? 1 : 0.82;
      speechSynthesis.speak(utterance);
    }
  };

  if (booksQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner className="text-text-secondary h-6 w-6" />
      </div>
    );
  }
  if (booksQuery.isError) {
    return (
      <p className="text-text-secondary py-6 text-center text-sm">
        {localize('com_ui_context_hub_browse_load_error')}
      </p>
    );
  }

  const ask = () => {
    if (detail != null && question.trim()) {
      askMutation.mutate({ topic: detail.topic, question });
    }
  };

  return (
    <div className="mf-nb flex flex-col gap-3">
      <p className="text-text-secondary px-1 text-xs leading-relaxed">
        {localize('com_ui_context_hub_notebooks_hint')}
      </p>
      <div className="grid items-start gap-3 lg:grid-cols-[270px_minmax(0,1fr)_300px]">
        {/* Sources pane: notebook picker + selected notebook sources */}
        <section
          aria-label={localize('com_ui_context_hub_notebook_sources')}
          className="mf-nb-pane mf-rise flex flex-col gap-3 p-4"
        >
          <PaneTitle count={books.length}>
            {localize('com_ui_context_hub_notebook_sources')}
          </PaneTitle>
          <div
            className="mf-stagger flex flex-col gap-2"
            role="group"
            aria-label={localize('com_ui_context_hub_browse_tab_notebooks')}
          >
            {books.map((book) => (
              <button
                key={book.topic}
                type="button"
                aria-pressed={topic === book.topic}
                onClick={() => {
                  setTopic(book.topic);
                  askMutation.reset();
                }}
                className={`mf-nb-book ${tintFor(book.topic)} text-left ${topic === book.topic ? 'mf-nb-book-active' : ''}`}
              >
                <span className="text-text-primary block text-sm font-semibold leading-snug">
                  {book.topic}
                </span>
                <span className="text-text-secondary mt-0.5 block text-xs">
                  {localize('com_ui_context_hub_notebook_count', { 0: book.noteCount })} ·{' '}
                  {book.sources.join(', ')}
                </span>
              </button>
            ))}
          </div>
          {detail != null && (
            <ol className="mf-nb-sources flex max-h-72 flex-col gap-1 overflow-y-auto pr-1">
              {detail.sources.filter((source) => !allowed || allowed.has(source.id)).map((source, index) => (
                <li
                  key={source.id}
                  className="text-text-secondary flex items-start gap-2 rounded-xl px-2 py-1.5 text-xs leading-snug"
                >
                  <span className="mf-nb-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span>
                    <span className="text-text-primary block font-medium">{source.title}</span>
                    {source.source}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Chat pane: summary + scoped Q&A */}
        <section
          aria-label={localize('com_ui_context_hub_notebook_chat')}
          className="mf-nb-pane mf-rise flex min-h-[420px] flex-col gap-4 p-5"
          style={{ '--mf-delay': '60ms' } as React.CSSProperties}
        >
          <PaneTitle>{localize('com_ui_context_hub_notebook_chat')}</PaneTitle>
          {topic == null && (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <span className="mf-nb-orb" aria-hidden="true" />
              <p className="text-text-secondary max-w-xs text-sm leading-relaxed">
                {localize('com_ui_context_hub_notebook_pick')}
              </p>
            </div>
          )}
          {topic != null && detailQuery.isLoading && (
            <div className="flex flex-1 items-center justify-center">
              <Spinner className="text-text-secondary h-6 w-6" />
            </div>
          )}
          {detail != null && (
            <>
              <div>
                <h4 className="text-text-primary text-xl font-semibold tracking-tight">
                  {detail.topic}
                </h4>
                <p className="text-text-tertiary mt-0.5 text-xs">
                  {localize('com_ui_context_hub_notebook_count', { 0: detail.sources.length })}
                </p>
                <p className="text-text-secondary mt-3 text-sm leading-relaxed">
                  {detail.summary}
                </p>
                <ol className="mt-3 flex flex-wrap gap-1.5">
                  {detail.citations.map((citation, index) => (
                    <li
                      key={citation.noteId}
                      className="mf-nb-cite text-text-secondary rounded-full px-2.5 py-1 text-[11px] leading-none"
                    >
                      [{index + 1}] {citation.title}
                    </li>
                  ))}
                </ol>
              </div>
              {askMutation.data != null &&
                (askMutation.data.grounded ? (
                  <div className="mf-nb-answer mf-rise rounded-3xl p-4">
                    <p className="text-text-primary text-sm leading-relaxed">
                      {askMutation.data.answer}
                    </p>
                    <ol className="mt-3 flex flex-col gap-1.5">
                      {askMutation.data.citations.map((citation, index) => (
                        <li key={citation.noteId} className="text-text-secondary text-xs leading-snug">
                          <span className="mf-nb-num" aria-hidden="true">
                            {index + 1}
                          </span>{' '}
                          <span className="text-text-primary font-medium">{citation.title}</span>:{' '}
                          {citation.excerpt}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : (
                  <p className="text-text-secondary text-sm">
                    {localize('com_ui_context_hub_notebook_no_answer')}
                  </p>
                ))}
              <div className="mf-nb-ask mt-auto flex items-center gap-2 rounded-full p-1.5 pl-4">
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={localize('com_ui_context_hub_notebook_ask_placeholder')}
                  aria-label={localize('com_ui_context_hub_notebook_ask')}
                  className="mf-nb-ask-input flex-1"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      ask();
                    }
                  }}
                />
                <Button
                  size="sm"
                  className="mf-nb-ask-btn rounded-full"
                  disabled={askMutation.isLoading || !question.trim()}
                  onClick={ask}
                >
                  {localize('com_ui_context_hub_notebook_ask')}
                </Button>
              </div>
            </>
          )}
        </section>

        {/* Studio pane: mind map + audio overview */}
        <section
          aria-label={localize('com_ui_context_hub_notebook_studio')}
          className="mf-nb-pane mf-rise flex flex-col gap-4 p-4"
          style={{ '--mf-delay': '120ms' } as React.CSSProperties}
        >
          <PaneTitle>{localize('com_ui_context_hub_notebook_studio')}</PaneTitle>
          {detail == null ? (
            <p className="text-text-secondary text-sm leading-relaxed">
              {localize('com_ui_context_hub_notebook_studio_hint')}
            </p>
          ) : (
            <>
              <div className="mf-nb-card rounded-3xl p-4">
                <h4 className="text-text-primary text-sm font-semibold">
                  {localize('com_ui_context_hub_notebook_mindmap')}
                </h4>
                <ul className="mt-3 max-h-80 overflow-y-auto pr-1">
                  <MindMap node={detail.mindMap} />
                </ul>
              </div>
              <div className="mf-nb-card rounded-3xl p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-text-primary text-sm font-semibold">
                    {localize('com_ui_context_hub_notebook_audio')}
                  </h4>
                  <span className="text-text-tertiary text-xs">
                    ~{detail.audio.estimatedSeconds}s
                  </span>
                  <span className="ml-auto flex gap-1.5">
                    <Button size="sm" className="rounded-full" onClick={playAudio}>
                      {localize('com_ui_context_hub_notebook_play')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-full"
                      onClick={() => speechSynthesis?.cancel()}
                    >
                      {localize('com_ui_context_hub_notebook_stop')}
                    </Button>
                  </span>
                </div>
                <ul className="mt-3 flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
                  {detail.audio.lines.map((line, i) => (
                    <li
                      key={i}
                      className={`text-text-secondary rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                        line.speaker === 'Host A' ? 'mf-nb-host-a mr-6' : 'mf-nb-host-b ml-6'
                      }`}
                    >
                      <strong className="text-text-primary">{line.speaker}:</strong> {line.text}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
