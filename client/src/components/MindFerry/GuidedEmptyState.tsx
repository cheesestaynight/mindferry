import { useCallback } from 'react';
import { Button, Spinner } from '@librechat/client';
import {
  useAddHubSampleNotesMutation,
  useHubSampleStatusQuery,
  useRemoveHubSampleNotesMutation,
} from '~/data-provider';
import { useLocalize, useSubmitMessage } from '~/hooks';
import type { TranslationKeys } from '~/hooks';

/**
 * Guided empty state for the landing screen. A user with no notes gets a
 * one click sample Library plus the starter tasks it enables; a user with
 * only sample notes gets those tasks as sendable prompts and a way to
 * remove the samples; a user with their own notes sees nothing, apart from
 * a small remove row while samples are still around. Any failure to load
 * the status hides the card rather than blocking the chat.
 */

const STARTER_TASKS: Array<{ labelKey: TranslationKeys; promptKey: TranslationKeys }> = [
  {
    labelKey: 'com_ui_mindferry_guided_prompt_ask_label',
    promptKey: 'com_ui_mindferry_guided_prompt_ask',
  },
  {
    labelKey: 'com_ui_mindferry_guided_prompt_summarize_label',
    promptKey: 'com_ui_mindferry_guided_prompt_summarize',
  },
  {
    labelKey: 'com_ui_mindferry_guided_prompt_plan_label',
    promptKey: 'com_ui_mindferry_guided_prompt_plan',
  },
];

export default function GuidedEmptyState() {
  const localize = useLocalize();
  const { data: status, isLoading, isError } = useHubSampleStatusQuery();
  const addSamples = useAddHubSampleNotesMutation();
  const removeSamples = useRemoveHubSampleNotesMutation();
  const { submitMessage } = useSubmitMessage();

  const sendPrompt = useCallback(
    (promptKey: TranslationKeys) => submitMessage({ text: localize(promptKey) }),
    [localize, submitMessage],
  );

  if (isLoading || isError || status == null) {
    return null;
  }

  const { sampleCount, ownNoteCount } = status;
  const mutationFailed = addSamples.isError || removeSamples.isError;

  if (ownNoteCount > 0 && sampleCount === 0) {
    return null;
  }

  if (ownNoteCount > 0) {
    return (
      <div className="mb-4 flex w-full flex-wrap items-center justify-center gap-2 px-4 text-sm">
        <span className="text-text-secondary">
          {localize('com_ui_mindferry_guided_sample_present')}
        </span>
        <button
          type="button"
          disabled={removeSamples.isLoading}
          onClick={() => removeSamples.mutate()}
          className="text-text-secondary hover:text-text-primary focus-visible:ring-text-primary cursor-pointer underline underline-offset-2 transition-colors focus-visible:ring-2 focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50"
        >
          {removeSamples.isLoading
            ? localize('com_ui_mindferry_guided_removing')
            : localize('com_ui_mindferry_guided_remove_samples')}
        </button>
        {mutationFailed && (
          <span className="text-status-error" role="alert">
            {localize('com_ui_mindferry_guided_error')}
          </span>
        )}
      </div>
    );
  }

  const hasSamples = sampleCount > 0;

  return (
    <section
      aria-label={localize(
        hasSamples ? 'com_ui_mindferry_guided_sample_title' : 'com_ui_mindferry_guided_empty_title',
      )}
      className="bg-surface-secondary fade-in mx-auto mb-8 w-full max-w-2xl rounded-2xl px-6 py-6"
    >
      <h2 className="text-text-primary mf-display text-xl font-semibold">
        {localize(
          hasSamples
            ? 'com_ui_mindferry_guided_sample_title'
            : 'com_ui_mindferry_guided_empty_title',
        )}
      </h2>
      <p className="text-text-secondary mt-2 text-sm leading-relaxed">
        {localize(
          hasSamples
            ? 'com_ui_mindferry_guided_sample_description'
            : 'com_ui_mindferry_guided_empty_description',
        )}
      </p>

      {!hasSamples && (
        <p className="text-text-secondary mt-3 text-sm">
          {localize('com_ui_mindferry_guided_try_after')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        {STARTER_TASKS.map(({ labelKey, promptKey }) =>
          hasSamples ? (
            <button
              key={promptKey}
              type="button"
              onClick={() => sendPrompt(promptKey)}
              className="bg-surface-primary text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:ring-text-primary flex max-w-[16rem] cursor-pointer flex-col items-start gap-0.5 rounded-2xl px-5 py-3.5 text-left transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-hidden"
            >
              <span className="text-text-primary text-xs font-semibold">{localize(labelKey)}</span>
              <span className="line-clamp-2 text-sm">{localize(promptKey)}</span>
            </button>
          ) : (
            <span
              key={promptKey}
              className="bg-surface-primary text-text-secondary flex max-w-[16rem] flex-col items-start gap-0.5 rounded-2xl px-5 py-3.5 text-left"
            >
              <span className="text-text-primary text-xs font-semibold">{localize(labelKey)}</span>
              <span className="line-clamp-2 text-sm">{localize(promptKey)}</span>
            </span>
          ),
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {hasSamples ? (
          <Button
            type="button"
            variant="outline"
            disabled={removeSamples.isLoading}
            onClick={() => removeSamples.mutate()}
          >
            {removeSamples.isLoading ? (
              <>
                <Spinner className="mr-2 h-4 w-4" />
                {localize('com_ui_mindferry_guided_removing')}
              </>
            ) : (
              localize('com_ui_mindferry_guided_remove_samples')
            )}
          </Button>
        ) : (
          <Button type="button" disabled={addSamples.isLoading} onClick={() => addSamples.mutate()}>
            {addSamples.isLoading ? (
              <>
                <Spinner className="mr-2 h-4 w-4" />
                {localize('com_ui_mindferry_guided_adding')}
              </>
            ) : (
              localize('com_ui_mindferry_guided_add_samples')
            )}
          </Button>
        )}
        {mutationFailed && (
          <span className="text-status-error text-sm" role="alert">
            {localize('com_ui_mindferry_guided_error')}
          </span>
        )}
      </div>
    </section>
  );
}
