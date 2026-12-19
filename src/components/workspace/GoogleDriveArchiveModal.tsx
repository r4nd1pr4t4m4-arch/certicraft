import { useEffect, useMemo, useRef, useState } from 'react';
import {
  HardDriveUpload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  ExternalLink,
  Download,
  MessageCircle,
  FolderOpen,
  RotateCcw,
  Square,
  ShieldAlert,
} from 'lucide-react';
import type { PrintProductionOptions, TemplateRecord } from '@/src/types/template';
import {
  renderRecipientsBatch,
  type ExportRecipientInput,
} from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import {
  buildRecipientBaseFilename,
  sanitizeFilename,
  triggerBlobDownload,
} from '@/src/lib/export/filename';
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
  buildDriveLinksCsv,
  buildWhatsAppShareHref,
  createDriveFolder,
  uploadPdfToDriveFolder,
  type DriveFolderResult,
} from '@/src/lib/workspace/workspace-api';
import { GoogleWorkspaceConnectBanner } from './GoogleWorkspaceConnectBanner';
import { Modal } from '@/src/components/ui/Modal';
import { useUiStore } from '@/src/store/useThemeStore';

interface GoogleDriveArchiveModalProps {
  open: boolean;
  onClose: () => void;
  template: TemplateRecord;
  recipients: ExportRecipientInput[];
  dpi: 150 | 300;
  filenamePattern: string;
  printOptions: PrintProductionOptions;
}

type ItemStatus = 'pending' | 'rendering' | 'uploading' | 'done' | 'error';

interface DriveItemState {
  rowIndex: number;
  recipientName: string;
  filename: string;
  phone: string;
  resolvedValues: Record<string, string>;
  status: ItemStatus;
  driveLink?: string;
  whatsappMessage?: string;
  error?: string;
}

