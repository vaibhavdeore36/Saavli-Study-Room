/** Saavli Study Room - Tailwind config.
 *  Colours are semantic tokens backed by CSS variables (see src/tailwind.css),
 *  so light / dark mode is a single variable swap with no `dark:` variants. */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const tone = (n) => ({ DEFAULT: v(n), bg: v(`${n}-bg`), fg: v(`${n}-fg`), bd: v(`${n}-bd`) });

module.exports = {
  content: ['./index.html', './js/**/*.js'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Noto Sans Devanagari"', 'sans-serif'],
      },
      colors: {
        bg: v('bg'), card: v('card'), card2: v('card2'), line: v('line'),
        ink: v('ink'), mute: v('mute'), faint: v('faint'),
        acc: { ...tone('acc'), on: v('on-acc') },
        ok: tone('ok'), bad: tone('bad'), warn: tone('warn'), info: tone('info'),
      },
      boxShadow: { xs: '0 1px 1px rgb(15 23 42 / .04)', card: '0 1px 2px rgb(15 23 42 / .04), 0 10px 28px -14px rgb(15 23 42 / .14)', nav: '0 10px 32px -6px rgb(15 23 42 / .28)' },
      keyframes: {
        up: { from: { transform: 'translateY(18px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
        fade: { from: { opacity: 0 }, to: { opacity: 1 } },
        pop: { '0%': { transform: 'scale(.92)', opacity: 0 }, '100%': { transform: 'none', opacity: 1 } },
      },
      animation: { up: 'up .22s ease-out', fade: 'fade .18s ease-out', pop: 'pop .18s ease-out' },
    },
  },
  plugins: [],
};
