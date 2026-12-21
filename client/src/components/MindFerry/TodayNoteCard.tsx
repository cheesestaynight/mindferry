import { Button, Spinner } from '@librechat/client';
import { useCreateHubDailyNoteMutation, useListHubNotesQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';

/** Today's daily note on the home screen: preview if it exists, one tap to create it. */
export default function TodayNoteCard() {
  const localize = useLocalize();
  const notesQuery = useListHubNotesQuery();
  const daily = useCreateHubDailyNoteMutation();
  if (notesQuery.isLoading || notesQuery.isError) return null;
  const date = new Date().toLocaleDateString('en-CA');
  const note = (notesQuery.data?.notes ?? []).find((n) => n.title === `Daily ${date}`);
  const preview = note?.text.replace(/^#.*$/m, '').replace(/## (Focus|Notes|Links|Review)/g, '').replace(/-\s*\[\[Map\]\]/g, '').trim();
  return (
    <section aria-label={localize('com_ui_context_hub_daily_note')}
      className="mf-rise mf-lift mf-accent-edge border-border-light bg-surface-secondary/60 mx-auto mb-4 w-full max-w-2xl rounded-3xl border px-7 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-text-primary mf-display text-lg font-semibold tracking-tight">{localize('com_ui_context_hub_daily_note')} · {date}</h2>
          <p className="text-text-secondary mt-1 line-clamp-2 text-sm">
            {note ? (preview || localize('com_ui_mindferry_today_empty')) : localize('com_ui_mindferry_today_hint')}
          </p>
        </div>
        {!note && (
          <Button type="button" variant="outline" disabled={daily.isLoading} onClick={() => daily.mutate({ date })}>
            {daily.isLoading ? <Spinner className="mr-2 h-4 w-4" /> : null}
            {localize('com_ui_mindferry_today_create')}
          </Button>
        )}
      </div>
    </section>
  );
}
