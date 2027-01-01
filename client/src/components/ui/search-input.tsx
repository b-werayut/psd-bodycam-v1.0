import { Search } from 'lucide-react';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';

import { cn } from '@/lib/utils';
import { Input } from './input';

type SearchInputProps = Omit<ComponentPropsWithoutRef<typeof Input>, 'type'> & { wrapperClassName?: string };

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  ({ className, wrapperClassName, ...props }, ref) => (
    <div className={cn('relative min-w-0', wrapperClassName)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input ref={ref} type="search" className={cn('pl-9', className)} {...props} />
    </div>
  ),
);
SearchInput.displayName = 'SearchInput';
