const EXAMPLE_MARK = 'CHANGE_ME';

export const PLACEHOLDER_REASON = `still holds the ${EXAMPLE_MARK} value from the example file`;

export function isPlaceholder(value: string | undefined): boolean {
  return (value ?? '').toUpperCase().includes(EXAMPLE_MARK);
}
