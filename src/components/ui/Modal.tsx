import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  disableClose?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

// Reference-counted body scroll lock and Escape stack so nested modals never conflict or get stuck
let activeModalCount = 0;
let previousBodyOverflow = '';
const openModalStack: string[] = [];

function lockBodyScroll(): void {
  if (typeof document === 'undefined') return;
  if (activeModalCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeModalCount += 1;
}

function unlockBodyScroll(): void {
  if (typeof document === 'undefined') return;
  activeModalCount = Math.max(0, activeModalCount - 1);
  if (activeModalCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = '';
  }
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  disableClose = false,
  children,
  footer,
}: ModalProps) {
  const modalId = useId();
  const titleId = `${modalId}-title`;
  const subtitleId = `${modalId}-subtitle`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const disableCloseRef = useRef(disableClose);

  onCloseRef.current = onClose;
  disableCloseRef.current = disableClose;

  useEffect(() => {
    if (!open) return;

    const previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    openModalStack.push(modalId);
    lockBodyScroll();

    // Move focus into the dialog surface for keyboard accessibility
    dialogRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (disableCloseRef.current) return;
      // Only the topmost open modal reacts to Escape
      if (openModalStack[openModalStack.length - 1] !== modalId) return;
      e.stopPropagation();
      onCloseRef.current();
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx !== -1) {
        openModalStack.splice(idx, 1);
      }
      unlockBodyScroll();
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, modalId]);

  if (!open || typeof document === 'undefined') return null;

  const handleBackdropMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disableClose) return;
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/55 p-0 backdrop-blur-[3px] sm:items-center sm:p-6"
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={`animate-modal-enter flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-zinc-200/90 bg-white shadow-2xl outline-none sm:rounded-2xl dark:border-zinc-800 dark:bg-[#131720] ${maxWidthClass}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-200/80 px-5 py-4 sm:px-6 sm:py-5 dark:border-zinc-800/90">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-semibold leading-snug tracking-tight text-zinc-900 sm:text-[17px] dark:text-zinc-100"
            >
              {title}
            </h2>
            {subtitle && (
              <p
                id={subtitleId}
                className="mt-1 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400"
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={disableClose}
            onClick={() => {
              if (!disableClose) onClose();
            }}
            aria-label="Tutup dialog"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6">
          {children}
        </div>
        {footer && (
          <div className="pb-safe flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-zinc-200/80 bg-zinc-50/70 px-5 py-3.5 sm:px-6 sm:py-4 dark:border-zinc-800/90 dark:bg-zinc-950/40">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
