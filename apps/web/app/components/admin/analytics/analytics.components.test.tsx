import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BarList } from './BarList';
import { ColumnChart } from './ColumnChart';
import { TrendChart } from './TrendChart';

afterEach(cleanup);

describe('BarList', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    key: `r${i}`,
    name: `Row ${i}`,
    label: `Row ${i}`,
    value: 100 - i * 10,
    hint: '5 visitors',
  }));

  it('prints every value (nothing depends on hovering) and shows the biggest bar full width', () => {
    render(<BarList rows={rows.slice(0, 3)} unit="views" />);
    expect(screen.getByText('Row 0')).toBeTruthy();
    expect(screen.getAllByText(/5 visitors/)).toHaveLength(3);
    const fills = document.querySelectorAll<HTMLElement>('span[style*="width"]');
    expect(fills[0]?.style.width).toBe('100%');
    expect(fills[1]?.style.width).toBe('90%');
    expect(screen.getByTitle('Row 0: 100 views')).toBeTruthy();
  });

  it('shows eight rows first and the rest on request', () => {
    render(<BarList rows={rows} unit="views" />);
    expect(screen.queryByText('Row 9')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 10' }));
    expect(screen.getByText('Row 9')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.queryByText('Row 9')).toBeNull();
  });

  it('says so when there is nothing to show', () => {
    render(<BarList rows={[]} unit="views" empty="Nothing here." />);
    expect(screen.getByText('Nothing here.')).toBeTruthy();
  });
});

describe('ColumnChart', () => {
  it('makes every column reachable with its value for screen readers and the keyboard', () => {
    render(
      <ColumnChart
        values={[0, 4, 2]}
        names={['Mon', 'Tue', 'Wed']}
        labels={['Mon', '', 'Wed']}
        unit="views"
        caption="Views by day"
      />,
    );
    const list = screen.getByRole('list', { name: 'Views by day' });
    const columns = within(list).getAllByRole('listitem');
    expect(columns.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Mon: 0 views',
      'Tue: 4 views',
      'Wed: 2 views',
    ]);
    expect(columns.every((c) => c.getAttribute('tabindex') === '0')).toBe(true);
    const heights = [...document.querySelectorAll<HTMLElement>('li span[style]')].map(
      (el) => el.style.height,
    );
    expect(heights).toEqual(['0%', '100%', '50%']);
  });
});

describe('TrendChart', () => {
  const days = [
    { day: '2026-10-18', views: 10, visitors: 6 },
    { day: '2026-10-19', views: 0, visitors: 0 },
    { day: '2026-10-20', views: 25, visitors: 12 },
  ];

  it('has a legend for its two lines, and a readout when you use the arrow keys', () => {
    render(<TrendChart days={days} />);
    const legend = screen.getByRole('list', { name: 'Legend' });
    expect(within(legend).getByText(/Page views/)).toBeTruthy();
    expect(within(legend).getByText(/Visitors/)).toBeTruthy();

    const chart = screen.getByRole('group');
    fireEvent.focus(chart); // starts on the last day
    expect(screen.getByRole('status').textContent).toContain('Tue, Oct 20, 2026');
    expect(screen.getByRole('status').textContent).toContain('25');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toContain('Sun, Oct 18, 2026');
    fireEvent.keyDown(chart, { key: 'Escape' });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('can be read as a table, newest day first', () => {
    render(<TrendChart days={days} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show table' }));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual([
      'Tue, Oct 20, 2026',
      'Mon, Oct 19, 2026',
      'Sun, Oct 18, 2026',
    ]);
    expect(within(rows[0]!).getByText('25')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show chart' }));
    expect(screen.getByRole('group')).toBeTruthy();
  });

  it('says when there are no visits yet, and copes with a single day', () => {
    const { rerender } = render(
      <TrendChart days={[{ day: '2026-10-20', views: 0, visitors: 0 }]} />,
    );
    expect(screen.getByText('No visits in this period yet.')).toBeTruthy();
    rerender(<TrendChart days={[{ day: '2026-10-20', views: 3, visitors: 2 }]} />);
    expect(screen.queryByText('No visits in this period yet.')).toBeNull();
    expect(document.querySelectorAll('circle').length).toBeGreaterThan(0);
  });
});
