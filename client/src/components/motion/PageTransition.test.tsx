import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PageTransition } from './PageTransition';

const originalTransition = Object.getOwnPropertyDescriptor(document, 'startViewTransition');

afterEach(() => {
  if (originalTransition) Object.defineProperty(document, 'startViewTransition', originalTransition);
  else Reflect.deleteProperty(document, 'startViewTransition');
});

function StatefulPage() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>Count {count}</button>;
}

it.each([true, false])('resets page state on navigation and retains the wrapper only with native transitions (native=%s)', async (native) => {
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: native ? vi.fn() : undefined });
  const view = render(<PageTransition transitionKey="/first"><StatefulPage /></PageTransition>);
  const wrapper = view.container.firstElementChild;
  expect(wrapper).toHaveClass('page-content-entry');
  await userEvent.click(screen.getByRole('button', { name: 'Count 0' }));
  expect(screen.getByRole('button', { name: 'Count 1' })).toBeInTheDocument();

  view.rerender(<PageTransition transitionKey="/second"><StatefulPage /></PageTransition>);

  expect(screen.getByRole('button', { name: 'Count 0' })).toBeInTheDocument();
  expect(view.container.firstElementChild === wrapper).toBe(native);
});
