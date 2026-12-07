import BrandLogo from '@/components/brand-logo';

type LoaderSize = 'small' | 'medium' | 'large';

export function MemoSphereLoader({ message, size = 'medium' }: { message: string; size?: LoaderSize }) {
  return (
    <div className={`memosphere-loader memosphere-loader-${size}`} role="status" aria-live="polite">
      <span className="memosphere-loader-orbit" aria-hidden="true">
        <i />
        <i />
        <i />
        <BrandLogo className="memosphere-loader-logo" />
      </span>
      <span className="memosphere-loader-message">{message}</span>
      <span className="memosphere-loader-dots" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}

export function PageLoadingState({ message, variant = 'page' }: { message: string; variant?: 'full' | 'page' | 'section' }) {
  return (
    <div className={`page-loading-state page-loading-${variant}`} aria-busy="true">
      <MemoSphereLoader message={message} size={variant === 'section' ? 'small' : 'medium'} />
    </div>
  );
}

export function SectionSkeleton({ message, rows = 3 }: { message: string; rows?: number }) {
  return (
    <div className="section-skeleton" aria-busy="true">
      <MemoSphereLoader message={message} size="small" />
      <div className="section-skeleton-lines" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => <i key={index} />)}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="dashboard-experience dashboard-skeleton" aria-busy="true">
      <section className="welcome-panel dashboard-skeleton-hero">
        <MemoSphereLoader message="Preparing your personal space..." size="large" />
      </section>
      <section className="countdown-panel dashboard-skeleton-countdown" aria-hidden="true">
        <i className="skeleton-line skeleton-countdown-title" />
        <div><i /><i /><i /><i /><i /><i /></div>
        <i className="skeleton-line skeleton-countdown-track" />
        <i className="skeleton-line skeleton-countdown-foot" />
      </section>
      <div className="privacy-strip dashboard-skeleton-privacy" aria-hidden="true"><i /><span /></div>
      <div className="stats-grid" aria-hidden="true">
        {[1, 2, 3, 4].map((item) => <div className="stat-card" key={item}><i /><span /><b /></div>)}
      </div>
      <div className="dashboard-grid" aria-hidden="true">
        <section className="panel dashboard-skeleton-entries">
          <div className="panel-heading"><span /><i /></div>
          <div className="dashboard-skeleton-entry-list">{[1, 2, 3].map((item) => <div key={item}><i /><span /><b /></div>)}</div>
        </section>
        <section className="panel dashboard-skeleton-legacy">
          <div className="panel-heading"><span /></div>
          <div><i /><span /><b /></div>
          <i className="skeleton-line" />
        </section>
      </div>
    </div>
  );
}
