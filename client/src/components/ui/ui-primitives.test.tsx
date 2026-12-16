import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Alert } from './alert';
import { Avatar, AvatarFallback, AvatarImage } from './avatar';
import { Button } from './button';
import { Card, CardFooter } from './card';
import { FieldError } from './field';
import { FormField } from './form-field';
import { Input } from './input';
import { PasswordInput } from './password-input';
import { Separator } from './separator';
import { Table, TableBody, TableCell, TableFooter, TableRow } from './table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

describe('ui primitives', () => {
  it('leaves the feedback scope off an alert without one', () => {
    render(<Alert>บันทึกแล้ว</Alert>);
    expect(screen.getByRole('alert')).not.toHaveAttribute('data-feedback-scope');
  });

  it('shows the avatar fallback while the image has not loaded', () => {
    render(
      <Avatar className="size-8">
        <AvatarImage src="/me.png" alt="ผู้ใช้" />
        <AvatarFallback className="text-xs">ผู</AvatarFallback>
      </Avatar>,
    );
    expect(screen.getByText('ผู')).toHaveClass('rounded-full', 'text-xs');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('renders a button as its child element', () => {
    render(
      <Button asChild variant="link">
        <a href="/work-orders">ใบงาน</a>
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'ใบงาน' })).toHaveClass('text-primary');
  });

  it('renders a card footer and a table footer', () => {
    render(
      <>
        <Card>
          <CardFooter>ท้ายการ์ด</CardFooter>
        </Card>
        <Table>
          <TableBody>
            <TableRow>
              <TableCell>แถว</TableCell>
            </TableRow>
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>รวม</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </>,
    );
    expect(screen.getByText('ท้ายการ์ด')).toHaveClass('pt-0');
    expect(screen.getByText('รวม').closest('tfoot')).toHaveClass('border-t');
  });

  it('shows the content of the active tab only', async () => {
    render(
      <Tabs defaultValue="a">
        <TabsList variant="underline">
          <TabsTrigger value="a" variant="underline">
            ก
          </TabsTrigger>
          <TabsTrigger value="b" variant="underline">
            ข
          </TabsTrigger>
        </TabsList>
        <TabsContent value="a">เนื้อหา ก</TabsContent>
        <TabsContent value="b">เนื้อหา ข</TabsContent>
      </Tabs>,
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('เนื้อหา ก');
    await userEvent.click(screen.getByRole('tab', { name: 'ข' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('เนื้อหา ข');
  });

  it('makes a datetime-local input a block so the native picker fits', () => {
    render(<Input aria-label="เวลา" type="datetime-local" />);
    expect(screen.getByLabelText('เวลา')).toHaveClass('block');
  });

  it('renders nothing for a field error without a message', () => {
    const { container } = render(<FieldError />);
    expect(container).toBeEmptyDOMElement();
  });

  it('leaves the control undescribed when a form field has no hint or error', () => {
    render(
      <FormField id="name" label="ชื่อ">
        <input id="name" />
      </FormField>,
    );
    const input = screen.getByLabelText('ชื่อ');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('renders horizontal and vertical separators', () => {
    render(
      <>
        <Separator data-testid="h" />
        <Separator data-testid="v" orientation="vertical" decorative={false} />
      </>,
    );
    expect(screen.getByTestId('h')).toHaveClass('h-[1px]', 'w-full');
    expect(screen.getByTestId('h')).toHaveAttribute('role', 'none');
    expect(screen.getByTestId('v')).toHaveClass('h-full', 'w-[1px]');
    expect(screen.getByTestId('v')).toHaveAttribute('aria-orientation', 'vertical');
  });

  it('toggles the password visibility', async () => {
    render(<PasswordInput id="pw" aria-label="รหัสผ่าน" showLabel="แสดง" hideLabel="ซ่อน" />);
    const input = screen.getByLabelText('รหัสผ่าน');
    expect(input).toHaveAttribute('type', 'password');

    await userEvent.click(screen.getByRole('button', { name: 'แสดง' }));
    expect(input).toHaveAttribute('type', 'text');

    await userEvent.click(screen.getByRole('button', { name: 'ซ่อน' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('reserves space for the visibility button when horizontal padding is customized', () => {
    render(<PasswordInput id="long-pw" aria-label="รหัสผ่านยาว" showLabel="แสดง" hideLabel="ซ่อน" className="px-3.5" defaultValue={'x'.repeat(200)} />);
    expect(screen.getByLabelText('รหัสผ่านยาว')).toHaveClass('px-3.5', 'pr-12');
  });
});