export function GoogleDriveArchiveModal({
  open,
  onClose,
  template,
  recipients,
  dpi,
  filenamePattern,
  printOptions,
}: GoogleDriveArchiveModalProps) {
  const { toast } = useUiStore();
  const [snap, setSnap] = useState(() => getWorkspaceAuthSnapshot());

  const activeVarKeys = useMemo(
    () =>
      Array.from(getActiveVariableKeys(template)).filter(
        (k) => template.variables[k]?.type !== 'image'
      ),
    [template]
  );

  const nameVarKey = useMemo(
    () => activeVarKeys.find((k) => k.includes('nama')) ?? activeVarKeys[0] ?? '',
    [activeVarKeys]
  );

  const defaultPhoneKey = useMemo(
    () =>
      activeVarKeys.find(
        (k) =>
          k.includes('wa') ||
          k.includes('whatsapp') ||
          k.includes('hp') ||
          k.includes('telp') ||
          k.includes('telepon') ||
          k.includes('phone')
      ) ?? '',
    [activeVarKeys]
  );

  const [folderName, setFolderName] = useState('');
  const [makeShareable, setMakeShareable] = useState(true);
  const [phoneVarKey, setPhoneVarKey] = useState('');
  const [waTemplate, setWaTemplate] = useState(
    'Halo {{nama_peserta}}, terima kasih atas partisipasi Anda. Berikut tautan sertifikat resmi Anda:\n{{link_drive}}'
  );

  const [step, setStep] = useState<'setup' | 'confirm' | 'run'>('setup');
  const [folder, setFolder] = useState<DriveFolderResult | null>(null);
  const [items, setItems] = useState<DriveItemState[]>([]);
  const [running, setRunning] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setSnap(getWorkspaceAuthSnapshot());
    });
  }, []);

  useEffect(() => {
    if (open) {
      const today = new Date().toISOString().slice(0, 10);
      setFolderName(`${template.name} — Arsip Sertifikat (${today})`);
      setPhoneVarKey(defaultPhoneKey);
      setStep('setup');
      setFolder(null);
      setItems([]);
      setRunning(false);
      setGlobalError(null);
      cancelRef.current = false;
    }
  }, [open, template.name, defaultPhoneKey]);

  const preparedItems = useMemo<DriveItemState[]>(() => {
    return recipients.map((rec) => {
      const resolved = resolveCertificateValues(template, rec.values, rec.rowIndex);
      const displayName =
        (nameVarKey ? resolved[nameVarKey] : '') ||
        Object.values(resolved).find((v) => v.trim().length > 0) ||
        `Peserta #${rec.rowIndex + 1}`;
      const base = buildRecipientBaseFilename(filenamePattern, resolved, rec.rowIndex);
      const phone = phoneVarKey ? (resolved[phoneVarKey] ?? '').trim() : '';
      return {
        rowIndex: rec.rowIndex,
        recipientName: displayName,
        filename: `${base}.pdf`,
        phone,
        resolvedValues: resolved,
        status: 'pending',
      };
    });
  }, [recipients, template, nameVarKey, filenamePattern, phoneVarKey]);

  const runUploadLoop = async (targetIndices?: number[]) => {
    const token = getWorkspaceAuthSnapshot().accessToken;
    if (!token) {
      setGlobalError('Hubungkan akun Google Workspace terlebih dahulu.');
      return;
    }

    cancelRef.current = false;
    setRunning(true);
    setGlobalError(null);
    setStep('run');

    let workingItems =
      items.length === preparedItems.length && targetIndices
        ? [...items]
        : preparedItems.map((it) => ({ ...it, status: 'pending' as ItemStatus }));
    setItems(workingItems);

    try {
      let activeFolder = folder;
      if (!activeFolder) {
        activeFolder = await createDriveFolder(token, folderName);
        setFolder(activeFolder);
      }

      const indicesToRun =
        targetIndices ?? workingItems.map((_, idx) => idx);

      for (const idx of indicesToRun) {
        if (cancelRef.current) break;

        const rec = recipients[idx];
        const currentItem = workingItems[idx];
        if (!rec || !currentItem) continue;

        workingItems = workingItems.map((it, i) =>
          i === idx ? { ...it, status: 'rendering', error: undefined } : it
        );
        setItems(workingItems);

        try {
          const rendered = await renderRecipientsBatch(template, [rec], dpi);
          if (rendered.length === 0) {
            throw new Error('Gagal merender halaman PDF.');
          }
          const pdfBlob = await buildDuplexPdfBlob(template.paper, rendered, printOptions);

          workingItems = workingItems.map((it, i) =>
            i === idx ? { ...it, status: 'uploading' } : it
          );
          setItems(workingItems);

          const uploaded = await uploadPdfToDriveFolder({
            accessToken: token,
            folderId: activeFolder.id,
            filename: currentItem.filename,
            pdfBlob,
            makeAnyoneReader: makeShareable,
          });

          const msg = interpolateString(
            waTemplate,
            {
              ...currentItem.resolvedValues,
              nama_peserta: currentItem.recipientName,
              nama_acara: template.name,
              link_drive: uploaded.webViewLink,
            },
            false
          );

          workingItems = workingItems.map((it, i) =>
            i === idx
              ? {
                  ...it,
                  status: 'done',
                  driveLink: uploaded.webViewLink,
                  whatsappMessage: msg,
                  error: undefined,
                }
              : it
          );
          setItems(workingItems);
        } catch (err) {
          if (err instanceof WorkspaceAuthError) {
            setGlobalError(err.message);
            workingItems = workingItems.map((it, i) =>
              i === idx ? { ...it, status: 'error', error: err.message } : it
            );
            setItems(workingItems);
            break;
          }
          const errText = err instanceof Error ? err.message : 'Gagal mengunggah ke Drive.';
          workingItems = workingItems.map((it, i) =>
            i === idx ? { ...it, status: 'error', error: errText } : it
          );
          setItems(workingItems);
        }
      }

      const doneCount = workingItems.filter((it) => it.status === 'done').length;
      if (cancelRef.current) {
        toast(`Proses dihentikan. ${doneCount}/${workingItems.length} PDF telah tersimpan di Drive.`, 'info');
      } else {
        toast(`${doneCount}/${workingItems.length} sertifikat PDF selesai diarsipkan ke Google Drive.`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat folder di Google Drive.';
      setGlobalError(msg);
      toast(msg, 'error');
    } finally {
      setRunning(false);
    }
  };

  const doneItems = items.filter((it) => it.status === 'done' && it.driveLink);
  const failedIndices = items
    .map((it, idx) => (it.status === 'error' ? idx : -1))
    .filter((idx) => idx >= 0);

  const handleCopyAllForWhatsAppGroup = async () => {
    if (doneItems.length === 0) return;
    const header = `*Daftar Tautan Sertifikat — ${template.name}*\n${
      folder ? `Folder Arsip: ${folder.webViewLink}\n` : ''
    }\n`;
    const body = doneItems
      .map((it, idx) => `${idx + 1}. ${it.recipientName}\n   ${it.driveLink}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(`${header}${body}`);
      toast(`Daftar ${doneItems.length} tautan Drive siap tempel ke Grup WhatsApp disalin!`, 'success');
    } catch {
      toast('Gagal menyalin ke clipboard browser.', 'error');
    }
  };

  const handleDownloadLinksCsv = () => {
    if (doneItems.length === 0) return;
    const csv = buildDriveLinksCsv(
      doneItems.map((it, idx) => ({
        index: idx + 1,
        recipientName: it.recipientName,
        filename: it.filename,
        phone: it.phone,
        driveLink: it.driveLink || '',
        whatsappMessage: it.whatsappMessage || '',
      }))
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `${sanitizeFilename(template.name)}_Tautan_Drive_WhatsApp.csv`);
    toast('File CSV daftar tautan Drive & pesan WhatsApp berhasil diunduh.', 'success');
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (running) return;
        onClose();
      }}
      title="Arsip Google Drive & Daftar Tautan WhatsApp"
      subtitle={`Unggah ${recipients.length} sertifikat PDF (${dpi} DPI) ke folder khusus Google Drive dan buat tautan berbagi siap kirim ke WhatsApp.`}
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
              disabled={!snap.accessToken || !folderName.trim() || recipients.length === 0}
              onClick={() => setStep('confirm')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              <span>Tinjau &amp; Konfirmasi Unggah ({recipients.length} PDF)</span>
            </button>
          </>
        ) : step === 'confirm' ? (
          <>
            <button
              type="button"
              onClick={() => setStep('setup')}
              className="h-9 rounded-lg border border-zinc-200 px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              Kembali
            </button>
            <button
              type="button"
              onClick={() => void runUploadLoop()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              <span>Ya, Buat Folder &amp; Unggah {recipients.length} PDF</span>
            </button>
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-zinc-500 tabular-nums">
              Selesai: <strong className="text-emerald-600">{doneItems.length}</strong> /{' '}
              {items.length}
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
                      onClick={() => void runUploadLoop(failedIndices)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Unggah Ulang Gagal ({failedIndices.length})</span>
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
          serviceLabel="Google Drive"
          permissionSummary="Aplikasi hanya mengakses folder dan file PDF sertifikat yang dibuat oleh myCertiCraft (izin drive.file) dan tidak melihat file pribadi Anda yang lain."
          onConnected={() => setGlobalError(null)}
        />

        {globalError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{globalError}</span>
          </div>
        )}

        {step === 'setup' && snap.accessToken && (
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Nama Folder Baru di Google Drive
              </label>
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50/60 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
              <input
                type="checkbox"
                checked={makeShareable}
                onChange={(e) => setMakeShareable(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-indigo-600"
              />
              <div>
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Aktifkan Tautan Berbagi Publik (Siapa saja yang memiliki link dapat melihat)
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Disarankan agar peserta dapat langsung membuka &amp; mengunduh sertifikat dari
                  tautan WhatsApp tanpa perlu meminta izin akses satu per satu.
                </p>
              </div>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Kolom Nomor WhatsApp (Opsional)
                </label>
                <select
                  value={phoneVarKey}
                  onChange={(e) => setPhoneVarKey(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="">— Tanpa nomor (pilih kontak manual di WA) —</option>
                  {activeVarKeys.map((k) => (
                    <option key={k} value={k}>
                      {template.variables[k]?.displayLabel || k} ({`{{${k}}}`})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col justify-end rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 tabular-nums dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                <div>
                  Total peserta: <strong>{recipients.length}</strong> PDF ({dpi} DPI)
                </div>
                <div>
                  Variabel tersedia: <code className="font-mono">{`{{link_drive}}`}</code>,{' '}
                  <code className="font-mono">{`{{nama_peserta}}`}</code>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Template Pesan WhatsApp per Peserta
              </label>
              <textarea
                rows={3}
                value={waTemplate}
                onChange={(e) => setWaTemplate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>
        )}

        {/* MANDATORY Explicit Confirmation Step before creating Drive folder & uploading files */}
        {step === 'confirm' && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs dark:border-amber-900/50 dark:bg-amber-950/30">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Konfirmasi Unggah ke Google Drive
                </h3>
                <p className="text-zinc-700 dark:text-zinc-300">
                  Tindakan ini akan membuat 1 folder baru dan mengunggah{' '}
                  <strong>{recipients.length} file PDF</strong> ke akun Google Drive{' '}
                  <span className="font-mono font-semibold">{snap.connectedEmail || 'Anda'}</span>:
                </p>
                <ul className="list-disc space-y-1 pl-4 text-zinc-700 dark:text-zinc-300">
                  <li>
                    Folder tujuan: <strong>{folderName}</strong>
                  </li>
                  <li>
                    Izin berbagi:{' '}
                    <strong>
                      {makeShareable
                        ? 'Publik Baca-Saja (siapa saja yang memiliki tautan dapat melihat)'
                        : 'Privat (hanya akun Google Anda)'}
                    </strong>
                  </li>
                  <li>
                    Contoh file pertama:{' '}
                    <code className="font-mono">{preparedItems[0]?.filename || 'sertifikat.pdf'}</code>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Live Progress & WhatsApp Shareable Link List */}
        {step === 'run' && (
          <div className="space-y-3">
            {folder && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <div className="flex min-w-0 items-center gap-2">
                  <FolderOpen className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                    {folder.name}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={folder.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-zinc-900 dark:text-indigo-300"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Buka Folder Drive</span>
                  </a>
                  {doneItems.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleCopyAllForWhatsAppGroup}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Salin Semua (Grup WA)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadLinksCsv}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                      >
                        <Download className="h-3 w-3" />
                        <span>CSV</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-80 divide-y divide-zinc-200 overflow-y-auto rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {items.map((it, idx) => (
                <div
                  key={`${it.rowIndex}-${idx}`}
                  className="flex flex-col gap-2 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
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
                      {it.filename}
                    </div>
                    {it.error && (
                      <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
                        {it.error}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {it.status === 'pending' && (
                      <span className="text-[11px] text-zinc-400">Menunggu</span>
                    )}
                    {(it.status === 'rendering' || it.status === 'uploading') && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {it.status === 'rendering' ? 'Merender PDF...' : 'Mengunggah...'}
                      </span>
                    )}
                    {it.status === 'error' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Gagal
                      </span>
                    )}
                    {it.status === 'done' && it.driveLink && (
                      <>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(it.driveLink || '');
                              toast(`Tautan Drive ${it.recipientName} disalin.`, 'success');
                            } catch {
                              toast('Gagal menyalin tautan.', 'error');
                            }
                          }}
                          title="Salin Tautan Drive"
                          className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Link</span>
                        </button>
                        <a
                          href={buildWhatsAppShareHref(
                            it.whatsappMessage || it.driveLink,
                            it.phone
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded bg-emerald-600 px-2 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3 w-3" />
                          <span>WhatsApp</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
