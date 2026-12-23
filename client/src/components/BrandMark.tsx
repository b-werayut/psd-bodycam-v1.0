import { ThemeLogo } from './ThemeLogo';

export function BrandMark() {
  return (
    <div className="sidebar-brand mx-4 flex shrink-0 justify-center border-b border-border py-5">
      <ThemeLogo alt="PSD Body Worn Camera" className="h-auto w-36 max-w-full" />
    </div>
  );
}
