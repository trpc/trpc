import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { expect, vi } from 'vitest';
import type { SpecRun } from '../../specDef';
import { ctx, fixtureStateResource } from './utilsOptions.trpc';

export const run: SpecRun = async (Component) => {
  expect(Component).toBeDefined();
  using _state = fixtureStateResource();

  const utils = ctx.renderApp(<Component />);
  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('byId: success');
  });

  // `revert: false`: the cancelled fetch leaves its error instead of the state from before it
  await userEvent.click(utils.getByTestId('cancel'));
  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('list: error');
  });

  // `throwOnError: true`: the failed refetch rejects
  await userEvent.click(utils.getByTestId('reset'));
  await vi.waitFor(() => {
    expect(utils.container).toHaveTextContent('reset: rejected');
  });
};
