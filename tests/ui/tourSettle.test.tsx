// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTour } from '@/ui/tour';
import { TutorialTour } from '@/ui/components/TutorialTour';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('a step whose only target is a sidebar link shows its bubble after the short wait', () => {
  vi.useFakeTimers();
  const nav = document.createElement('a');
  nav.setAttribute('data-testid', 'nav-import');
  nav.getBoundingClientRect = () => ({ top: 10, left: 10, width: 100, height: 20, bottom: 30, right: 110, x: 10, y: 10, toJSON() {} }) as DOMRect;
  document.body.appendChild(nav);
  act(() => useTour.setState({ open: true, step: 1 }));
  render(<TutorialTour />);
  const bubble = screen.getByTestId('tour-step-import');
  expect(bubble.style.visibility).toBe('hidden');
  act(() => { vi.advanceTimersByTime(600); });
  expect(screen.getByTestId('tour-step-import').style.visibility).toBe('');
});
