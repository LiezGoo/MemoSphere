import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';

type NoticeTone = 'error' | 'success' | 'info';

export default function Notice({ children, tone = 'info', className = '' }: { children: ReactNode; tone?: NoticeTone; className?: string }) {
  const Icon = tone === 'error' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info;
  const role = tone === 'error' ? 'alert' : tone === 'success' ? 'status' : 'note';
  return <div className={`notice auth-notice auth-notice-${tone} ${className}`} role={role}><Icon size={18} aria-hidden="true" /><p>{children}</p></div>;
}
