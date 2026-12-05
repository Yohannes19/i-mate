import type { IconProps } from "@/modules/types";

// Small stroke icons on a 24px grid. They follow the text colour and are hidden
// from screen readers: the label beside each one carries the meaning.
function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const HomeIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 11l8-7 8 7M6 10v9h12v-9M10 19v-5h4v5" />
  </Svg>
);

/** A till-roll receipt with a torn edge. */
export const ReceiptIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21zM9 8h6M9 12h6M9 16h3" />
  </Svg>
);

/** A barbell: bar, plates and collars. */
export const DumbbellIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 10v4M6 8v8M18 8v8M21 10v4M6 12h12" />
  </Svg>
);

export const SettingsIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
  </Svg>
);

export const PlusIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const BellIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 21h4" />
  </Svg>
);

/** A ticked circle: habits. */
export const HabitIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12.5l3 3 5-6" />
  </Svg>
);

/** An open notebook: journal. */
export const BookIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 6c-2-1.3-4.5-1.8-8-1.5v13c3.500-.3 6 .2 8 1.500 2-1.300 4.500-1.800 8-1.500v-13C16.500 4.200 14 4.700 12 6zM12 6v13" />
  </Svg>
);

/** A checklist: tasks. */
export const ListIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7l1.500 1.500L8 6M4 14l1.500 1.500L8 13M11 7h9M11 14h9M11 19h9M4 19h1" />
  </Svg>
);

/** A note with a folded corner. */
export const NoteIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />
  </Svg>
);

/** A stopwatch: focus. */
export const TimerIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l2.500 1.500M9.500 3h5" />
  </Svg>
);

/** A scale: body weight. */
export const ScaleIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.500 9.500a4.500 4 0 0 1 7 0M12 9.500l1.500-2" />
  </Svg>
);

/** A spark of thought: the Brain. */
export const BrainIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM18.500 16.500l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z" />
  </Svg>
);
