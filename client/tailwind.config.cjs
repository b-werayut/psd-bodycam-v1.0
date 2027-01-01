const oklch = (token) => `oklch(var(${token}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  safelist: [
    'text-caption',
    'text-control',
    'text-body',
    'text-field',
    'text-subheading',
    'text-heading',
    'text-display',
  ],
  theme: {
    extend: {
      aria: { invalid: 'invalid="true"' },
      colors: {
        border: oklch('--border'),
        input: oklch('--input'),
        button: oklch('--button-border'),
        ring: oklch('--ring'),
        background: oklch('--background'),
        foreground: oklch('--foreground'),
        placeholder: oklch('--text-placeholder'),
        canvas: oklch('--canvas'),
        surface: {
          DEFAULT: oklch('--surface'),
          raised: oklch('--surface-raised'),
          hover: oklch('--surface-hover'),
          pressed: oklch('--surface-pressed'),
        },
        structural: oklch('--structural'),
        brand: {
          accent: oklch('--brand-accent'),
        },
        link: oklch('--brand-link'),
        unknown: oklch('--status-unknown'),
        primary: {
          DEFAULT: oklch('--primary'),
          foreground: oklch('--primary-foreground'),
        },
        secondary: {
          DEFAULT: oklch('--secondary'),
          foreground: oklch('--secondary-foreground'),
        },
        destructive: {
          DEFAULT: oklch('--destructive'),
          foreground: oklch('--destructive-foreground'),
          soft: oklch('--destructive-soft'),
          ink: oklch('--destructive-ink'),
        },
        info: {
          DEFAULT: oklch('--info'),
          foreground: oklch('--info-foreground'),
          soft: oklch('--info-soft'),
          ink: oklch('--info-ink'),
        },
        success: {
          DEFAULT: oklch('--success'),
          foreground: oklch('--success-foreground'),
          soft: oklch('--success-soft'),
          ink: oklch('--success-ink'),
        },
        warning: {
          DEFAULT: oklch('--warning'),
          foreground: oklch('--warning-foreground'),
          soft: oklch('--warning-soft'),
        },
        chart: {
          1: oklch('--chart-1'),
          2: oklch('--chart-2'),
          3: oklch('--chart-3'),
        },
        media: {
          stage: oklch('--media-stage'),
          surface: oklch('--media-surface'),
          raised: oklch('--media-raised'),
          line: oklch('--media-line'),
          foreground: oklch('--media-text'),
          muted: oklch('--media-muted'),
          accent: oklch('--media-accent'),
          selected: oklch('--media-selected'),
          danger: oklch('--media-danger'),
        },
        muted: {
          DEFAULT: oklch('--muted'),
          foreground: oklch('--muted-foreground'),
        },
        accent: {
          DEFAULT: oklch('--accent'),
          foreground: oklch('--accent-foreground'),
        },
        popover: {
          DEFAULT: oklch('--popover'),
          foreground: oklch('--popover-foreground'),
        },
        card: {
          DEFAULT: oklch('--card'),
          foreground: oklch('--card-foreground'),
        },
        ink: 'var(--heading-ink)',
        sidebar: {
          active: oklch('--sidebar-active'),
          'active-foreground': oklch('--sidebar-active-foreground'),
          disabled: oklch('--sidebar-disabled'),
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'var(--radius-medium)',
        sm: 'var(--radius-small)',
        xl: 'var(--radius-panel)',
        '2xl': 'var(--radius-large)',
      },
      spacing: {
        2: 'var(--space-inline)',
        3: 'var(--space-control)',
        4: 'var(--space-panel)',
        6: 'var(--space-section)',
        8: 'var(--space-page)',
      },
      boxShadow: {
        sm: 'var(--shadow-low)',
        md: 'var(--shadow-medium)',
        lg: 'var(--shadow-high)',
      },
      transitionDuration: {
        DEFAULT: 'var(--motion-base)',
        base: 'var(--motion-base)',
        slow: 'var(--motion-slow)',
      },
      transitionTimingFunction: {
        DEFAULT: 'var(--ease-standard)',
        standard: 'var(--ease-standard)',
      },
      fontFamily: {
        sans: ['var(--font-sans)'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        caption: ['12px', { lineHeight: '18px' }],
        control: ['14px', { lineHeight: '20px' }],
        body: ['16px', { lineHeight: '24px' }],
        field: ['16px', { lineHeight: '24px' }],
        subheading: ['18px', { lineHeight: '24px' }],
        heading: ['22px', { lineHeight: '28px' }],
        display: ['28px', { lineHeight: '36px' }],
        xs: ['12px', { lineHeight: '18px' }],
        sm: ['14px', { lineHeight: '20px' }],
        base: ['16px', { lineHeight: '24px' }],
        lg: ['18px', { lineHeight: '24px' }],
        xl: ['18px', { lineHeight: '24px' }],
        '2xl': ['22px', { lineHeight: '28px' }],
        '3xl': ['28px', { lineHeight: '36px' }],
        '4xl': ['28px', { lineHeight: '36px' }],
      },
      zIndex: {
        header: '30',
        'drawer-backdrop': '40',
        drawer: '50',
        popover: '55',
        toast: '60',
        tooltip: '70',
      },
    },
  },
  plugins: [
    require('tailwindcss-animate'),
    ({ addVariant }) => {
      addVariant('short-panel', '@media (max-width: 1023px) and (max-height: 700px)');
      addVariant('short-landscape', '@media (min-width: 560px) and (max-width: 1023px) and (max-height: 500px)');
    },
  ],
};
