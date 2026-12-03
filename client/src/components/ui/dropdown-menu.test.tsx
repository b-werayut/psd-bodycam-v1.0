import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu';

describe('DropdownMenu', () => {
  it('renders every item kind with inset spacing and an open submenu', () => {
    render(
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>เมนู</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel inset>บัญชี</DropdownMenuLabel>
          <DropdownMenuLabel>ทั่วไป</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem inset>
              โปรไฟล์
              <DropdownMenuShortcut>⌘P</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem checked>แจ้งเตือน</DropdownMenuCheckboxItem>
          </DropdownMenuGroup>
          <DropdownMenuRadioGroup value="th">
            <DropdownMenuRadioItem value="th">ไทย</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger inset>เพิ่มเติม</DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuItem>ช่วยเหลือ</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(screen.getByText('บัญชี')).toHaveClass('pl-8');
    expect(screen.getByText('ทั่วไป')).not.toHaveClass('pl-8');
    expect(screen.getByRole('menuitem', { name: /โปรไฟล์/ })).toHaveClass('pl-8');
    expect(screen.getByText('⌘P')).toHaveClass('ml-auto');
    expect(screen.getByRole('menuitemcheckbox', { name: 'แจ้งเตือน' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'ไทย' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('menuitem', { name: 'เพิ่มเติม' })).toHaveClass('pl-8');
    expect(screen.getByRole('menuitem', { name: 'ช่วยเหลือ' })).toBeInTheDocument();
  });
});
