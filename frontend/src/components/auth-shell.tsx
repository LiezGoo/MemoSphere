import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import AuroraAtmosphere from '@/components/aurora-atmosphere';
import BrandLogo from '@/components/brand-logo';
import { GlassCard } from '@/components/glass-ui';
import HeroPlanetArt from '@/components/hero-planet-art';

export default function AuthShell({ children, eyebrow, title, description, footer, className = '' }: { children: ReactNode; eyebrow: string; title: string; description: string; footer: ReactNode; className?: string }) {
  return (
    <main className={`auth-page ${className}`}>
      <div className="auth-atmosphere" aria-hidden="true"><AuroraAtmosphere className="auth-aurora" /><span className="auth-edge-orb auth-edge-orb-violet" /></div>
      <header className="auth-header">
        <a className="auth-brand" href="/" aria-label="MemoSphere home">
          <span className="brand-mark"><BrandLogo /></span><span>MemoSphere</span>
        </a>
      </header>
      <div className="auth-layout">
        <section className="auth-aside">
          <div className="auth-aside-copy">
            <p className="eyebrow light">A private place for what matters</p>
            <h1>Your memories deserve<br /><em>a place that lasts.</em></h1>
            <p>Preserve your thoughts, experiences, and stories in a private space designed to keep what matters close.</p>
          </div>
          <HeroPlanetArt className="auth-hero-art" />
          <div className="auth-aside-footer"><span><ShieldCheck size={15} /> Privacy-first by design</span><span><LockKeyhole size={15} /> Your memories stay yours</span></div>
        </section>
        <section className="auth-content">
          <GlassCard className="auth-form-wrap auth-card">
            <div className="auth-heading"><p className="eyebrow">{eyebrow}</p><h2>{title}</h2><p>{description}</p></div>
            {children}
            <div className="auth-footer">{footer}</div>
          </GlassCard>
        </section>
      </div>
    </main>
  );
}
