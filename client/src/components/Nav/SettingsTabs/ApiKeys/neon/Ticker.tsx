import { useState } from 'react';
import { Button } from '@librechat/client';
import { useLocalize, useReducedMotion } from '~/hooks';
import { cn } from '~/utils';

/**
 * Always-present Neon Dusk ticker strip. Seamless loop when real activity items exist;
 * renders an explicit zero-activity line when the vault and task board have no entries yet.
 */
export default function Ticker({ items }: { items: Array<{ id: string; text: string }> }) {
  const localize = useLocalize();
  const reduced = useReducedMotion();
  const [choice, setChoice] = useState<boolean | null>(null);
  const hasItems = items.length > 0;
  const moving = hasItems && (choice ?? !reduced);

  return (
    <section
      className={cn('nd-ticker', !moving && 'nd-ticker-still')}
      aria-label={localize('com_ui_context_hub_dash_nd_activity')}
    >
      <span className="nd-ticker-badge">{localize('com_ui_context_hub_nd_latest')}</span>
      {!hasItems ? (
        <p className="nd-note">{localize('com_ui_context_hub_nd_ticker_empty')}</p>
      ) : (
        <>
          <div className="nd-ticker-view">
            <div className="nd-ticker-track">
              <ul className="flex">
                {items.map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
              {moving && (
                <ul className="flex" aria-hidden="true">
                  {items.map((item) => (
                    <li key={item.id}>{item.text}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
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
        </>
      )}
    </section>
  );
}
