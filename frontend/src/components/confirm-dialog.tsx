'use client';

import { useId } from 'react';
import Modal from '@/components/modal';

type ConfirmDialogProps = {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  error?: string;
};

export default function ConfirmDialog({ title, description, confirmLabel, onConfirm, onClose, tone = 'danger', busy = false, error }: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  return <Modal onClose={onClose} labelledBy={titleId} describedBy={descriptionId} className="dialog confirm-dialog" closeOnEscape={!busy} closeOnOutsideClick={!busy}>
    <header className="dialog-header"><div><p className="eyebrow">Please confirm</p><h2 id={titleId}>{title}</h2></div></header>
    <div className="dialog-body"><p id={descriptionId}>{description}</p>{error && <p className="field-error" role="alert">{error}</p>}</div>
    <footer className="dialog-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className={`button ${tone === 'danger' ? 'button-danger' : 'button-primary'}`} type="button" disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button></footer>
  </Modal>;
}
