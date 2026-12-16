import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import stylesheet from './global.css?raw';

const css = parse(stylesheet);

function animationTiming(selector: string) {
  let animation = '';
  css.walkRules(selector, (rule) => {
    if (rule.parent?.type === 'root') {
      rule.walkDecls('animation', (declaration) => { animation = declaration.value; });
    }
  });
  const times = [...animation.matchAll(/(\d*\.?\d+)(ms|s)\b/g)]
    .map((match) => Number(match[1]) * (match[2] === 's' ? 1000 : 1));
  if (!times.length) throw new Error(`Missing animation timing for ${selector}`);
  return { duration: times[0] ?? 0, delay: times[1] ?? 0 };
}

describe('page transitions', () => {
  it('keeps the incoming page hidden until the outgoing page has finished', () => {
    const outgoing = animationTiming('::view-transition-old(page-content)');
    const incoming = animationTiming('::view-transition-new(page-content)');
    expect(incoming.delay).toBeGreaterThanOrEqual(outgoing.duration + outgoing.delay);
  });

  it('reveals incoming content from fully transparent so text never appears early', () => {
    let opacity: string | undefined;
    css.walkAtRules('keyframes', (keyframes) => {
      if (keyframes.params !== 'page-content-enter') return;
      keyframes.walkRules('from', (rule) => {
        rule.walkDecls('opacity', (declaration) => { opacity = declaration.value; });
      });
    });
    expect(opacity).toBe('0');
  });

  it('uses the same reveal duration with and without native view transitions', () => {
    const native = animationTiming('::view-transition-new(page-content)');
    const fallback = animationTiming('.page-transition-fallback');
    expect(fallback.duration).toBe(native.duration);
  });
});
