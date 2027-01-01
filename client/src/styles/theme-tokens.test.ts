import { describe, expect, it } from 'vitest';
import appEntry from '../main.tsx?raw';
import globalStylesheet from './global.css?raw';
import stylesheet from './tailwind.css?raw';
import packageManifest from '../../package.json?raw';
import tailwindConfig from '../../tailwind.config.cjs?raw';

function themeBlock(selector: string) {
  const block = stylesheet.match(new RegExp(`\\s\\${selector}\\s*\\{([^}]*)\\}`));
  if (!block) throw new Error(`Missing ${selector} theme block`);
  return block[1];
}

function oklchToken(block: string, token: string) {
  const value = block.match(
    new RegExp(`--${token}:\\s*(\\d+(?:\\.\\d+)?)\\s+(\\d+(?:\\.\\d+)?)\\s+(\\d+(?:\\.\\d+)?)`),
  );
  if (!value) throw new Error(`Missing --${token} OKLCH token`);
  return value.slice(1).map(Number) as [number, number, number];
}

function oklchToLinearRgb([lightness, chroma, hue]: [number, number, number]) {
  const radians = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(radians);
  const b = chroma * Math.sin(radians);
  const lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sRoot = lightness - 0.0894841775 * a - 1.291485548 * b;
  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const s = sRoot ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function relativeLuminance([red, green, blue]: number[]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe('operations semantic theme', () => {
  const root = themeBlock(':root');
  const operations = themeBlock('.operations-theme');
  const roleTokens = [
    'canvas',
    'surface',
    'surface-raised',
    'text-primary',
    'text-secondary',
    'hairline',
    'structural',
    'brand-primary',
    'brand-accent',
    'brand-link',
    'status-info',
    'focus-ring',
    'status-success',
    'status-warning',
    'status-danger',
    'status-unknown',
  ] as const;

  function contrastRatio(foreground: [number, number, number], background: [number, number, number]) {
    const foregroundLuminance = relativeLuminance(oklchToLinearRgb(foreground));
    const backgroundLuminance = relativeLuminance(oklchToLinearRgb(background));
    const lighter = Math.max(foregroundLuminance, backgroundLuminance);
    const darker = Math.min(foregroundLuminance, backgroundLuminance);
    return (lighter + 0.05) / (darker + 0.05);
  }

  it('defines the approved role tokens for light and dark modes', () => {
    const dark = themeBlock('.dark');

    for (const token of roleTokens) {
      expect(oklchToken(root, token)).toBeDefined();
      expect(oklchToken(dark, token)).toBeDefined();
    }

    expect(oklchToken(root, 'canvas')).toEqual([0.979, 0.0055, 260]);
    expect(oklchToken(root, 'surface')).toEqual([1, 0, 0]);
    expect(oklchToken(root, 'brand-primary')).toEqual([0.44, 0.115, 249]);
    expect(oklchToken(root, 'brand-navy')).toEqual([0.34, 0.089, 258.29]);
    expect(oklchToken(dark, 'canvas')).toEqual([0.155, 0.025, 259]);
    expect(oklchToken(dark, 'surface')).toEqual([0.193, 0.03, 259]);
    expect(oklchToken(dark, 'brand-primary')).toEqual([0.54, 0.12, 249]);
  });

  it.each([
    [':root', { canvas: 0.007, 'surface-hover': 0.007, 'surface-raised': 0.012, 'surface-pressed': 0.024, hairline: 0.014, 'button-border': 0.028 }],
    ['.dark', { canvas: 0.028, surface: 0.032, 'surface-hover': 0.036, 'surface-raised': 0.04, 'surface-pressed': 0.05, hairline: 0.04, 'button-border': 0.05 }],
  ])('keeps neutral surfaces and lines between plain grey and blue in %s', (selector, limits) => {
    const block = themeBlock(selector);
    for (const [token, most] of Object.entries(limits)) {
      const [, chroma, hue] = oklchToken(block, token);
      expect(chroma, `${token} is not plain grey`).toBeGreaterThanOrEqual(0.004);
      expect(chroma, `${token} is not blue`).toBeLessThanOrEqual(most);
      expect(hue, `${token} hue`).toBeGreaterThanOrEqual(255);
      expect(hue, `${token} hue`).toBeLessThanOrEqual(262);
    }
  });

  it.each([':root', '.dark'])('keeps text and control borders in the brand navy family in %s', (selector) => {
    const block = themeBlock(selector);
    for (const token of ['text-primary', 'text-secondary', 'text-placeholder', 'control-border']) {
      const [, chroma, hue] = oklchToken(block, token);
      expect(chroma, `${token} chroma`).toBeGreaterThanOrEqual(0.01);
      expect(hue, `${token} hue`).toBeGreaterThanOrEqual(250);
      expect(hue, `${token} hue`).toBeLessThanOrEqual(262);
    }
  });

  it('keeps navy headings and column names readable on every tinted surface', () => {
    for (const surface of ['canvas', 'surface', 'surface-hover', 'surface-raised', 'surface-pressed', 'accent', 'sidebar-active']) {
      expect(contrastRatio(oklchToken(root, 'brand-navy'), oklchToken(root, surface)), surface).toBeGreaterThanOrEqual(7);
    }
  });

  it.each([':root', '.dark'])('orders the working surfaces from resting to pressed in %s', (selector) => {
    const block = themeBlock(selector);
    const steps = ['surface', 'surface-hover', 'surface-raised', 'surface-pressed'].map((token) => oklchToken(block, token)[0]);
    const ordered = [...steps].sort((a, b) => (selector === '.dark' ? a - b : b - a));
    expect(steps).toEqual(ordered);
    expect(new Set(steps).size).toBe(steps.length);
  });

  it('uses the PSD logo navy for the application primary while the login keeps its own blue', () => {
    expect(stylesheet).toMatch(/:root:not\(\.dark\) body:has\(\.app-shell\) \{\s*--primary: var\(--brand-navy\);/);
    expect(contrastRatio(oklchToken(root, 'primary-foreground'), oklchToken(root, 'brand-navy'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([':root', '.dark'])('keeps every soft status label at AA contrast on its own tint and on working surfaces in %s', (selector) => {
    const block = themeBlock(selector);
    const pairs = [
      ['info-ink', 'info-soft'],
      ['success-ink', 'success-soft'],
      ['warning-foreground', 'warning-soft'],
      ['destructive-ink', 'destructive-soft'],
    ] as const;
    for (const [ink, soft] of pairs) {
      for (const surface of [soft, 'surface', 'surface-hover', 'canvas']) {
        expect(contrastRatio(oklchToken(block, ink), oklchToken(block, surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([':root', '.dark'])('keeps the focus ring visible on every working surface in %s', (selector) => {
    const block = themeBlock(selector);
    for (const surface of ['canvas', 'surface', 'surface-raised', 'accent']) {
      expect(contrastRatio(oklchToken(block, 'focus-ring'), oklchToken(block, surface)), surface).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps labels over video readable on every media surface', () => {
    for (const surface of ['media-stage', 'media-surface', 'media-raised']) {
      for (const ink of ['media-text', 'media-muted', 'media-accent', 'media-selected']) {
        expect(contrastRatio(oklchToken(root, ink), oklchToken(root, surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio(oklchToken(root, 'media-stage'), oklchToken(root, 'media-selected'))).toBeGreaterThanOrEqual(7);
  });

  it.each([':root', '.dark'])('keeps the talk button over video readable in %s', (selector) => {
    const action = oklchToken(themeBlock(selector), 'brand-primary');
    expect(contrastRatio(oklchToken(root, 'media-text'), action)).toBeGreaterThanOrEqual(4.5);
  });

  it('uses an AA-safe PSD blue for actions', () => {
    const primaryLuminance = relativeLuminance(
      oklchToLinearRgb(oklchToken(root, 'brand-primary')),
    );
    const contrastOnWhite = 1.05 / (primaryLuminance + 0.05);

    expect(contrastOnWhite).toBeGreaterThanOrEqual(4.5);
  });

  it.each([':root', '.dark'])('keeps empty input boundaries distinguishable on working surfaces in %s', (selector) => {
    const block = themeBlock(selector);
    const inputRole = root.match(/--input:\s*var\(--([\w-]+)\)/)![1];
    for (const surface of ['canvas', 'surface']) {
      expect(contrastRatio(oklchToken(block, inputRole), oklchToken(block, surface))).toBeGreaterThanOrEqual(3);
    }
  });

  it.each([':root', '.dark'])(
    'keeps primary button copy at AA contrast in %s',
    (selector) => {
      const block = themeBlock(selector);

      expect(
        contrastRatio(
          oklchToken(block, 'primary-foreground'),
          oklchToken(block, 'brand-primary'),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([':root', '.dark'])(
    'keeps small notification counts readable on solid danger badges in %s',
    (selector) => {
      const block = themeBlock(selector);
      expect(
        contrastRatio(oklchToken(block, 'destructive-foreground'), oklchToken(block, 'status-danger')),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([':root', '.dark'])(
    'keeps primary and secondary copy readable on canvas and working surfaces in %s',
    (selector) => {
      const block = themeBlock(selector);

      expect(
        contrastRatio(oklchToken(block, 'text-primary'), oklchToken(block, 'canvas')),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(oklchToken(block, 'text-primary'), oklchToken(block, 'surface')),
      ).toBeGreaterThanOrEqual(4.5);
      for (const surface of ['canvas', 'surface', 'surface-hover', 'surface-raised']) {
        expect(contrastRatio(oklchToken(block, 'text-secondary'), oklchToken(block, surface)), surface).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrastRatio(oklchToken(block, 'text-placeholder'), oklchToken(block, 'surface')),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(oklchToken(block, 'warning-foreground'), oklchToken(block, 'surface')),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([':root', '.dark'])(
    'keeps brand-coloured text readable on working surfaces in %s',
    (selector) => {
      const block = themeBlock(selector);

      expect(
        contrastRatio(oklchToken(block, 'brand-link'), oklchToken(block, 'surface')),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(oklchToken(block, 'brand-link'), oklchToken(block, 'canvas')),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each([':root', '.dark'])(
    'keeps the selected navigation label readable on its pill in %s',
    (selector) => {
      const block = themeBlock(selector);

      expect(
        contrastRatio(
          oklchToken(block, 'sidebar-active-foreground'),
          oklchToken(block, 'sidebar-active'),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('maps shadcn roles to one source of truth', () => {
    expect(root).toContain('--background: var(--canvas)');
    expect(root).toContain('--foreground: var(--text-primary)');
    expect(root).toContain('--card: var(--surface)');
    expect(root).toContain('--primary: var(--brand-primary)');
    expect(root).toContain('--muted-foreground: var(--text-secondary)');
    expect(root).toContain('--border: var(--hairline)');
    expect(root).toContain('--ring: var(--focus-ring)');
    expect(root).toContain('--success: var(--status-success)');
    expect(root).toContain('--warning: var(--status-warning)');
    expect(root).toContain('--destructive: var(--status-danger)');
    expect(operations).not.toMatch(/--(?:background|foreground|card|primary|border|ring):/);
  });

  it('exposes the unknown and brand-link roles as Tailwind colours', () => {
    expect(tailwindConfig).toContain("unknown: oklch('--status-unknown')");
    expect(tailwindConfig).toContain("link: oklch('--brand-link')");
    expect(tailwindConfig).toContain("accent: oklch('--brand-accent')");
  });

  it('does not recolor media with a global inversion filter', () => {
    expect(stylesheet).not.toMatch(/filter:\s*invert\(/);
  });

  it('serves Thai and English from one variable family with tabular figures for data', () => {
    const dependencies = JSON.parse(packageManifest).dependencies as Record<string, string>;

    expect(dependencies['@fontsource-variable/noto-sans-thai']).toBeTruthy();
    expect(dependencies['@fontsource/sarabun']).toBeUndefined();
    expect(dependencies['@fontsource/geist-sans']).toBeUndefined();
    expect(dependencies['@fontsource/inter']).toBeUndefined();

    expect(appEntry).toContain("import '@fontsource-variable/noto-sans-thai'");
    expect(stylesheet).toContain(
      "--font-sans: 'Noto Sans Thai Variable', ui-sans-serif, system-ui, sans-serif",
    );
    expect(operations).toContain('font-family: var(--font-sans)');
    expect(globalStylesheet).toContain('font-family: var(--font-sans)');
    expect(tailwindConfig).toContain("sans: ['var(--font-sans)']");
    expect(globalStylesheet).toContain('font-variant-numeric: tabular-nums');
  });

  it('keeps readable prose at 16px with 1.5 line height while compact roles stay distinct', () => {
    expect(tailwindConfig).toContain("caption: ['12px', { lineHeight: '18px' }]");
    expect(tailwindConfig).toContain("control: ['14px', { lineHeight: '20px' }]");
    expect(tailwindConfig).toContain("body: ['16px', { lineHeight: '24px' }]");
    expect(tailwindConfig).toContain("base: ['16px', { lineHeight: '24px' }]");
  });
});
