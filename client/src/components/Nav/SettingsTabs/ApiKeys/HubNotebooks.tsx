import { useState } from 'react';
import { Button, Input, Spinner } from '@librechat/client';
import type { THubMindMapNode } from 'librechat-data-provider';
import { useHubNotebooksQuery, useHubNotebookQuery, useAskHubNotebookMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

function MindMap({ node, depth = 0 }: { node: THubMindMapNode; depth?: number }) {
  return (
    <li>
      <span className={depth === 0 ? 'text-text-primary mf-display text-base font-semibold' : 'text-text-secondary text-xs'}>
        {node.label}
      </span>
      {node.children != null && node.children.length > 0 && (
        <ul className="border-border-light ml-3 border-l pl-3">
          {node.children.map((child) => <MindMap key={child.label} node={child} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  );
}

/** NotebookLM-like topic notebooks: sources, summary, scoped Q&A with
 *  citations, mind map and a two-host audio overview played by the
 *  browser's built-in voices. Agent results wait in Review until approved. */
export default function HubNotebooks() {
  const localize = useLocalize();
  const booksQuery = useHubNotebooksQuery();
  const [topic, setTopic] = useState<string | undefined>(undefined);
  const [question, setQuestion] = useState('');
  const detailQuery = useHubNotebookQuery(topic);
  const askMutation = useAskHubNotebookMutation();
  const detail = detailQuery.data?.notebook;

  const playAudio = () => {
    if (!detail || typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    for (const line of detail.audio.lines) {
      const utterance = new SpeechSynthesisUtterance(line.text);
      utterance.rate = 1.02;
      utterance.pitch = line.speaker === 'Host A' ? 1 : 0.82;
      speechSynthesis.speak(utterance);
    }
  };

  if (booksQuery.isLoading) {
    return <div className="flex items-center justify-center py-10"><Spinner className="text-text-secondary h-6 w-6" /></div>;
  }
  if (booksQuery.isError) {
    return <p className="text-text-secondary py-6 text-center text-sm">{localize('com_ui_context_hub_browse_load_error')}</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-text-secondary text-xs">{localize('com_ui_context_hub_notebooks_hint')}</p>
      <div className="mf-stagger grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label={localize('com_ui_context_hub_browse_tab_notebooks')}>
        {(booksQuery.data?.notebooks ?? []).map((book) => (
          <button key={book.topic} type="button" aria-pressed={topic === book.topic}
            onClick={() => { setTopic(book.topic); askMutation.reset(); }}
            className={`mf-lift border-border-light rounded-2xl border p-3 text-left shadow-sm ${topic === book.topic ? 'bg-surface-active' : 'bg-surface-secondary'}`}>
            <span className="text-text-primary mf-display block text-sm font-semibold">{book.topic}</span>
            <span className="text-text-secondary text-xs">
              {localize('com_ui_context_hub_notebook_count', { 0: book.noteCount })} · {book.sources.join(', ')}
            </span>
          </button>
        ))}
      </div>
      {topic != null && detailQuery.isLoading && (
        <div className="flex items-center justify-center py-6"><Spinner className="text-text-secondary h-6 w-6" /></div>
      )}
      {detail != null && (
        <div className="mf-rise flex flex-col gap-4">
          <section aria-label={localize('com_ui_context_hub_notebook_summary')}>
            <h3 className="text-text-primary mf-display text-lg font-semibold">{localize('com_ui_context_hub_notebook_summary')}</h3>
            <p className="text-text-secondary text-sm leading-relaxed">{detail.summary}</p>
            <ol className="text-text-tertiary mt-2 list-decimal pl-5 text-xs">
              {detail.citations.map((c) => <li key={c.noteId}>{c.title}</li>)}
            </ol>
          </section>
          <section aria-label={localize('com_ui_context_hub_notebook_ask')}>
            <div className="flex gap-2">
              <Input value={question} onChange={(e) => setQuestion(e.target.value)}
                placeholder={localize('com_ui_context_hub_notebook_ask_placeholder')}
                aria-label={localize('com_ui_context_hub_notebook_ask')}
                onKeyDown={(e) => { if (e.key === 'Enter' && question.trim()) askMutation.mutate({ topic: detail.topic, question }); }} />
              <Button size="sm" disabled={askMutation.isLoading || !question.trim()}
                onClick={() => askMutation.mutate({ topic: detail.topic, question })}>
                {localize('com_ui_context_hub_notebook_ask')}
              </Button>
            </div>
            {askMutation.data != null && (
              askMutation.data.grounded ? (
                <div className="mt-2">
                  <p className="text-text-primary text-sm leading-relaxed">{askMutation.data.answer}</p>
                  <ol className="text-text-tertiary mt-1 list-decimal pl-5 text-xs">
                    {askMutation.data.citations.map((c) => <li key={c.noteId}>{c.title}: {c.excerpt}</li>)}
                  </ol>
                </div>
              ) : <p className="text-text-secondary mt-2 text-sm">{localize('com_ui_context_hub_notebook_no_answer')}</p>
            )}
          </section>
          <section aria-label={localize('com_ui_context_hub_notebook_mindmap')}>
            <h3 className="text-text-primary mf-display text-lg font-semibold">{localize('com_ui_context_hub_notebook_mindmap')}</h3>
            <ul><MindMap node={detail.mindMap} /></ul>
          </section>
          <section aria-label={localize('com_ui_context_hub_notebook_audio')}>
            <div className="flex items-center gap-2">
              <h3 className="text-text-primary mf-display text-lg font-semibold">{localize('com_ui_context_hub_notebook_audio')}</h3>
              <Button size="sm" variant="outline" onClick={playAudio}>{localize('com_ui_context_hub_notebook_play')}</Button>
              <Button size="sm" variant="outline" onClick={() => speechSynthesis?.cancel()}>{localize('com_ui_context_hub_notebook_stop')}</Button>
              <span className="text-text-tertiary text-xs">~{detail.audio.estimatedSeconds}s</span>
            </div>
            <ul className="mt-2 flex flex-col gap-1">
              {detail.audio.lines.map((line, i) => (
                <li key={i} className="text-text-secondary text-xs"><strong>{line.speaker}:</strong> {line.text}</li>
              ))}
            </ul>
          </section>
          <section aria-label={localize('com_ui_context_hub_notebook_sources')}>
            <h3 className="text-text-primary mf-display text-lg font-semibold">{localize('com_ui_context_hub_notebook_sources')}</h3>
            <ul className="text-text-secondary text-xs">
              {detail.sources.map((s) => <li key={s.id}>{s.title} · {s.source}</li>)}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
