// Simple line icons. Decorative by default, so screen readers skip them.
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 18, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** The Klybite mark, a little shop with a bite out of it. Keep it the same as `src/app/icon.svg`. */
export const LogoMark = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 64 64" fill="currentColor" aria-hidden="true" focusable="false" {...p}>
    <mask id="logo-cut">
      <path fill="#fff" d="M0 0H64V64H0z" />
      <path
        fill="#000"
        d="M20.2 4H25.2L22 21H17zM38.8 4H43.8L47 21H42zM18 39H25A3 3 0 0 1 28 42V64H15V42A3 3 0 0 1 18 39zM55 40a7 7 0 1 0 14 0a7 7 0 1 0 -14 0zM47.5 48.5a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0 -15 0zM40 58a7 7 0 1 0 14 0a7 7 0 1 0 -14 0zM50 57a12 12 0 1 0 24 0a12 12 0 1 0 -24 0z"
      />
    </mask>
    <g mask="url(#logo-cut)">
      <path d="M14 4H50A5 5 0 0 1 54.8 7.6L60 21V24A7 7 0 0 1 46 24A7 7 0 0 1 32 24A7 7 0 0 1 18 24A7 7 0 0 1 4 24V21L9.2 7.6A5 5 0 0 1 14 4Z" />
      <path d="M8 34.5A11 11 0 0 0 18 33A11 11 0 0 0 32 33A11 11 0 0 0 46 33A11 11 0 0 0 56 34.5V55A5 5 0 0 1 51 60H13A5 5 0 0 1 8 55Z" />
    </g>
  </svg>
);

export const ClockIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
);

export const ClosedIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z" />
    <path d="M9 9l6 6M15 9l-6 6" />
  </Icon>
);

export const DirectionsIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 2.8 21.2 12 12 21.2 2.8 12z" />
    <path d="M9.5 13.5V11a1 1 0 0 1 1-1h4" />
    <path d="m13 8 2 2-2 2" />
  </Icon>
);

export const ShareIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3v12" />
    <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
    <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  </Icon>
);

export const ExternalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14 4h6v6" />
    <path d="M20 4 11 13" />
    <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Icon>
);

export const SearchIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icon>
);

export const FilterIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 6h16M7 12h10M10 18h4" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);

export const ChevronIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m9 6 6 6-6 6" />
  </Icon>
);

export const BackIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m15 6-6 6 6 6" />
  </Icon>
);

export const ListIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Icon>
);

export const MapIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z" />
    <path d="M9 4v13.5M15 6.5V20" />
  </Icon>
);

export const PinIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </Icon>
);

export const LocateIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </Icon>
);

export const InfoIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Icon>
);

export const SparkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
  </Icon>
);

export const SplitIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M12 4v16" />
  </Icon>
);

export const PageIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M7 9h10M7 13h10M7 17h6" />
  </Icon>
);

export const CriticalIcon = (p: IconProps) => (
  <Icon {...p} fill="currentColor" stroke="none">
    <path d="M12 2.5 22 20.5H2z" />
    <path d="M12 9.5v5M12 17.2h.01" stroke="#fff" strokeWidth={2} />
  </Icon>
);

export const MinorIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 8v4.5M12 15.8h.01" />
  </Icon>
);

export const HomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />
  </Icon>
);
