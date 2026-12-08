import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Papa from 'papaparse';
import { AppProviders } from './app/AppProviders';
import { AppShell } from './App';

describe('Header import progress', () => {
  const OriginalWorker = global.Worker;
  // Completion is released explicitly by the test instead of by a wall-clock
  // timer, so the transient "importing" state cannot elapse before it is
  // asserted (e.g. when an unrelated synchronous render blocks the event loop).
  let completeImport;

  beforeEach(() => {
    // Mock Papa.parse for fast CSV processing
    vi.spyOn(Papa, 'parse').mockImplementation((file, options) => {
      const rows = [{ Date: '2025-06-01' }];
      if (options.chunk)
        options.chunk({ data: rows, meta: { cursor: file.size } });
      if (options.complete) options.complete({ data: rows });
    });

    class MockWorker {
      constructor() {
        this.workerId = null;
      }
      postMessage({ workerId } = {}) {
        this.workerId = workerId;
        // Use Promise.resolve for proper async handling
        Promise.resolve().then(() => {
          this.onmessage?.({
            // eslint-disable-next-line no-magic-numbers -- test simulates 50% progress
            data: { workerId, type: 'progress', cursor: 50 },
          });
        });
        completeImport = () => {
          this.onmessage?.({
            // eslint-disable-next-line no-magic-numbers -- test simulates 50% progress
            data: { workerId, type: 'rows', rows: [], cursor: 50 },
          });
          this.onmessage?.({ data: { workerId, type: 'complete' } });
        };
      }
      terminate() {}
    }
    global.Worker = MockWorker;
  });

  afterEach(() => {
    completeImport = undefined;
    global.Worker = OriginalWorker;
  });

  it('shows progress text and bar in the header during import', async () => {
    render(
      <AppProviders>
        <AppShell />
      </AppProviders>,
    );
    const input = screen.getByLabelText(/CSV or session files/i);
    const file = new File(['Date\n2025-06-01'], 'summary.csv', {
      type: 'text/csv',
    });
    await userEvent.upload(input, file);

    const header = screen.getByRole('banner');
    expect(
      await within(header).findByText(/Importing summary CSV/i),
    ).toBeInTheDocument();
    expect(within(header).getByRole('progressbar')).toBeInTheDocument();

    expect(completeImport).toBeTypeOf('function');
    act(() => completeImport());

    await waitFor(() => {
      expect(
        within(header).queryByText(/Importing summary CSV/i),
      ).not.toBeInTheDocument();
    });
  });
});
