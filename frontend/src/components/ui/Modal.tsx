"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  className?: string;
}

/**
 * Accessible modal built on the native <dialog> element: focus is trapped and
 * Escape closes it for free. Clicking the backdrop also closes.
 */
export function Modal({ open, onClose, labelledBy, children, className = "" }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={
        "m-auto w-[min(92vw,420px)] rounded-modal border border-line bg-surface p-0 text-fg shadow-overlay " +
        className
      }
    >
      {open && children}
    </dialog>
  );
}
