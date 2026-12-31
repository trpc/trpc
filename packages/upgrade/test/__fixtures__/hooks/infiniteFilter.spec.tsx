import { fireEvent } from '@testing-library/react';
import * as React from 'react';
import { expect } from 'vitest';
import type { SpecRun } from '../../specDef';
import { ctx } from './infiniteFilter.trpc';

export const run: SpecRun = async (Component) => {
  ctx.queryClient.clear();
  const utils = ctx.renderApp(<Component />);
  const item = () => utils.getByTestId('item').textContent;

  await vi.waitFor(() => expect(item()).toMatch(/^fetch \d+$/));
  const before = item();

  fireEvent.click(utils.getByTestId('invalidate'));

  await vi.waitFor(() => {
    expect(item()).toMatch(/^fetch \d+$/);
    expect(item()).not.toBe(before);
  });
};
