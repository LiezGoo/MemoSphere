'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Clock3, Eye, LoaderCircle, Mail, MoreHorizontal, Pencil, Plus, Search, ShieldCheck, Trash2, UsersRound, X } from 'lucide-react';
import { ApiError, legacyPolicyService, type LegacyBeneficiary } from '@/services/api';
import ConfirmDialog from '@/components/confirm-dialog';
import Modal from '@/components/modal';
import { SectionSkeleton } from '@/components/loading-states';

type BeneficiaryStatusFilter = 'active' | 'all' | 'pending' | 'accepted' | 'expired' | 'revoked';
type SortMode = 'recent' | 'name-asc' | 'name-desc';
type BeneficiaryFormValue = { fullName: string; email: string; relationship: string };

function statusOf(person: LegacyBeneficiary, now = Date.now()): { label: string; className: string; filter: string } {
  if (person.status === 'REVOKED') return { label: 'Revoked', className: 'revoked', filter: 'revoked' };
  if (person.status === 'ACCEPTED' || person.status === 'VERIFIED') return { label: 'Accepted', className: 'accepted', filter: 'accepted' };
  if (person.status === 'INVITED' && person.invitationExpiresAt && Date.parse(person.invitationExpiresAt) <= now) return { label: 'Expired', className: 'expired', filter: 'expired' };
  if (person.status === 'INVITED') return { label: 'Pending', className: 'pending', filter: 'pending' };
  return { label: person.status.charAt(0) + person.status.slice(1).toLowerCase(), className: 'other', filter: 'other' };
}

