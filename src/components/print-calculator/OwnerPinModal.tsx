'use client';

import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import {
  createSaltedPinHash,
  isValidPinFormat,
  verifyOwnerPin,
} from '@/src/lib/print-calculator/owner-pin';

export type OwnerPinModalMode = 'unlock' | 'setup' | 'change';

interface OwnerPinModalProps {
  open: boolean;
  mode: OwnerPinModalMode;
  storedPinHash: string;
  storedPinSalt: string;
  onClose: () => void;
  onUnlocked: () => void;
  onSavePin: (hash: string, salt: string) => Promise<void>;
}

export function OwnerPinModal({
  open,
  mode,
  storedPinHash,
  storedPinSalt,
  onClose,
  onUnlocked,
  onSavePin,
}: OwnerPinModalProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveMode: OwnerPinModalMode =
    !storedPinHash || !storedPinSalt ? 'setup' : mode;

  useEffect(() => {
    if (open) {
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setErrorMsg(null);
      setSubmitting(false);
      setTimeout(() => firstInputRef.current?.focus(), 60);
    }
  }, [open, effectiveMode]);

  if (!open) return null;

  const sanitizeDigits = (raw: string) => raw.replace(/\D/g, '').slice(0, 6);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (effectiveMode === 'unlock') {
      if (!isValidPinFormat(currentPin)) {
        setErrorMsg('Masukkan PIN 4–6 digit angka.');
        return;
      }
      setSubmitting(true);
      try {
        const ok = await verifyOwnerPin(currentPin, storedPinHash, storedPinSalt);
        if (!ok) {
          setErrorMsg('PIN tidak sesuai. Silakan coba lagi.');
          setCurrentPin('');
          firstInputRef.current?.focus();
          return;
        }
        onUnlocked();
        onClose();
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (effectiveMode === 'change') {
      if (!isValidPinFormat(currentPin)) {
        setErrorMsg('Masukkan PIN lama Anda (4–6 digit).');
        return;
      }
      setSubmitting(true);
      try {
        const ok = await verifyOwnerPin(currentPin, storedPinHash, storedPinSalt);
        if (!ok) {
          setErrorMsg('PIN lama tidak cocok.');
          setSubmitting(false);
          return;
        }
      } catch {
        setErrorMsg('Gagal memverifikasi PIN lama.');
        setSubmitting(false);
        return;
      }
    }

    if (!isValidPinFormat(newPin)) {
      setErrorMsg('PIN baru harus terdiri dari 4 sampai 6 digit angka.');
      setSubmitting(false);
      return;
    }

    if (newPin !== confirmPin) {
      setErrorMsg('Konfirmasi PIN baru tidak sama.');
      setSubmitting(false);
      return;
    }

    setSubmitting(true);
    try {
      const { hash, salt } = await createSaltedPinHash(newPin);
      await onSavePin(hash, salt);
      onUnlocked();
      onClose();
    } catch {
      setErrorMsg('Gagal menyimpan PIN ke cloud. Coba ulangi.');
    } finally {
      setSubmitting(false);
    }
  };

  const heading =
    effectiveMode === 'setup'
      ? 'Buat PIN Mode Pemilik'
      : effectiveMode === 'change'
        ? 'Ubah PIN Mode Pemilik'
        : 'Buka Mode Pemilik';

  const subtitle =
    effectiveMode === 'setup'
      ? 'Lindungi HPP, margin, dan laporan laba agar hanya bisa diakses pemilik toko.'
      : effectiveMode === 'change'
        ? 'Masukkan PIN lama lalu tetapkan PIN rahasia 4–6 digit yang baru.'
        : 'Masukkan PIN rahasia 4–6 digit untuk membuka HPP & Laporan Laba.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-pin-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
              {effectiveMode === 'unlock' ? (
                <Lock className="h-4 w-4" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
            </div>
            <div>
              <h2
                id="owner-pin-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-zinc-100"
              >
                {heading}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          {(effectiveMode === 'unlock' || effectiveMode === 'change') && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300">
                {effectiveMode === 'change' ? 'PIN Saat Ini' : 'PIN Pemilik (4–6 digit)'}
              </label>
              <input
                ref={firstInputRef}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={currentPin}
                onChange={(e) => setCurrentPin(sanitizeDigits(e.target.value))}
                placeholder="••••"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-900 placeholder:tracking-normal focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          )}

          {(effectiveMode === 'setup' || effectiveMode === 'change') && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300">
                  PIN Baru (4–6 digit angka)
                </label>
                <input
                  ref={effectiveMode === 'setup' ? firstInputRef : undefined}
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(sanitizeDigits(e.target.value))}
                  placeholder="Contoh: 4829"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-900 placeholder:text-sm placeholder:tracking-normal focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Ulangi PIN Baru
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(sanitizeDigits(e.target.value))}
                  placeholder="Masukkan ulang PIN"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.45em] text-slate-900 placeholder:text-sm placeholder:tracking-normal focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              PIN dienkripsi hash SHA-256 + salt di cloud. Status buka kunci hanya aktif di memori sesi browser saat ini.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting
                ? 'Memproses...'
                : effectiveMode === 'unlock'
                  ? 'Buka Mode Pemilik'
                  : effectiveMode === 'change'
                    ? 'Simpan PIN Baru'
                    : 'Aktifkan PIN Pemilik'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
