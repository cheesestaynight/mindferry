import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { TLibraryCitedAnswer, TLibraryCitation } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';

const GROUNDING_LABEL: Record<TLibraryCitedAnswer['grounding'], TranslationKeys> = {
  library: 'com_library_cited_grounding_library',
  general: 'com_library_cited_grounding_general',
  no_source: 'com_library_cited_grounding_no_source',
};

const MARKER = /\[(\d+)\]/g;

/**
 * Renders a cited answer: inline `[n]` chips that open the matching source in
 * the panel below, an honest grounding label from the server (from your
 * Library / general knowledge / no source found), and the sources panel with
 * each record's exact excerpt, source, category and date. Citation metadata
 * comes from retrieved records, so a chip can only point at a real source.
 */
export default function CitedAnswer({ result }: { result: TLibraryCitedAnswer }) {
  const localize = useLocalize();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const byIndex = new Map(result.citations.map((citation) => [citation.index, citation]));

  const parts: Array<{ text: string; citation?: TLibraryCitation }> = [];
  let last = 0;
  for (const match of result.answer.matchAll(MARKER)) {
    const at = match.index ?? 0;
    if (at > last) {
      parts.push({ text: result.answer.slice(last, at) });
    }
    const citation = byIndex.get(Number.parseInt(match[1], 10));
    parts.push({ text: match[0], citation });
    last = at + match[0].length;
  }
  if (last < result.answer.length) {
    parts.push({ text: result.answer.slice(last) });
  }

  return (
    <section
      aria-label={localize('com_library_cited_answer')}
      data-testid="library-cited-answer"
      className="border-border-light bg-surface-primary flex flex-col gap-4 rounded-xl border p-5"
    >
      <p
        role="status"
        data-testid="library-cited-grounding"
        className="text-text-secondary text-xs font-medium tracking-wide uppercase"
      >
        {localize(GROUNDING_LABEL[result.grounding])}
        {result.grounding === 'library' &&
          ` · ${localize('com_library_cited_source_count', { 0: result.citations.length })}`}
      </p>

      <p className="text-text-primary text-sm whitespace-pre-wrap">
        {parts.map((part, i) =>
          part.citation ? (
            <button
              key={i}
              type="button"
              data-testid={`library-citation-chip-${part.citation.index}`}
              aria-label={localize('com_library_cited_chip', {
                0: part.citation.index,
                1: part.citation.title,
              })}
              aria-expanded={openIndex === part.citation.index}
              onClick={() =>
                setOpenIndex(openIndex === part.citation.index ? null : part.citation.index)
              }
              className="bg-surface-secondary text-accent-primary hover:bg-surface-hover mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 align-super text-[11px] font-bold"
            >
              {part.citation.index}
            </button>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </p>

      {result.citations.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-text-primary font-serif text-base font-semibold">
            {localize('com_library_cited_sources')}
          </h2>
          <ol className="flex flex-col gap-2">
            {result.citations.map((citation) => {
              const open = openIndex === citation.index;
              const meta = [
                citation.source,
                citation.category,
                citation.date ? citation.date.slice(0, 10) : undefined,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <li
                  key={citation.index}
                  data-testid={`library-citation-source-${citation.index}`}
                  className="border-border-light rounded-xl border p-4"
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenIndex(open ? null : citation.index)}
                    className="text-text-primary w-full text-left text-sm font-medium"
                  >
                    [{citation.index}] {citation.title}
                  </button>
                  {meta && <p className="text-text-secondary mt-0.5 text-xs">{meta}</p>}
                  {open && (
                    <>
                      <blockquote className="text-text-secondary mt-2 text-sm whitespace-pre-wrap">
                        {citation.excerpt}
                      </blockquote>
                      {citation.kind === 'document' && (
                        <Link
                          to={`/library/${citation.id}`}
                          className="text-accent-primary mt-2 inline-block text-sm font-medium underline"
                        >
                          {localize('com_library_cited_open')}
                        </Link>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
