import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

describe('Table', () => {
  it('keeps operational data readable without giving up compact density', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Device</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>BC-014</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    expect(screen.getByRole('table')).toHaveClass('text-control');
    expect(screen.getByRole('table')).not.toHaveClass('text-[13px]');
    expect(screen.getByRole('columnheader')).toHaveClass('h-11', 'px-4', 'text-caption');
    expect(screen.getByRole('columnheader')).toHaveAttribute('scope', 'col');
    expect(screen.getByRole('cell')).toHaveClass('h-12', 'px-4', 'py-3');
  });

  it('keeps the headings and the line under them in view while the rows scroll', () => {
    render(
      <Table>
        <TableHeader data-testid="headings">
          <TableRow>
            <TableHead>Device</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );

    expect(screen.getByTestId('headings')).toHaveClass('sticky', 'top-0', 'shadow-[0_1px_0_oklch(var(--border))]');
  });
});
