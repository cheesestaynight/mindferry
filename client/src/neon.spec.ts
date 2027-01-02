import fs from 'node:fs';
import path from 'node:path';

const read = (file: string): string => fs.readFileSync(path.join(__dirname, file), 'utf8');

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

describe('Neon Dusk stage', () => {
  const css = read('neon.css');
  const spec = read('../../docs/second-brain-design.md');
  const locked = [...spec.matchAll(/\| `(--nd-[a-z0-9]+)`\s*\| `(#[0-9a-f]{6})`/g)].map(
    ([, token, value]) => ({ token, value }),
  );
  const valueOf = (token: string): string =>
    css.match(new RegExp(`${token}: (#[0-9a-f]{6});`))?.[1] ?? '';

  it('locks twelve tokens in the design spec', () => {
    expect(locked).toHaveLength(12);
  });

  it.each(locked)('paints $token as the spec says', ({ token, value }) => {
    expect(valueOf(token)).toBe(value);
  });

  it('locks the core Neon Dusk sample hexes and JetBrains Mono stack', () => {
    expect(valueOf('--nd-bg')).toBe('#05050e');
    expect(valueOf('--nd-panel')).toBe('#0d0d1c');
    expect(valueOf('--nd-pink')).toBe('#ff5da2');
    expect(valueOf('--nd-lav')).toBe('#a78bfa');
    expect(css).toContain("--nd-font: 'JetBrains Mono'");
  });

  it('enforces square corners with zero non-zero border-radius declarations', () => {
    const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const radii = [...uncommented.matchAll(/border-radius:\s*([^;]+);/g)].map(([, value]) =>
      value.trim(),
    );
    expect(radii.length).toBeGreaterThan(0);
    for (const radius of radii) {
      expect(radius).toBe('0');
    }
  });

  it('keeps disabled button ink at 4.5:1 and disabled edge at 3:1 contrast', () => {
    expect(css).toContain('.nd button:disabled');
    expect(contrast(valueOf('--nd-dim'), valueOf('--nd-bg2'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(valueOf('--nd-edge'), valueOf('--nd-bg2'))).toBeGreaterThanOrEqual(3);
  });

  it.each(['text', 'muted', 'dim', 'pink', 'lav', 'lav2'])(
    'keeps %s text readable on every surface',
    (name) => {
      for (const surface of ['bg', 'bg2', 'panel']) {
        const ratio = contrast(valueOf(`--nd-${name}`), valueOf(`--nd-${surface}`));
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('draws the edge of a control at 3:1 on a panel', () => {
    expect(contrast(valueOf('--nd-edge'), valueOf('--nd-panel'))).toBeGreaterThanOrEqual(3);
  });

  it('sets no text under 12px', () => {
    const sizes = [...css.matchAll(/font-size: ([\d.]+)rem/g)].map(([, rem]) => Number(rem) * 16);
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });

  it('keeps the reduced-motion tab rule to motion only', () => {
    const rules = [...read('style.css').matchAll(/([^{}]*\.mf-tab,[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, , body] of rules) {
      expect(body).not.toMatch(/width|font-size|border-radius/);
    }
  });
});
