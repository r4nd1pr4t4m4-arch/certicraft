import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  Send,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Square,
  ShieldAlert,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { PrintProductionOptions, TemplateRecord } from '@/src/types/template';
import {
  renderRecipientsBatch,
  type ExportRecipientInput,
} from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import { buildRecipientBaseFilename } from '@/src/lib/export/filename';
import {
  getActiveVariableKeys,
  interpolateString,
  resolveCertificateValues,
} from '@/src/lib/variables/parser';
import {
  getWorkspaceAuthSnapshot,
  subscribeWorkspaceAuth,
  WorkspaceAuthError,
} from '@/src/lib/workspace/google-workspace-auth';
import {
  isValidEmailAddress,
  sendGmailWithPdfAttachment,
} from '@/src/lib/workspace/workspace-api';
import { GoogleWorkspaceConnectBanner } from './GoogleWorkspaceConnectBanner';
import { Modal } from '@/src/components/ui/Modal';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';

interface GmailBulkSenderModalProps {
  open: boolean;
  onClose: () => void;
  template: TemplateRecord;
  recipients: ExportRecipientInput[];
  dpi: 150 | 300;
  filenamePattern: string;
  printOptions: PrintProductionOptions;
}

type MailItemStatus = 'pending' | 'rendering' | 'sending' | 'sent' | 'skipped' | 'error';

interface MailItemState {
  rowIndex: number;
  recipientName: string;
  email: string;
  filename: string;
  resolvedValues: Record<string, string>;
  status: MailItemStatus;
  gmailMessageId?: string;
  error?: string;
}

const ITEMS_PER_PAGE = 40;

