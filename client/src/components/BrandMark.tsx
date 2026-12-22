import { ThemeLogo } from './ThemeLogo';

export function BrandMark() {
  return (
    <div className="mx-4 flex h-20 shrink-0 items-center justify-center border-b border-border">
      <ThemeLogo alt="PSD Body Worn Camera" className="h-10 w-auto max-w-full object-contain" />
    </div>
  );
}
