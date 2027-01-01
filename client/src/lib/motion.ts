export const EASE = {
  fade: [0.4, 0, 0.6, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

export function sidePanelSlide(open: boolean): string {
  return open
    ? 'motion-safe:[transition:width_var(--motion-slow)_var(--ease-standard)]'
    : 'invisible motion-safe:[transition:width_var(--motion-slow)_var(--ease-standard),visibility_0s_var(--motion-slow)]';
}
