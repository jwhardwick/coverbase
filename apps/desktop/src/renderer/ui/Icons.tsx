import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Cpu,
  Landmark,
  Mail,
  Pencil,
} from 'lucide-react';

export const CheckIcon = () => (
  <Check size={12} strokeWidth={2} aria-hidden="true" />
);
export const CopyIcon = () => (
  <Copy size={12} strokeWidth={1.6} aria-hidden="true" />
);
export const PencilIcon = () => (
  <Pencil size={8} strokeWidth={1.8} aria-hidden="true" />
);
export const SentIcon = () => (
  <ArrowUpRight size={14} strokeWidth={1.7} aria-hidden="true" />
);
export const ReceivedIcon = () => (
  <ArrowDownLeft size={14} strokeWidth={1.7} aria-hidden="true" />
);
export const AlertIcon = () => (
  <AlertCircle size={16} strokeWidth={1.6} aria-hidden="true" />
);
export const MailIcon = () => (
  <Mail size={16} strokeWidth={1.6} aria-hidden="true" />
);
export const BankIcon = () => (
  <Landmark size={16} strokeWidth={1.6} aria-hidden="true" />
);
export const ChipIcon = () => (
  <Cpu size={16} strokeWidth={1.6} aria-hidden="true" />
);

export const ChevronIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    width="16"
    height="16"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <path
      d="M6 3.5 10.5 8 6 12.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const BrandMark = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <circle
      cx="8"
      cy="8"
      r="6.5"
      fill="var(--surface-window)"
      stroke="var(--text-primary)"
      strokeWidth="2"
    />
    <circle cx="8" cy="8" r="2.5" fill="var(--brand-mark)" />
  </svg>
);
