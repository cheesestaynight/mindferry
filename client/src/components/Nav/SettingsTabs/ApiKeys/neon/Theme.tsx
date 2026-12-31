import { Button } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import { Panel } from './Panel';

export type Look = { hue: number; glow: number; density: number; cards: number };

/** The look the design spec locks. Reset returns to it. */
export const DEFAULT_LOOK: Look = { hue: 0, glow: 70, density: 50, cards: 8 };

const SLIDERS: Array<{ key: keyof Look; label: TranslationKeys; min: number; max: number }> = [
  { key: 'hue', label: 'com_ui_context_hub_dash_nd_hue', min: -60, max: 60 },
  { key: 'glow', label: 'com_ui_context_hub_dash_nd_glow', min: 0, max: 100 },
  { key: 'density', label: 'com_ui_context_hub_dash_nd_density', min: 0, max: 100 },
  { key: 'cards', label: 'com_ui_context_hub_dash_nd_graph', min: 4, max: 12 },
];

export default function Theme({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
  const localize = useLocalize();
  return (
    <Panel title={localize('com_ui_context_hub_nd_panel_theme')}>
      <div>
        {SLIDERS.map(({ key, label, min, max }) => (
          <label key={key} className="nd-slider">
            <span>{localize(label)}</span>
            <b>{look[key]}</b>
            <input
              type="range"
              min={min}
              max={max}
              value={look[key]}
              aria-label={localize(label)}
              onChange={(event) => onChange({ ...look, [key]: Number(event.target.value) })}
            />
          </label>
        ))}
      </div>
      <div className="nd-actions">
        <Button size="sm" variant="outline" onClick={() => onChange(DEFAULT_LOOK)}>
          {localize('com_ui_context_hub_nd_theme_reset')}
        </Button>
      </div>
    </Panel>
  );
}
