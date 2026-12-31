import { useState } from 'react';
import { Button } from '@librechat/client';
import { useLocalize, useReducedMotion } from '~/hooks';
import { cn } from '~/utils';

/** The latest updates on one line. The list is drawn twice so the loop has no seam. */
export default function Ticker({ items }: { items: Array<{ id: string; text: string }> }) {
  const localize = useLocalize();
  const reduced = useReducedMotion();
  const [choice, setChoice] = useState<boolean | null>(null);
  const moving = choice ?? !reduced;
  if (items.length === 0) {
    return null;
  }
  return (
    <section
      className={cn('nd-ticker', !moving && 'nd-ticker-still')}
      aria-label={localize('com_ui_context_hub_dash_nd_activity')}
    >
      <span className="nd-label nd-pink">{localize('com_ui_context_hub_nd_latest')}</span>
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
    </section>
  );
}
