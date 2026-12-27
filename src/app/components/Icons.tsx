import type { ReactNode } from "react";

/* Small inline icons. Always decorative (aria-hidden): the control that holds one carries the name,
   as visible text or an aria-label on an icon-only button. */

function Icon({ size = 22, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

type IconProps = { size?: number };

/** The logo's bolt. Taller than wide, and coloured in: its size is the height. */
export function BoltIcon({ size = 22 }: IconProps) {
  return (
    <svg className="bolt" height={size} viewBox="130 40 275 415" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M258 47q4-2 10 0l64 19q6 3 3 9L256 224q-1 5 5 4l101-21q26-3 33 21 4 18-11 32L204 446q-8 8-11 0l82-156q1-4-5-3l-92 19q-28 3-37-22-5-18 5-36z" />
    </svg>
  );
}

export function CalendarIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </Icon>
  );
}

export function NoteIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </Icon>
  );
}

export function DiscIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2" />
    </Icon>
  );
}

export function SlidersIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </Icon>
  );
}

export function PlusIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function ChevronDownIcon(p: IconProps) {
  return (
    <Icon size={20} {...p}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  );
}

export function ArrowUpIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 20V5M5 12l7-7 7 7" />
    </Icon>
  );
}

export function ArrowDownIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 4v15M5 12l7 7 7-7" />
    </Icon>
  );
}

export function CheckIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M5 12l5 5 9-10" />
    </Icon>
  );
}

export function InfoIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </Icon>
  );
}

export function KeyIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="8" cy="15" r="5" />
      <path d="M12 11l9-9M17 6l3 3" />
    </Icon>
  );
}

export function MonitorIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </Icon>
  );
}

export function ChevronRightIcon(p: IconProps) {
  return (
    <Icon size={20} {...p}>
      <path d="M9 18l6-6-6-6" />
    </Icon>
  );
}

export function ChevronLeftIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M15 18l-6-6 6-6" />
    </Icon>
  );
}

export function MoreIcon(p: IconProps) {
  return (
    <svg className="icon" width={p.size ?? 24} height={p.size ?? 24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M5 12h.01M12 12h.01M19 12h.01" />
    </svg>
  );
}

export function DownloadIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
    </Icon>
  );
}

export function CloseIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M18 6L6 18M6 6l12 12" />
    </Icon>
  );
}

export function GripIcon(p: IconProps) {
  return (
    <svg className="icon" width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
    </svg>
  );
}

export function PlayIcon(p: IconProps) {
  return (
    <svg className="icon" width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5l12 7-12 7z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon(p: IconProps) {
  return (
    <svg className="icon" width={p.size ?? 22} height={p.size ?? 22} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" />
    </svg>
  );
}

export function PencilIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </Icon>
  );
}

export function HeadphonesIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
      <rect x="3" y="14" width="4" height="6" rx="1" />
      <rect x="17" y="14" width="4" height="6" rx="1" />
    </Icon>
  );
}

export function SearchIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </Icon>
  );
}

export function UploadIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 15V3M7 8l5-5 5 5M5 21h14" />
    </Icon>
  );
}

export function VolumeIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </Icon>
  );
}

export function MailIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </Icon>
  );
}

export function PeopleIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-5-6.700" />
    </Icon>
  );
}

export function TicketIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6z" />
      <path d="M14 6v12" />
    </Icon>
  );
}

export function PinIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.500 7 12 7 12z" />
      <circle cx="12" cy="9" r="2.500" />
    </Icon>
  );
}

export function ClockIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Icon>
  );
}

export function ListIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </Icon>
  );
}

export function TrashIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6" />
    </Icon>
  );
}

export function UpDownIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M8 9l4-4 4 4M8 15l4 4 4-4" />
    </Icon>
  );
}

export function DotIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <circle cx="12" cy="12" r="4" fill="currentColor" />
    </Icon>
  );
}

export function CopyIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </Icon>
  );
}

export function GoogleIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.500c3.500 0 6.700 1.200 9.200 3.600l6.900-6.900C35.900 2.400 30.500 0 24 0 14.600 0 6.500 5.400 2.600 13.200l8 6.200C12.400 13.700 17.700 9.500 24 9.500z" />
      <path fill="#4285F4" d="M47 24.600c0-1.600-.2-3.100-.4-4.600H24v9h12.900c-.6 3-2.200 5.500-4.700 7.200l7.700 6C44.400 38 47 32 47 24.600z" />
      <path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 0 1 0-9.200l-8-6.200a24 24 0 0 0 0 21.600z" />
      <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-8 6.200C6.500 42.600 14.600 48 24 48z" />
    </svg>
  );
}

export function MutedIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M16 9l6 6M22 9l-6 6" />
    </Icon>
  );
}

export function WarnIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5M12 18h.01" />
    </Icon>
  );
}

export function OfflineIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M2 8a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M9 16a5 5 0 0 1 6 0M12 20h.01" />
      <path d="M3 3l18 18" />
    </Icon>
  );
}

export function ChevronUpIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M6 15l6-6 6 6" />
    </Icon>
  );
}

export function ChordsIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M5 4h14v17M5 4v17M12 4v17M5 9h14M5 15h14" />
    </Icon>
  );
}

export function MetronomeIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M8 3h8l4 18H4zM12 15l5-9" />
    </Icon>
  );
}

export function PrintIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z" />
    </Icon>
  );
}

export function ImageIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 16l5-5 5 5 3-3 5 5" />
    </Icon>
  );
}

export function LinkIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1" />
    </Icon>
  );
}

export function ResetIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <path d="M4 4v6h6M4 10a8 8 0 1 1 0 5" />
    </Icon>
  );
}

export function StopIcon(p: IconProps) {
  return (
    <Icon {...p}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
    </Icon>
  );
}
