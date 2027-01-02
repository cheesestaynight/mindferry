import { useState } from 'react';
import { Button } from '@librechat/client';
import { useLocalize, useReducedMotion } from '~/hooks';
import { cn } from '~/utils';

/**
 * Always-mounted Neon Dusk ticker strip. Seamless loop when real activity items exist
 * (repeating short 1-3 item feeds inside each track half so narrow feeds never leave a gap);
 * renders an explicit zero-activity state when the vault and task board have no entries yet.
 */
export default function Ticker({ items }: { items: Array<{ id: string; text: string }> }) {
  const localize = useLocalize();
  const reduced = useReducedMotion();
  const [choice, setChoice] = useState<boolean | null>(null);
  const hasItems = items.length > 0;
  const moving = hasItems && (choice ?? !reduced);

  const repeatCount = moving && items.length < 6 ? Math.ceil(6 / items.length) : 1;
  const trackItems = Array.from({ length: repeatCount }, (_, pass) =>
    items.map((item) => ({ key: `${item.id}-${pass}`, text: item.text })),
  ).flat();

  return (
    <section
      className={cn('nd-ticker', !moving && 'nd-ticker-still')}
      aria-label={localize('com_ui_context_hub_dash_nd_activity')}
    >
      <span className="nd-ticker-badge">{localize('com_ui_context_hub_nd_latest')}</span>
      {!hasItems ? (
        <p className="nd-note flex-1">{localize('com_ui_context_hub_nd_ticker_empty')}</p>
      ) : (
        <div className="nd-ticker-view">
          <div className="nd-ticker-track">
            <ul className="nd-ticker-half">
              {trackItems.map((item) => (
                <li key={item.key}>{item.text}</li>
              ))}
            </ul>
            {moving && (
              <ul className="nd-ticker-half" aria-hidden="true">
                {trackItems.map((item) => (
                  <li key={`dup-${item.key}`}>{item.text}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      <span className="nd-tag">
        {localize('com_ui_context_hub_nd_ticker_count', { 0: items.length })}
      </span>
      {hasItems && (
        <Button
          size="sm"
          variant="outline"
          aria-label={localize(
            moving ? 'com_ui_context_hub_nd_ticker_pause' : 'com_ui_context_hub_nd_ticker_play',
          )}
          onClick={() => setChoice(!moving)}
        >
          {localize(
            moving ? 'com_ui_context_hub_dash_nd_pause' : 'com_ui_context_hub_dash_nd_resume',
          )}
        </Button>
      )}
    </section>
  );
}