export function GmailBulkSenderModal({
  open,
  onClose,
  template,
  recipients,
  dpi,
  filenamePattern,
  printOptions,
}: GmailBulkSenderModalProps) {
  const toast = useUiStore((s) => s.toast);
  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);

  const canUseGmail = Boolean(
    authReady && user && user.emailVerified && (isAdmin || getEffectiveTier() === 'institution')
  );

  const [snap, setSnap] = useState(() => getWorkspaceAuthSnapshot());

  const activeVarKeys = useMemo(
    () =>
      Array.from(getActiveVariableKeys(template)).filter(
        (k) => template.variables[k]?.type !== 'image'
      ),
    [template]
  );

  // Also gather all raw column keys present in recipients (in case email wasn't placed on canvas)
  const allCandidateKeys = useMemo(() => {
    const keys = new Set<string>(activeVarKeys);
    for (const rec of recipients.slice(0, 20)) {
      for (const k of Object.keys(rec.values)) {
        if (k) keys.add(k);
      }
    }
    return Array.from(keys);
  }, [activeVarKeys, recipients]);

  const nameVarKey = useMemo(
    () => activeVarKeys.find((k) => k.includes('nama')) ?? activeVarKeys[0] ?? '',
    [activeVarKeys]
  );

  const defaultEmailKey = useMemo(
    () =>
      allCandidateKeys.find((k) => {
        const l = k.toLowerCase();
        return l.includes('email') || l.includes('surel') || l.includes('mail');
      }) ?? '',
    [allCandidateKeys]
  );

  const [emailVarKey, setEmailVarKey] = useState('');
  const [manualFallbackEmail, setManualFallbackEmail] = useState('');
  const [subjectTpl, setSubjectTpl] = useState('Sertifikat Resmi {{nama_acara}} — {{nama_peserta}}');
  const [bodyTpl, setBodyTpl] = useState(
    'Yth. {{nama_peserta}},\n\nTerima kasih atas partisipasi Anda pada {{nama_acara}}. Terlampir sertifikat resmi Anda dalam format PDF resolusi tinggi.\n\nSalam hangat,\nPanitia Penyelenggara'
  );

  const [step, setStep] = useState<'setup' | 'confirm' | 'run'>('setup');
  const [items, setItems] = useState<MailItemState[]>([]);
  const [running, setRunning] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'error' | 'skipped'>('all');
  const [runPage, setRunPage] = useState(1);

  const cancelRef = useRef(false);
  const mountedRef = useRef(true);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRef.current = true;
    };
  }, []);

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setSnap(getWorkspaceAuthSnapshot());
    });
  }, []);

  // Auto-close and cancel active sending if session or Instansi entitlement is revoked
  useEffect(() => {
    if (open && authReady && !canUseGmail) {
      cancelRef.current = true;
      onClose();
    }
  }, [open, authReady, canUseGmail, onClose]);

  // Transition-based open/close lifecycle so mid-run prop updates never wipe progress
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setEmailVarKey(defaultEmailKey);
      setManualFallbackEmail('');
      setStep('setup');
      setItems([]);
      setRunning(false);
      setGlobalError(null);
      setStatusFilter('all');
      setRunPage(1);
      cancelRef.current = false;
    } else if (!open && wasOpenRef.current) {
      cancelRef.current = true;
      setStep('setup');
      setItems([]);
      setRunning(false);
      setGlobalError(null);
      setStatusFilter('all');
      setRunPage(1);
    }
    wasOpenRef.current = open;
  }, [open, defaultEmailKey]);

  const preparedItems = useMemo<MailItemState[]>(() => {
    return recipients.map((rec) => {
      const resolved = resolveCertificateValues(template, rec.values, rec.rowIndex);
      const displayName =
        (nameVarKey ? resolved[nameVarKey] : '') ||
        Object.values(resolved).find((v) => v.trim().length > 0) ||
        `Peserta #${rec.rowIndex + 1}`;
      const rawEmail = emailVarKey
        ? (resolved[emailVarKey] ?? rec.values[emailVarKey] ?? '').trim()
        : recipients.length === 1
        ? manualFallbackEmail.trim()
        : '';
      const valid = isValidEmailAddress(rawEmail);
      const base = buildRecipientBaseFilename(filenamePattern, resolved, rec.rowIndex);
      return {
        rowIndex: rec.rowIndex,
        recipientName: displayName,
        email: rawEmail,
        filename: `${base}.pdf`,
        resolvedValues: resolved,
        status: valid ? 'pending' : 'skipped',
        error: valid ? undefined : rawEmail ? 'Format alamat email tidak valid' : 'Alamat email kosong',
      };
    });
  }, [recipients, template, nameVarKey, emailVarKey, manualFallbackEmail, filenamePattern]);

  const validPrepared = useMemo(
    () => preparedItems.filter((it) => it.status === 'pending'),
    [preparedItems]
  );
  const skippedPrepared = useMemo(
    () => preparedItems.filter((it) => it.status === 'skipped'),
    [preparedItems]
  );

  const firstPreview = useMemo(() => {
    const sample = validPrepared[0];
    if (!sample) return null;
    const vars = {
      ...sample.resolvedValues,
      nama_peserta: sample.recipientName,
      nama_acara: template.name,
    };
    return {
      to: sample.email,
      filename: sample.filename,
      subject: interpolateString(subjectTpl, vars, false),
      body: interpolateString(bodyTpl, vars, false),
    };
  }, [validPrepared, template.name, subjectTpl, bodyTpl]);

  const runSendLoop = async (targetIndices?: number[]) => {
    if (running) return;
    if (!canUseGmail) {
      setGlobalError('Kirim Massal Gmail khusus akun terverifikasi paket Instansi / Percetakan.');
      return;
    }
    if (!subjectTpl.trim() || !bodyTpl.trim()) {
      setGlobalError('Subjek dan isi pesan email wajib diisi sebelum mengirim.');
      return;
    }
    const token = getWorkspaceAuthSnapshot().accessToken;
    if (!token) {
      setGlobalError('Hubungkan akun Google Workspace terlebih dahulu.');
      return;
    }

    let workingItems =
      items.length === preparedItems.length && targetIndices
        ? [...items]
        : preparedItems.map((it) => ({ ...it }));

    const indicesToRun =
      targetIndices ??
      workingItems
        .map((it, idx) => (it.status === 'pending' ? idx : -1))
        .filter((idx) => idx >= 0);

    if (indicesToRun.length === 0) {
      setGlobalError('Tidak ada alamat email valid untuk dikirim.');
      return;
    }

    cancelRef.current = false;
    setRunning(true);
    setGlobalError(null);
    setStatusFilter('all');
    setRunPage(1);
    setStep('run');
    setItems(workingItems);

    try {
      for (let stepIdx = 0; stepIdx < indicesToRun.length; stepIdx++) {
        if (cancelRef.current || !mountedRef.current) break;
        const idx = indicesToRun[stepIdx];
        const rec = recipients[idx];
        const currentItem = workingItems[idx];
        if (!rec || !currentItem || !isValidEmailAddress(currentItem.email)) continue;

        workingItems = workingItems.map((it, i) =>
          i === idx ? { ...it, status: 'rendering', error: undefined } : it
        );
        setItems(workingItems);

        try {
          const rendered = await renderRecipientsBatch(template, [rec], dpi);
          if (cancelRef.current || !mountedRef.current) break;
          if (rendered.length === 0) {
            throw new Error('Gagal merender PDF sertifikat.');
          }
          const pdfBlob = await buildDuplexPdfBlob(template.paper, rendered, printOptions);
          if (cancelRef.current || !mountedRef.current) break;

          workingItems = workingItems.map((it, i) =>
            i === idx ? { ...it, status: 'sending' } : it
          );
          setItems(workingItems);

          const vars = {
            ...currentItem.resolvedValues,
            nama_peserta: currentItem.recipientName,
            nama_acara: template.name,
          };
          const resolvedSubject = interpolateString(subjectTpl, vars, false);
          const resolvedBody = interpolateString(bodyTpl, vars, false);

          const sentRes = await sendGmailWithPdfAttachment({
            accessToken: token,
            to: currentItem.email,
            subject: resolvedSubject,
            bodyText: resolvedBody,
            pdfFilename: currentItem.filename,
            pdfBlob,
          });
          if (!mountedRef.current) break;

          workingItems = workingItems.map((it, i) =>
            i === idx
              ? {
                  ...it,
                  status: 'sent',
                  gmailMessageId: sentRes.id,
                  error: undefined,
                }
              : it
          );
          setItems(workingItems);
        } catch (err) {
          if (!mountedRef.current) break;
          if (err instanceof WorkspaceAuthError) {
            setGlobalError(err.message);
            workingItems = workingItems.map((it, i) =>
              i === idx ? { ...it, status: 'error', error: err.message } : it
            );
            setItems(workingItems);
            break;
          }
          const errText = err instanceof Error ? err.message : 'Gagal mengirim email via Gmail.';
          workingItems = workingItems.map((it, i) =>
            i === idx ? { ...it, status: 'error', error: errText } : it
          );
          setItems(workingItems);
        }

        // Jeda aman 450 ms antar-pengiriman untuk menjaga kuota rate-limit Gmail
        if (stepIdx < indicesToRun.length - 1 && !cancelRef.current && mountedRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }

      if (!mountedRef.current) return;
      const sentCountNow = workingItems.filter((it) => it.status === 'sent').length;
      if (cancelRef.current) {
        toast(`Pengiriman dihentikan. ${sentCountNow} email berhasil terkirim.`, 'info');
      } else {
        toast(`Pengiriman selesai: ${sentCountNow} email sertifikat PDF berhasil dikirim via Gmail.`, 'success');
      }
    } finally {
      if (mountedRef.current) {
        setRunning(false);
      }
    }
  };

  const sentCount = useMemo(() => items.filter((it) => it.status === 'sent').length, [items]);
  const skippedCount = useMemo(() => items.filter((it) => it.status === 'skipped').length, [items]);
  const failedIndices = useMemo(
    () => items.map((it, idx) => (it.status === 'error' ? idx : -1)).filter((idx) => idx >= 0),
    [items]
  );

  const filteredIndexedItems = useMemo(() => {
    const all = items.map((item, idx) => ({ item, idx }));
    if (statusFilter === 'error') return all.filter(({ item }) => item.status === 'error');
    if (statusFilter === 'skipped') return all.filter(({ item }) => item.status === 'skipped');
    return all;
  }, [items, statusFilter]);

  const totalRunPages = Math.max(1, Math.ceil(filteredIndexedItems.length / ITEMS_PER_PAGE));
  const safeRunPage = Math.min(runPage, totalRunPages);
  const pagedRunItems = useMemo(() => {
    const start = (safeRunPage - 1) * ITEMS_PER_PAGE;
    return filteredIndexedItems.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredIndexedItems, safeRunPage]);

  return (
    <Modal
      open={open && canUseGmail}
      onClose={() => {
        if (running) return;
        onClose();
      }}
      disableClose={running}
      title="Kirim Massal Sertifikat PDF via Gmail"
      subtitle={`Kirim langsung PDF (${dpi} DPI) ke kotak masuk masing-masing peserta dengan pelacakan status pengiriman per penerima.`}
      maxWidthClass="max-w-3xl"
      footer={
        step === 'setup' ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={
                !snap.accessToken ||
                validPrepared.length === 0 ||
                !subjectTpl.trim() ||
                !bodyTpl.trim()
              }
              onClick={() => setStep('confirm')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Tinjau &amp; Konfirmasi Kirim ({validPrepared.length} Email)</span>
            </button>
          </>
        ) : step === 'confirm' ? (
          <>
            <button
              type="button"
              disabled={running}
              onClick={() => setStep('setup')}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              Kembali / Batal
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => void runSendLoop()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Ya, Kirim {validPrepared.length} Email Sekarang</span>
            </button>
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-zinc-500 tabular-nums">
              Terkirim: <strong className="text-emerald-600">{sentCount}</strong> /{' '}
              {items.length - skippedCount}
              {failedIndices.length > 0 && (
                <span className="ml-2 text-red-600">· Gagal: {failedIndices.length}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {running ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Hentikan</span>
                </button>
              ) : (
                <>
                  {failedIndices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void runSendLoop(failedIndices)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Kirim Ulang Gagal ({failedIndices.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-9 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Tutup
                  </button>
                </>
              )}
            </div>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <GoogleWorkspaceConnectBanner
          serviceLabel="Gmail"
          permissionSummary="Aplikasi hanya meminta izin mengirim email (gmail.send) atas konfirmasi eksplisit Anda dan tidak pernah membaca, mengubah, atau menghapus isi kotak masuk Gmail Anda."
          disabled={running}
          onConnected={() => setGlobalError(null)}
        />

        {globalError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{globalError}</span>
          </div>
        )}

        {step === 'setup' && snap.accessToken && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="gmail-email-column"
                  className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Kolom Alamat Email Penerima
                </label>
                <select
                  id="gmail-email-column"
                  value={emailVarKey}
                  onChange={(e) => setEmailVarKey(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="">
                    {recipients.length === 1
                      ? '— Masukkan email tujuan manual di kanan —'
                      : '— Pilih kolom / variabel email —'}
                  </option>
                  {allCandidateKeys.map((k) => (
                    <option key={k} value={k}>
                      {template.variables[k]?.displayLabel || k} ({`{{${k}}}`})
                    </option>
                  ))}
                </select>
              </div>

              {recipients.length === 1 && !emailVarKey ? (
                <div>
                  <label
                    htmlFor="gmail-manual-email"
                    className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    Alamat Email Tujuan (Mode Satuan)
                  </label>
                  <input
                    id="gmail-manual-email"
                    type="email"
                    maxLength={254}
                    value={manualFallbackEmail}
                    onChange={(e) => setManualFallbackEmail(e.target.value)}
                    placeholder="peserta@contoh.id"
                    className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
              ) : (
                <div className="flex flex-col justify-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs tabular-nums dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Siap kirim:{' '}
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {validPrepared.length}
                    </span>{' '}
                    / {preparedItems.length} penerima
                  </div>
                  {skippedPrepared.length > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400">
                      {skippedPrepared.length} baris dilewati (email kosong / tidak valid).
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="gmail-subject-input"
                className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
              >
                Subjek Email
              </label>
              <input
                id="gmail-subject-input"
                type="text"
                maxLength={200}
                value={subjectTpl}
                onChange={(e) => setSubjectTpl(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="gmail-body-input"
                  className="text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Isi Pesan Email
                </label>
                <div className="flex flex-wrap gap-1">
                  {['nama_peserta', 'nama_acara', ...activeVarKeys.slice(0, 3)].map((k, idx, arr) =>
                    arr.indexOf(k) === idx ? (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setBodyTpl((b) => `${b} {{${k}}}`.slice(0, 4000))}
                        className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        +{`{{${k}}}`}
                      </button>
                    ) : null
                  )}
                </div>
              </div>
              <textarea
                id="gmail-body-input"
                rows={4}
                maxLength={4000}
                value={bodyTpl}
                onChange={(e) => setBodyTpl(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            {validPrepared.length === 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Belum ada alamat email valid yang terdeteksi. Pastikan template/data Excel Anda
                  memiliki kolom <code className="font-mono">email</code> yang terisi (atau ketik
                  manual pada Mode Satuan).
                </span>
              </div>
            )}
          </div>
        )}

        {/* Explicit Confirmation Dialog before sending emails via Gmail */}
        {step === 'confirm' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs dark:border-amber-900/50 dark:bg-amber-950/30">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    Konfirmasi Pengiriman Email Massal via Gmail
                  </h3>
                  <p className="text-zinc-700 dark:text-zinc-300">
                    Anda akan mengirim{' '}
                    <strong className="tabular-nums">{validPrepared.length} email</strong>{' '}
                    masing-masing dengan 1 lampiran PDF ({dpi} DPI) menggunakan akun Gmail{' '}
                    <span className="font-mono font-semibold">
                      {snap.connectedEmail || 'Anda'}
                    </span>
                    . Email yang sudah terkirim tidak dapat ditarik kembali.
                  </p>
                  {skippedPrepared.length > 0 && (
                    <p className="text-amber-800 dark:text-amber-300">
                      Catatan: {skippedPrepared.length} peserta tanpa alamat email valid akan
                      dilewati secara otomatis.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {firstPreview && (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-950">
                <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Pratinjau Email Pertama
                </div>
                <div className="mt-2 space-y-1">
                  <div>
                    <span className="text-zinc-500">Kepada:</span>{' '}
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {firstPreview.to}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500">Subjek:</span>{' '}
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {firstPreview.subject}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500">Lampiran:</span>{' '}
                    <span className="font-mono text-indigo-700 dark:text-indigo-400">
                      {firstPreview.filename}
                    </span>
                  </div>
                </div>
                <pre className="mt-2.5 whitespace-pre-wrap rounded-lg border border-zinc-200 bg-white p-2.5 font-sans text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                  {firstPreview.body}
                </pre>
              </div>
            )}

            <div className="max-h-36 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-1.5 font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                Daftar Penerima ({validPrepared.length} email):
              </div>
              <div className="space-y-1">
                {validPrepared.slice(0, 15).map((it, idx) => (
                  <div key={`${it.rowIndex}-${idx}`} className="flex justify-between gap-2">
                    <span className="truncate text-zinc-800 dark:text-zinc-200">
                      {idx + 1}. {it.recipientName}
                    </span>
                    <span className="shrink-0 font-mono text-zinc-500">{it.email}</span>
                  </div>
                ))}
                {validPrepared.length > 15 && (
                  <div className="pt-1 text-zinc-500">
                    ...dan {validPrepared.length - 15} penerima lainnya.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Per-Recipient Delivery Status Tracker */}
        {step === 'run' && (
          <div className="space-y-3">
            {(failedIndices.length > 0 || skippedCount > 0) && (
              <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
                <button
                  type="button"
                  aria-pressed={statusFilter === 'all'}
                  onClick={() => {
                    setStatusFilter('all');
                    setRunPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  Semua ({items.length})
                </button>
                {failedIndices.length > 0 && (
                  <button
                    type="button"
                    aria-pressed={statusFilter === 'error'}
                    onClick={() => {
                      setStatusFilter('error');
                      setRunPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      statusFilter === 'error'
                        ? 'bg-white text-red-600 shadow-xs dark:bg-zinc-800 dark:text-red-400'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    Gagal ({failedIndices.length})
                  </button>
                )}
                {skippedCount > 0 && (
                  <button
                    type="button"
                    aria-pressed={statusFilter === 'skipped'}
                    onClick={() => {
                      setStatusFilter('skipped');
                      setRunPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      statusFilter === 'skipped'
                        ? 'bg-white text-amber-700 shadow-xs dark:bg-zinc-800 dark:text-amber-400'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    Dilewati ({skippedCount})
                  </button>
                )}
              </div>
            )}

            <div className="max-h-80 divide-y divide-zinc-200 overflow-y-auto rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {pagedRunItems.map(({ item: it, idx }) => (
                <div
                  key={`${it.rowIndex}-${idx}`}
                  className="flex flex-col gap-1.5 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                        {it.recipientName}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-zinc-500">
                      {it.email || '(tanpa email)'} · {it.filename}
                    </div>
                    {it.error && (
                      <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
                        {it.error}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0">
                    {it.status === 'pending' && (
                      <span className="text-[11px] text-zinc-400">Menunggu</span>
                    )}
                    {(it.status === 'rendering' || it.status === 'sending') && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {it.status === 'rendering' ? 'Merender PDF...' : 'Mengirim Gmail...'}
                      </span>
                    )}
                    {it.status === 'sent' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Terkirim
                      </span>
                    )}
                    {it.status === 'skipped' && (
                      <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        Dilewati
                      </span>
                    )}
                    {it.status === 'error' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Gagal
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {totalRunPages > 1 && (
              <div className="flex items-center justify-between text-xs text-zinc-500 tabular-nums">
                <span>
                  Halaman {safeRunPage} dari {totalRunPages} ({filteredIndexedItems.length} penerima)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeRunPage <= 1}
                    onClick={() => setRunPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Sebelumnya</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeRunPage >= totalRunPages}
                    onClick={() => setRunPage((p) => Math.min(totalRunPages, p + 1))}
                    className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
