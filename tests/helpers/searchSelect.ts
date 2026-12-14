import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Drives a SearchSelect the way a person does: open it, click the option with this value. `input` is the element with the select's test id. */
export async function pickSearch(input: HTMLElement, value: string): Promise<void> {
  await userEvent.click(input);
  const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
  if (!list) throw new Error('SearchSelect list did not open');
  const opt = list.querySelector(`[role="option"][data-value="${value}"]`);
  if (!opt) throw new Error(`SearchSelect has no option "${value}"`);
  await userEvent.click(opt as HTMLElement);
}

/** The chosen value of a SearchSelect input. */
export function searchValue(input: HTMLElement): string {
  return input.getAttribute('data-value') ?? '';
}

/** The option values the open list shows (opens it if closed). */
export async function searchOptionValues(input: HTMLElement): Promise<string[]> {
  if (input.getAttribute('aria-expanded') !== 'true') await userEvent.click(input);
  const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
  return list ? within(list).queryAllByRole('option').map((o) => o.getAttribute('data-value') ?? '') : [];
}

/** The option labels the open list shows (opens it if closed). */
export async function searchOptionLabels(input: HTMLElement): Promise<string[]> {
  if (input.getAttribute('aria-expanded') !== 'true') await userEvent.click(input);
  const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
  return list ? within(list).queryAllByRole('option').map((o) => o.textContent ?? '') : [];
}
