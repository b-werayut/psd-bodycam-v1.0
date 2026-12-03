import psdDarkLogo from '@/assets/logo/psd-dark-sidebar.webp';

export function BrandMark() {
  return (
    <div className="flex min-h-14 shrink-0 items-center justify-center border-b border-sidebar-hover px-3">
      <img
        src={psdDarkLogo}
        alt="PSD Body worn camera"
        width={512}
        height={124}
        className="h-auto max-h-9 w-32 shrink-0 object-contain"
      />
    </div>
  );
}