function initials(name: string) { return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'; }
function dateLabel(value?: string | null) { return value ? new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Not recorded'; }
function policyAccessLabel(policy: LegacyBeneficiary['legacyPolicies'][number]) {
  if (policy.status === 'RELEASED' && policy.releasedAt) return 'Access released';
  if (policy.status === 'ACTIVE' && policy.releaseReadyAt) return 'Release in cooling-off period';
  if (policy.status === 'ACTIVE') return 'Active policy, awaiting release conditions';
  if (policy.status === 'REVOKED') return 'Revoked';
  if (policy.status === 'EXPIRED') return 'Expired';
  if (policy.status === 'PAUSED') return 'Paused';
  if (policy.status === 'DRAFT') return 'Draft policy';
  return policy.status.toLowerCase().replaceAll('_', ' ');
}

export default function BeneficiariesPage() {
  const [records, setRecords] = useState<LegacyBeneficiary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BeneficiaryStatusFilter>('active');
  const [sort, setSort] = useState<SortMode>('recent');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LegacyBeneficiary | null>(null);
  const [viewing, setViewing] = useState<LegacyBeneficiary | null>(null);
  const [removing, setRemoving] = useState<LegacyBeneficiary | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [workingId, setWorkingId] = useState('');
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'notice'; message: string } | null>(null);
  const [clock, setClock] = useState(Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try { setRecords(await legacyPolicyService.listBeneficiaries()); }
    catch (reason) { setLoadError(reason instanceof ApiError && reason.status < 500 ? reason.message : 'Beneficiaries could not be loaded. Please try again.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);

  const counts = useMemo(() => {
    const mapped = records.map((person) => ({ person, status: statusOf(person, clock) }));
    const active = mapped.filter(({ person }) => person.status !== 'REVOKED' && person.status !== 'REMOVED');
    return {
      total: active.length,
      pending: mapped.filter(({ status }) => status.filter === 'pending').length,
      accepted: mapped.filter(({ status }) => status.filter === 'accepted').length,
      released: active.filter(({ person }) => person.legacyPolicies.some((policy) => policy.status === 'RELEASED' && Boolean(policy.releasedAt))).length,
    };
  }, [clock, records]);

  const visibleRecords = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return records.filter((person) => {
      const matchesText = !needle || person.fullName.toLocaleLowerCase().includes(needle) || person.email.toLocaleLowerCase().includes(needle);
      const matchesStatus = filter === 'all'
        || (filter === 'active' && person.status !== 'REVOKED' && person.status !== 'REMOVED')
        || statusOf(person, clock).filter === filter;
      return matchesText && matchesStatus;
    }).sort((a, b) => sort === 'recent' ? Date.parse(b.createdAt) - Date.parse(a.createdAt) : sort === 'name-asc' ? a.fullName.localeCompare(b.fullName) : b.fullName.localeCompare(a.fullName));
  }, [clock, filter, records, search, sort]);

  const afterCreate = (delivery: 'accepted' | 'failed') => {
    setFormOpen(false);
    setToast(delivery === 'accepted'
      ? { kind: 'notice', message: 'Beneficiary added. The invitation request was accepted by the email provider; this does not confirm receipt.' }
      : { kind: 'error', message: 'Beneficiary added, but the invitation was not sent. Use Resend invitation to try again.' });
    void load();
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>, person: LegacyBeneficiary, value: BeneficiaryFormValue) => {
    event.preventDefault();
    setWorkingId(person.id);
    setToast(null);
    try {
      await legacyPolicyService.updateBeneficiary(person.id, { fullName: value.fullName.trim(), relationship: value.relationship.trim() || null });
      setEditing(null);
      setToast({ kind: 'success', message: 'Beneficiary details updated.' });
      await load();
    } catch (reason) { setToast({ kind: 'error', message: reason instanceof ApiError ? reason.message : 'Beneficiary details could not be updated.' }); }
    finally { setWorkingId(''); }
  };

  const remove = async () => {
    if (!removing || workingId) return;
    setWorkingId(removing.id);
    setToast(null);
    try {
      await legacyPolicyService.removeBeneficiary(removing.id);
      setRecords((current) => current.filter((person) => person.id !== removing.id));
      setRemoving(null);
      setToast({ kind: 'success', message: 'Beneficiary removed. Legacy policy history was retained and access was revoked.' });
      await load();
    } catch (reason) { setToast({ kind: 'error', message: reason instanceof ApiError ? reason.message : 'Beneficiary could not be removed.' }); }
    finally { setWorkingId(''); }
  };

  const resend = async (person: LegacyBeneficiary) => {
    setMenuId(null);
    setToast(null);
    setWorkingId(person.id);
    try {
      await legacyPolicyService.resendInvitation(person.id);
      setToast({ kind: 'notice', message: 'A new invitation request was submitted. Delivery is not confirmed until the recipient accepts it.' });
      await load();
    } catch (reason) { setToast({ kind: 'error', message: reason instanceof ApiError ? reason.message : 'The invitation could not be resent.' }); }
    finally { setWorkingId(''); }
  };

  const openEdit = (person: LegacyBeneficiary) => { setMenuId(null); setEditing(person); };
  const openDetails = (person: LegacyBeneficiary) => { setMenuId(null); setViewing(person); };

  return <section className="beneficiaries-page" aria-labelledby="beneficiaries-title">
    <header className="beneficiaries-heading"><div><p className="eyebrow">PEOPLE YOU TRUST</p><h1 id="beneficiaries-title">Beneficiaries</h1><p>Manage the trusted people who may receive access to your memories through your legacy preferences.</p></div><button className="button button-primary" type="button" onClick={() => { setToast(null); setFormOpen(true); }}><Plus size={17} /> Add Beneficiary</button></header>
    {toast && <p className={`beneficiaries-toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>{toast.message}</p>}
    <div className="beneficiary-summary" aria-label="Beneficiary summary">
      <SummaryCard label="Active beneficiaries" value={counts.total} icon={<UsersRound size={18} />} />
      <SummaryCard label="Invitations pending" value={counts.pending} icon={<Mail size={18} />} />
      <SummaryCard label="Accepted invitations" value={counts.accepted} icon={<ShieldCheck size={18} />} />
      <SummaryCard label="Access released" value={counts.released} icon={<Clock3 size={18} />} />
    </div>
    <div className="beneficiary-toolbar">
      <label className="beneficiary-search"><Search size={17} aria-hidden="true" /><span className="sr-only">Search beneficiaries by name or email</span><input type="search" placeholder="Search by name or email" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label className="beneficiary-select"><span className="sr-only">Filter beneficiaries by invitation status</span><select value={filter} onChange={(event) => setFilter(event.target.value as BeneficiaryStatusFilter)}><option value="active">Active beneficiaries</option><option value="all">All statuses</option><option value="pending">Pending</option><option value="accepted">Accepted</option><option value="expired">Expired</option><option value="revoked">Revoked</option></select></label>
      <label className="beneficiary-select"><span className="sr-only">Sort beneficiaries</span><select value={sort} onChange={(event) => setSort(event.target.value as SortMode)}><option value="recent">Recently added</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option></select></label>
    </div>
    {loadError ? <div className="panel beneficiaries-state"><h2>Beneficiaries unavailable</h2><p>{loadError}</p><button className="button button-secondary" type="button" onClick={() => void load()} disabled={loading}>{loading ? 'Retrying…' : 'Retry'}</button></div> : loading ? <SectionSkeleton message="Loading your trusted connections..." rows={3} /> : records.length === 0 ? <div className="panel beneficiaries-state"><span className="beneficiaries-empty-icon"><UsersRound size={26} /></span><h2>No beneficiaries yet</h2><p>Add someone you trust to include them in your legacy preferences. They will not receive diary access unless a legacy policy releases it.</p><button className="button button-primary" type="button" onClick={() => setFormOpen(true)}><Plus size={16} /> Add your first beneficiary</button></div> : visibleRecords.length === 0 ? <div className="panel beneficiaries-state"><h2>No matching beneficiaries</h2><p>Try another name, email address, or status filter.</p><button className="button button-secondary" type="button" onClick={() => { setSearch(''); setFilter('all'); }}>Clear filters</button></div> : <div className="beneficiary-grid">{visibleRecords.map((person) => {
      const status = statusOf(person, clock);
      const canResend = person.status === 'INVITED' || person.status === 'DECLINED';
      const revoked = person.status === 'REVOKED';
      const policySummary = revoked ? 'Access revoked' : person.legacyPolicies.some((policy) => policy.status === 'RELEASED' && policy.releasedAt) ? 'Access released' : person.legacyPolicies.length ? 'Policy configured' : 'No access policy';
      return <article className="panel beneficiary-card" key={person.id}>
        <div className="beneficiary-card-top"><div className="person-avatar" aria-hidden="true">{initials(person.fullName)}</div><div className="beneficiary-card-menu"><button id={`beneficiary-menu-trigger-${person.id}`} type="button" aria-label={`Actions for ${person.fullName}`} aria-haspopup="menu" aria-controls={`beneficiary-actions-${person.id}`} aria-expanded={menuId === person.id} onClick={() => setMenuId(menuId === person.id ? null : person.id)}><MoreHorizontal size={19} /></button>{menuId === person.id && <div id={`beneficiary-actions-${person.id}`} className="beneficiary-actions-menu" role="menu" aria-label={`Actions for ${person.fullName}`} onKeyDown={(event) => { if (event.key === 'Escape') { setMenuId(null); document.getElementById(`beneficiary-menu-trigger-${person.id}`)?.focus(); } }}><button type="button" role="menuitem" onClick={() => openDetails(person)}><Eye size={15} /> View details</button>{!revoked && <button type="button" role="menuitem" onClick={() => openEdit(person)}><Pencil size={15} /> Edit beneficiary</button>}{canResend && <button type="button" role="menuitem" onClick={() => void resend(person)} disabled={workingId === person.id}><Mail size={15} /> Resend invitation</button>}{!revoked && <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenuId(null); setRemoving(person); }}><Trash2 size={15} /> Remove beneficiary</button>}</div>}</div></div>
        <h2>{person.fullName}</h2><p className="beneficiary-card-email">{person.email}</p><p className="beneficiary-card-relationship">{person.relationship || 'Relationship not specified'}</p>
        <div className="beneficiary-card-badges"><span className={`beneficiary-status ${status.className}`}>{status.label}</span><span className="beneficiary-access-state">{policySummary}</span></div>
        <dl className="beneficiary-card-meta"><div><dt>Added</dt><dd>{dateLabel(person.createdAt)}</dd></div><div><dt>Invitation</dt><dd>{person.invitationSentAt ? dateLabel(person.invitationSentAt) : 'Not sent'}</dd></div></dl>
        {workingId === person.id && <span className="beneficiary-card-working" role="status"><LoaderCircle size={14} className="beneficiary-spinner" /> Updating…</span>}
      </article>;
    })}</div>}
    {formOpen && <BeneficiaryForm onClose={() => setFormOpen(false)} onCreated={afterCreate} />}
    {editing && <EditBeneficiaryDialog person={editing} busy={workingId === editing.id} onClose={() => setEditing(null)} onSave={(event, value) => void saveEdit(event, editing, value)} />}
    {viewing && <BeneficiaryDetailsDialog person={records.find((item) => item.id === viewing.id) ?? viewing} onClose={() => setViewing(null)} onEdit={() => { setEditing(records.find((item) => item.id === viewing.id) ?? viewing); setViewing(null); }} />}
    {removing && <ConfirmDialog title="Remove Beneficiary?" description={`Are you sure you want to remove ${removing.fullName} from your trusted beneficiaries? Existing released legacy policy history will be retained, and access will be revoked.`} confirmLabel="Remove Beneficiary" busy={workingId === removing.id} onClose={() => setRemoving(null)} onConfirm={() => void remove()} />}
  </section>;
}

function SummaryCard({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <div className="panel beneficiary-summary-card"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></div>;
}

function BeneficiaryForm({ onClose, onCreated }: { onClose: () => void; onCreated: (delivery: 'accepted' | 'failed') => void }) {
  const [form, setForm] = useState<BeneficiaryFormValue>({ fullName: '', email: '', relationship: '' });
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof BeneficiaryFormValue, string>>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError('');
    const validation: Partial<Record<keyof BeneficiaryFormValue, string>> = {};
    if (form.fullName.trim().length < 2) validation.fullName = 'Enter a name with at least 2 characters.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) validation.email = 'Enter a valid email address.';
    if (!form.relationship.trim()) validation.relationship = 'Enter your relationship to this person.';
    setFieldErrors(validation);
    if (Object.keys(validation).length) return;
    setBusy(true);
    try { await legacyPolicyService.createBeneficiary({ ...form, fullName: form.fullName.trim(), email: form.email.trim(), relationship: form.relationship.trim() }); onCreated('accepted'); }
    catch (reason) {
      if (reason instanceof ApiError && reason.status === 503 && /beneficiary was saved/i.test(reason.message)) onCreated('failed');
      else setError(reason instanceof ApiError ? reason.message : 'The beneficiary could not be saved.');
    } finally { setBusy(false); }
  };
  return <Modal onClose={() => { if (!busy) onClose(); }} className="dialog form-dialog beneficiary-form-dialog" ariaLabel="Add a beneficiary" closeOnEscape={!busy} closeOnOutsideClick={!busy}><form noValidate onSubmit={(event) => void submit(event)}><button className="icon-button dialog-close" type="button" onClick={onClose} aria-label="Close" disabled={busy}><X size={18} /></button><p className="eyebrow">People you trust</p><h2>Add Beneficiary</h2><p className="beneficiary-modal-help">An invitation will be requested after the beneficiary is saved.</p><label className="form-field"><span>Full name</span><input required minLength={2} maxLength={100} autoComplete="name" aria-invalid={Boolean(fieldErrors.fullName)} aria-describedby={fieldErrors.fullName ? 'beneficiary-name-error' : undefined} value={form.fullName} onChange={(event) => { setForm({ ...form, fullName: event.target.value }); setFieldErrors((current) => ({ ...current, fullName: undefined })); }} />{fieldErrors.fullName && <small id="beneficiary-name-error" className="field-error">{fieldErrors.fullName}</small>}</label><label className="form-field"><span>Email address</span><input required type="email" maxLength={255} autoComplete="email" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'beneficiary-email-error' : undefined} value={form.email} onChange={(event) => { setForm({ ...form, email: event.target.value }); setFieldErrors((current) => ({ ...current, email: undefined })); }} />{fieldErrors.email && <small id="beneficiary-email-error" className="field-error">{fieldErrors.email}</small>}</label><label className="form-field"><span>Relationship</span><input required maxLength={80} aria-invalid={Boolean(fieldErrors.relationship)} aria-describedby={fieldErrors.relationship ? 'beneficiary-relationship-error' : undefined} value={form.relationship} onChange={(event) => { setForm({ ...form, relationship: event.target.value }); setFieldErrors((current) => ({ ...current, relationship: undefined })); }} placeholder="For example, sibling or friend" />{fieldErrors.relationship && <small id="beneficiary-relationship-error" className="field-error">{fieldErrors.relationship}</small>}</label>{error && <p className="field-error" role="alert">{error}</p>}<div className="dialog-actions"><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? <><LoaderCircle size={15} className="beneficiary-spinner" /> Saving…</> : 'Save and invite'}</button></div></form></Modal>;
}

function EditBeneficiaryDialog({ person, busy, onClose, onSave }: { person: LegacyBeneficiary; busy: boolean; onClose: () => void; onSave: (event: FormEvent<HTMLFormElement>, value: BeneficiaryFormValue) => void }) {
  const [form, setForm] = useState<BeneficiaryFormValue>({ fullName: person.fullName, email: person.email, relationship: person.relationship ?? '' });
  const [nameError, setNameError] = useState('');
  return <Modal onClose={() => { if (!busy) onClose(); }} className="dialog form-dialog beneficiary-form-dialog" ariaLabel={`Edit ${person.fullName}`} closeOnEscape={!busy} closeOnOutsideClick={!busy}><form noValidate onSubmit={(event) => { event.preventDefault(); if (form.fullName.trim().length < 2) { setNameError('Enter a name with at least 2 characters.'); return; } onSave(event, form); }}><button className="icon-button dialog-close" type="button" onClick={onClose} aria-label="Close" disabled={busy}><X size={18} /></button><p className="eyebrow">Beneficiary details</p><h2>Edit Beneficiary</h2><label className="form-field"><span>Full name</span><input required minLength={2} maxLength={100} aria-invalid={Boolean(nameError)} aria-describedby={nameError ? 'beneficiary-edit-name-error' : undefined} value={form.fullName} onChange={(event) => { setForm({ ...form, fullName: event.target.value }); setNameError(''); }} />{nameError && <small id="beneficiary-edit-name-error" className="field-error">{nameError}</small>}</label><label className="form-field"><span>Email address</span><input type="email" value={person.email} readOnly aria-describedby="beneficiary-email-locked" /><small id="beneficiary-email-locked" className="field-help">Email cannot be changed because it identifies this invitation and its access policies. Remove this record and invite the corrected address if needed.</small></label><label className="form-field"><span>Relationship</span><input maxLength={80} value={form.relationship} onChange={(event) => setForm({ ...form, relationship: event.target.value })} /></label><div className="dialog-actions"><button className="button button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div></form></Modal>;
}

function BeneficiaryDetailsDialog({ person, onClose, onEdit }: { person: LegacyBeneficiary; onClose: () => void; onEdit: () => void }) {
  const status = statusOf(person);
  return <Modal onClose={onClose} className="dialog beneficiary-details-dialog" ariaLabel={`Details for ${person.fullName}`}><button className="icon-button dialog-close" type="button" onClick={onClose} aria-label="Close beneficiary details"><X size={18} /></button><p className="eyebrow">Trusted beneficiary</p><div className="beneficiary-detail-heading"><span className="person-avatar" aria-hidden="true">{initials(person.fullName)}</span><div><h2>{person.fullName}</h2><span className={`beneficiary-status ${status.className}`}>{status.label}</span></div></div><dl className="beneficiary-details-list"><div><dt>Email address</dt><dd>{person.email}</dd></div><div><dt>Relationship</dt><dd>{person.relationship || 'Not specified'}</dd></div><div><dt>Added</dt><dd>{dateLabel(person.createdAt)}</dd></div><div><dt>Invitation request</dt><dd>{person.invitationSentAt ? `${dateLabel(person.invitationSentAt)} (email provider accepted request; receipt is not confirmed)` : 'No successful send recorded'}</dd></div><div><dt>Accepted</dt><dd>{person.verifiedAt ? dateLabel(person.verifiedAt) : 'Not accepted'}</dd></div></dl><section className="beneficiary-detail-policies"><h3>Legacy access policies</h3>{person.status === 'REVOKED' && <p>Beneficiary access is revoked. Released policy records remain in the history for audit purposes.</p>}{person.legacyPolicies.length ? <ul>{person.legacyPolicies.map((policy) => <li key={policy.id}><span><strong>{policy.name}</strong><small>{person.status === 'REVOKED' ? 'Access revoked; policy history retained' : policyAccessLabel(policy)}</small></span><time>{dateLabel(policy.releasedAt ?? policy.releaseReadyAt ?? policy.releaseAt ?? policy.createdAt)}</time></li>)}</ul> : <p>No legacy access policies are associated with this beneficiary.</p>}</section><div className="dialog-actions"><button className="button button-secondary" type="button" onClick={onClose}>Close</button>{person.status !== 'REVOKED' && <button className="button button-primary" type="button" onClick={onEdit}><Pencil size={15} /> Edit details</button>}</div></Modal>;
}
