import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileDown,
  FileArchive,
  PackageOpen,
  CheckCircle2,
  Loader2,
  Printer,
  Braces,
  ShieldCheck,
  AlertTriangle,
  ListChecks,
  Layers,
  Search,
  Lock,
  Crown,
  QrCode,
  Copy,
  ExternalLink,
  Upload,
  Scissors,
  HardDriveUpload,
  Mail,
  Square,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { PrintProductionOptions } from '@/src/types/template';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useSessionStore } from '@/src/store/useSessionStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import {
  MAX_BATCH_SIZE,
  renderRecipientsBatch,
  type ExportRecipientInput,
  type RenderProgressEvent,
} from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import { buildPngZipBlob } from '@/src/lib/export/zip-builder';
import { buildCertpackBlob } from '@/src/lib/export/certpack';
import { runExportPreflight } from '@/src/lib/export/preflight';
import {
  buildRecipientBaseFilename,
  sanitizeFilename,
  triggerBlobDownload,
} from '@/src/lib/export/filename';
import { getActiveVariableKeys, resolveCertificateValues } from '@/src/lib/variables/parser';
import { FREE_DAILY_DOWNLOAD_LIMIT } from '@/src/lib/cloud/pricing-engine';
import {
  publishCertificateBatch,
  type PublishRecipientInput,
} from '@/src/lib/cloud/cloud-service';
import { claimFreeTemplateUsageAfterExport } from '@/src/lib/cloud/public-gallery-service';
import {
  buildClaimUrl,
  buildVerifyUrl,
  slugifyPortalName,
} from '@/src/lib/cloud/crypto-hash';
import {
  listMyCustomDomains,
  listMyWorkspaces,
  submitBatchApprovalRequest,
} from '@/src/lib/cloud/v3-service';
import type { CustomDomainRecord, WorkspaceRecord } from '@/src/types/cloud';
import { QuotaUpgradeModal, type UpgradeReason } from '@/src/components/cloud/QuotaUpgradeModal';
import { Modal } from '@/src/components/ui/Modal';
import { GoogleDriveArchiveModal } from '@/src/components/workspace/GoogleDriveArchiveModal';
import { GmailBulkSenderModal } from '@/src/components/workspace/GmailBulkSenderModal';

interface BatchDescriptor {
  batchNumber: number;
  startIdx: number;
  endIdx: number; // exclusive
  count: number;
}

interface ExportTabProps {
  onNavigate: (path: string) => void;
}

const MAX_LOGO_BYTES = 10 * 1024 * 1024;
const MAX_LOGO_DATA_URL_LEN = 115_000;
const ALLOWED_LOGO_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const BATCHES_PER_PAGE = 20;
const SELECTIVE_PER_PAGE = 40;

export function ExportTab({ onNavigate }: ExportTabProps) {
  // Granular Zustand selectors to avoid unrelated re-renders
  const template = useEditorStore((s) => s.template);
  const updateExportSettings = useEditorStore((s) => s.updateExportSettings);
  const incrementCountersAfterSingleDownload = useEditorStore(
    (s) => s.incrementCountersAfterSingleDownload
  );
  const persistNow = useEditorStore((s) => s.persistNow);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);

  const mode = useSessionStore((s) => s.mode);
  const singleValues = useSessionStore((s) => s.singleValues);
  const singlePhotoAssets = useSessionStore((s) => s.singlePhotoAssets);
  const bulkRows = useSessionStore((s) => s.bulkRows);
  const bulkPhotoMap = useSessionStore((s) => s.bulkPhotoMap);

  const toast = useUiStore((s) => s.toast);

  const authReady = useAccountStore((s) => s.authReady);
  const user = useAccountStore((s) => s.user);
  const isAdmin = useAccountStore((s) => s.isAdmin);
  const profile = useAccountStore((s) => s.profile);
  const subscription = useAccountStore((s) => s.subscription);
  const pricing = useAccountStore((s) => s.pricing);
  const refreshAccount = useAccountStore((s) => s.refreshAccount);
  const recordSingleDownloadIfFree = useAccountStore((s) => s.recordSingleDownloadIfFree);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const isPaidActive = useAccountStore((s) => s.isPaidActive);
  const canExportBulk = useAccountStore((s) => s.canExportBulk);
  const canDownloadSingleToday = useAccountStore((s) => s.canDownloadSingleToday);
  const remainingFreeDownloadsToday = useAccountStore((s) => s.remainingFreeDownloadsToday);
  const getCloudUsageBytes = useAccountStore((s) => s.getCloudUsageBytes);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<RenderProgressEvent | null>(null);
  const [doneKeys, setDoneKeys] = useState<Record<string, boolean>>({});
  const [upgradeReason, setUpgradeReason] = useState<UpgradeReason | null>(null);
  const [batchPage, setBatchPage] = useState(1);

  // Selective Export modal state
  const [selectiveOpen, setSelectiveOpen] = useState(false);
  const [selectiveQuery, setSelectiveQuery] = useState('');
  const [selectivePage, setSelectivePage] = useState(1);
  const [selectedRowIds, setSelectedRowIds] = useState<Record<string, boolean>>({});

  // Publish to Cloud (QR Verification & Portal) modal state
  const [publishOpen, setPublishOpen] = useState(false);
  const [pubEventTitle, setPubEventTitle] = useState('');
  const [pubIssuerName, setPubIssuerName] = useState('');
  const [pubPortalSlug, setPubPortalSlug] = useState('');
  const [pubAllowPdf, setPubAllowPdf] = useState(true);
  const [pubRequireAccessCode, setPubRequireAccessCode] = useState(false);
  const [pubAccessCode, setPubAccessCode] = useState('');
  const [pubAccessCodeHint, setPubAccessCodeHint] = useState('');
  const [pubValidUntil, setPubValidUntil] = useState('');
  const [pubCustomDomain, setPubCustomDomain] = useState('');
  const [pubLogoDataUrl, setPubLogoDataUrl] = useState('');
  const [verifiedDomains, setVerifiedDomains] = useState<CustomDomainRecord[]>([]);
  const [myWorkspaces, setMyWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishedResult, setPublishedResult] = useState<{
    claimUrl: string;
    sampleVerifyUrl: string;
    total: number;
  } | null>(null);

  // Google Workspace modals
  const [driveArchiveOpen, setDriveArchiveOpen] = useState(false);
  const [gmailSenderOpen, setGmailSenderOpen] = useState(false);

  const cancelAllBatchesRef = useRef(false);
  const mountedRef = useRef(true);
  const publishMetaSeqRef = useRef(0);

  const dpi = template?.exportSettings.defaultDpi || 300;
  const effectiveTier = getEffectiveTier();
  const paidActive = isPaidActive();
  const paidOrAdmin = isAdmin || paidActive;
  const isInstansiOrAdmin = isAdmin || effectiveTier === 'institution';
  const bulkAllowed = isAdmin || canExportBulk();
  const singleAllowedToday = isAdmin || canDownloadSingleToday();
  const remainingFree = remainingFreeDownloadsToday();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAllBatchesRef.current = true;
    };
  }, []);

  useEffect(() => {
    setDoneKeys({});
    setBatchPage(1);
  }, [template?.id, dpi, bulkRows.length]);

  // Prune stale selectedRowIds whenever bulkRows changes
  useEffect(() => {
    const validIds = new Set(bulkRows.map((r) => r.rowId));
    setSelectedRowIds((prev) => {
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [id, checked] of Object.entries(prev)) {
        if (checked && validIds.has(id)) {
          next[id] = true;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [bulkRows]);

  const resetPublishModalState = useCallback(() => {
    publishMetaSeqRef.current += 1;
    setPublishOpen(false);
    setPublishedResult(null);
    setPubLogoDataUrl('');
    setPubAccessCode('');
    setPubAccessCodeHint('');
    setPubValidUntil('');
    setPubCustomDomain('');
    setPubPortalSlug('');
    setVerifiedDomains([]);
    setMyWorkspaces([]);
  }, []);

  const closePublishModal = useCallback(() => {
    if (publishing || submittingApproval) return;
    resetPublishModalState();
  }, [publishing, submittingApproval, resetPublishModalState]);

  const closeSelectiveModal = useCallback(() => {
    setSelectiveOpen(false);
    setSelectiveQuery('');
    setSelectivePage(1);
  }, []);

  // Auto-close protected modals if session/entitlement is revoked
  useEffect(() => {
    if (!authReady) return;
    if (publishOpen && (!paidOrAdmin || !user || !user.emailVerified)) {
      resetPublishModalState();
    }
    if (selectiveOpen && (bulkRows.length === 0 || !bulkAllowed)) {
      closeSelectiveModal();
    }
  }, [
    authReady,
    publishOpen,
    selectiveOpen,
    paidOrAdmin,
    user,
    bulkRows.length,
    bulkAllowed,
    resetPublishModalState,
    closeSelectiveModal,
  ]);

  const preflight = useMemo(() => {
    if (!template) return null;
    return runExportPreflight(template, mode, singleValues, bulkRows, bulkPhotoMap);
  }, [template, mode, singleValues, bulkRows, bulkPhotoMap]);

  const activeVarKeys = useMemo(() => {
    if (!template) return [];
    return Array.from(getActiveVariableKeys(template)).filter(
      (k) => template.variables[k]?.type !== 'image'
    );
  }, [template]);

  const nameVarKey = useMemo(
    () => activeVarKeys.find((k) => k.includes('nama')) ?? activeVarKeys[0],
    [activeVarKeys]
  );

  const batches = useMemo<BatchDescriptor[]>(() => {
    if (mode !== 'bulk' || bulkRows.length === 0) return [];
    const list: BatchDescriptor[] = [];
    for (let i = 0; i < bulkRows.length; i += MAX_BATCH_SIZE) {
      const end = Math.min(bulkRows.length, i + MAX_BATCH_SIZE);
      list.push({
        batchNumber: list.length + 1,
        startIdx: i,
        endIdx: end,
        count: end - i,
      });
    }
    return list;
  }, [mode, bulkRows.length]);

  const workspaceRecipients = useMemo<ExportRecipientInput[]>(() => {
    if (mode === 'bulk') {
      return bulkRows.map((row, idx) => ({
        rowIndex: idx,
        values: row.values,
        bulkPhotoMap,
      }));
    }
    return [
      {
        rowIndex: 0,
        values: singleValues,
        directPhotoBlobs: singlePhotoAssets,
      },
    ];
  }, [mode, bulkRows, bulkPhotoMap, singleValues, singlePhotoAssets]);

  const filteredSelectiveRows = useMemo(() => {
    const q = selectiveQuery.trim().toLowerCase();
    return bulkRows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => {
        if (!q) return true;
        return Object.values(row.values).some((v) => v.toLowerCase().includes(q));
      });
  }, [bulkRows, selectiveQuery]);

  if (!template) return null;

  const pattern = template.exportSettings.filenamePattern || 'Sertifikat_{{nama_peserta}}';
  const pxW = Math.round((template.paper.widthMm / 25.4) * dpi);
  const pxH = Math.round((template.paper.heightMm / 25.4) * dpi);
  const isTwoPage = template.pages.length > 1;

  const sampleRawValues = mode === 'bulk' ? bulkRows[0]?.values ?? {} : singleValues;
  const sampleResolved = resolveCertificateValues(template, sampleRawValues, 0);
  const sampleBase = buildRecipientBaseFilename(pattern, sampleResolved, 0);

  const savedPrintOpts: PrintProductionOptions = template.exportSettings.printOptions ?? {
    bleedMm: 0,
    cropMarks: false,
    nUp: 1,
  };
  const effectivePrintOpts: PrintProductionOptions = isInstansiOrAdmin
    ? savedPrintOpts
    : { bleedMm: 0, cropMarks: false, nUp: 1 };

  const updatePrintOption = (patch: Partial<PrintProductionOptions>) => {
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }
    if (!isInstansiOrAdmin) {
      toast('Alat Percetakan (Bleed 3 mm, Crop Marks, & N-up) khusus paket Instansi / Percetakan.', 'info');
      return;
    }
    updateExportSettings({
      printOptions: { ...savedPrintOpts, ...patch },
    });
  };

  const copyToClipboard = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMessage, 'success');
    } catch {
      toast('Gagal menyalin ke clipboard browser. Salin tautan secara manual.', 'error');
    }
  };

  const handleOpenDriveArchive = () => {
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }
    if (!user || !paidOrAdmin) {
      toast('Arsip Google Drive & tautan WhatsApp tersedia di paket Pro & Instansi.', 'info');
      onNavigate('/paket');
      return;
    }
    if (!user.emailVerified) {
      toast('Verifikasi email akun Google Anda terlebih dahulu sebelum menggunakan integrasi Google Drive.', 'error');
      return;
    }
    if (workspaceRecipients.length === 0) {
      toast('Muat minimal 1 data peserta di Tab 2 terlebih dahulu.', 'info');
      setActiveTab('data');
      return;
    }
    setDriveArchiveOpen(true);
  };

  const handleOpenGmailSender = () => {
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }
    if (!user || !isInstansiOrAdmin) {
      toast('Kirim Massal PDF via Gmail khusus paket Instansi / Percetakan.', 'info');
      onNavigate('/paket');
      return;
    }
    if (!user.emailVerified) {
      toast('Verifikasi email akun Google Anda terlebih dahulu sebelum menggunakan integrasi Gmail.', 'error');
      return;
    }
    if (workspaceRecipients.length === 0) {
      toast('Muat minimal 1 data peserta di Tab 2 terlebih dahulu.', 'info');
      setActiveTab('data');
      return;
    }
    setGmailSenderOpen(true);
  };

  const runExport = async (
    key: string,
    format: 'pdf' | 'png',
    recipients: ExportRecipientInput[],
    batchLabel?: string
  ) => {
    if (busyKey) return;
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }

    // Anti-bypass entitlement gate
    if (mode === 'bulk' || recipients.length > 1) {
      if (!bulkAllowed) {
        setUpgradeReason('bulk_locked');
        return;
      }
    } else if (!singleAllowedToday) {
      setUpgradeReason(user ? 'free_daily_limit' : 'guest_daily_limit');
      return;
    }

    setBusyKey(key);
    setProgress({
      current: 0,
      total: recipients.length * template.pages.length,
      label: 'Memuat font & aset...',
    });

    try {
      const rendered = await renderRecipientsBatch(template, recipients, dpi, (ev) => {
        if (mountedRef.current) setProgress(ev);
      });
      if (!mountedRef.current) return;
      if (rendered.length === 0) {
        throw new Error('Tidak ada halaman yang dapat dirender untuk diekspor.');
      }

      if (format === 'pdf') {
        const blob = await buildDuplexPdfBlob(template.paper, rendered, effectivePrintOpts);
        const filename =
          recipients.length === 1
            ? `${buildRecipientBaseFilename(pattern, rendered[0].resolvedValues, recipients[0].rowIndex)}.pdf`
            : `${sanitizeFilename(template.name)}_${batchLabel || 'Massal'}.pdf`;
        triggerBlobDownload(blob, filename);
        toast(`File ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
      } else {
        if (recipients.length === 1 && !isTwoPage) {
          const blob = new Blob([rendered[0].pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
          const filename = `${buildRecipientBaseFilename(
            pattern,
            rendered[0].resolvedValues,
            recipients[0].rowIndex
          )}.png`;
          triggerBlobDownload(blob, filename);
          toast(`Gambar ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
        } else {
          const zipBlob = await buildPngZipBlob(template, rendered, pattern);
          const filename =
            recipients.length === 1
              ? `${buildRecipientBaseFilename(pattern, rendered[0].resolvedValues, recipients[0].rowIndex)}_PNG.zip`
              : `${sanitizeFilename(template.name)}_${batchLabel || 'Massal'}_PNG.zip`;
          triggerBlobDownload(zipBlob, filename);
          toast(`Arsip ${filename} (${dpi} DPI) berhasil diunduh.`, 'success');
        }
      }

      if (mode === 'single') {
        incrementCountersAfterSingleDownload();
        if (!paidOrAdmin) {
          await recordSingleDownloadIfFree();
        }
      }
      // Kreditkan komisi insentif kreator (jika template berasal dari Galeri Publik Gratis & memenuhi syarat)
      if (template.sourcePublicTemplateId) {
        void claimFreeTemplateUsageAfterExport({
          template,
          callerUid: user?.uid ?? null,
          subscription,
          pricing,
        });
      }
      if (mountedRef.current) {
        setDoneKeys((d) => ({ ...d, [key]: true }));
      }
    } catch (err) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Gagal memproses ekspor', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
        setProgress(null);
      }
    }
  };

  // Sequential "Ekspor Semua Batch Sekaligus" with cancellation support
  const runAllBatchesSequentially = async (format: 'pdf' | 'png') => {
    if (busyKey || batches.length === 0) return;
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }
    if (!bulkAllowed) {
      setUpgradeReason('bulk_locked');
      return;
    }
    cancelAllBatchesRef.current = false;
    setBusyKey(`all-${format}`);
    let completedBatches = 0;

    try {
      for (const b of batches) {
        if (cancelAllBatchesRef.current || !mountedRef.current) break;

        const batchRecipients: ExportRecipientInput[] = bulkRows
          .slice(b.startIdx, b.endIdx)
          .map((row, idx) => ({
            rowIndex: b.startIdx + idx,
            values: row.values,
            bulkPhotoMap,
          }));
        const batchRangeLabel = `Batch_${b.batchNumber}_Peserta_${b.startIdx + 1}-${b.endIdx}`;

        setProgress({
          current: 0,
          total: batchRecipients.length * template.pages.length,
          label: `Batch ${b.batchNumber}/${batches.length} — Memulai...`,
        });

        const rendered = await renderRecipientsBatch(template, batchRecipients, dpi, (ev) => {
          if (mountedRef.current) {
            setProgress({
              ...ev,
              label: `Batch ${b.batchNumber}/${batches.length} · ${ev.label}`,
            });
          }
        });

        if (cancelAllBatchesRef.current || !mountedRef.current) break;
        if (rendered.length === 0) continue;

        if (format === 'pdf') {
          const blob = await buildDuplexPdfBlob(template.paper, rendered, effectivePrintOpts);
          triggerBlobDownload(blob, `${sanitizeFilename(template.name)}_${batchRangeLabel}.pdf`);
          setDoneKeys((d) => ({ ...d, [`batch-${b.batchNumber}-pdf`]: true }));
        } else {
          const zipBlob = await buildPngZipBlob(template, rendered, pattern);
          triggerBlobDownload(
            zipBlob,
            `${sanitizeFilename(template.name)}_${batchRangeLabel}_PNG.zip`
          );
          setDoneKeys((d) => ({ ...d, [`batch-${b.batchNumber}-zip`]: true }));
        }
        completedBatches += 1;

        // Jeda singkat antar-unduhan agar browser tidak memblokir unduhan beruntun
        if (!cancelAllBatchesRef.current && mountedRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }

      if (!mountedRef.current) return;
      if (completedBatches > 0 && template.sourcePublicTemplateId) {
        void claimFreeTemplateUsageAfterExport({
          template,
          callerUid: user?.uid ?? null,
          subscription,
          pricing,
        });
      }
      if (cancelAllBatchesRef.current) {
        toast(
          `Ekspor massal dihentikan (${completedBatches}/${batches.length} batch selesai diunduh).`,
          'info'
        );
      } else {
        toast(`Seluruh ${batches.length} batch (${format.toUpperCase()}) selesai diunduh.`, 'success');
      }
    } catch (err) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Gagal menyelesaikan ekspor semua batch', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
        setProgress(null);
      }
    }
  };

  const handleExportSelectedRecipients = async (format: 'pdf' | 'png') => {
    if (busyKey) return;
    if (!bulkAllowed) {
      closeSelectiveModal();
      setUpgradeReason('bulk_locked');
      return;
    }
    const picked: ExportRecipientInput[] = [];
    bulkRows.forEach((row, idx) => {
      if (selectedRowIds[row.rowId]) {
        picked.push({ rowIndex: idx, values: row.values, bulkPhotoMap });
      }
    });
    if (picked.length === 0) {
      toast('Centang minimal 1 peserta terlebih dahulu.', 'info');
      return;
    }
    closeSelectiveModal();
    await runExport(`selective-${format}`, format, picked, `Terpilih_${picked.length}_Peserta`);
  };

  const handleExportCertpack = async () => {
    if (busyKey) return;
    setBusyKey('certpack');
    try {
      await persistNow();
      const { blob, filename } = await buildCertpackBlob(template.id);
      triggerBlobDownload(blob, filename);
      toast(`Paket ${filename} berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat .certpack', 'error');
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const handleOpenPublishModal = () => {
    if (!authReady) {
      toast('Memeriksa status sesi akun...', 'info');
      return;
    }
    if (!paidOrAdmin || !user || !subscription) {
      setUpgradeReason('publish_locked');
      return;
    }
    if (!user.emailVerified) {
      toast(
        'Verifikasi email akun Google Anda terlebih dahulu sebelum menerbitkan sertifikat Cloud & QR.',
        'error'
      );
      return;
    }
    const seq = ++publishMetaSeqRef.current;
    setPublishedResult(null);
    setPubEventTitle(template.name.slice(0, 200));
    setPubIssuerName((profile?.displayName || user.displayName || 'Penyelenggara Resmi').slice(0, 160));
    setPubPortalSlug(slugifyPortalName(template.name));
    setPubAllowPdf(true);
    setPubRequireAccessCode(false);
    setPubAccessCode('');
    setPubAccessCodeHint('');
    setPubValidUntil('');
    setPubCustomDomain('');
    setPubLogoDataUrl('');
    setVerifiedDomains([]);
    setMyWorkspaces([]);

    if (isInstansiOrAdmin) {
      void listMyCustomDomains(user.uid)
        .then((list) => {
          if (mountedRef.current && seq === publishMetaSeqRef.current) {
            setVerifiedDomains(list.filter((d) => d.dnsStatus === 'verified'));
          }
        })
        .catch(() => {
          if (mountedRef.current && seq === publishMetaSeqRef.current) {
            setVerifiedDomains([]);
          }
        });
      void listMyWorkspaces(user.uid, user.email)
        .then((ws) => {
          if (mountedRef.current && seq === publishMetaSeqRef.current) {
            setMyWorkspaces(ws);
          }
        })
        .catch(() => {
          if (mountedRef.current && seq === publishMetaSeqRef.current) {
            setMyWorkspaces([]);
          }
        });
    }
    setPublishOpen(true);
  };

  const handleUploadIssuerLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_LOGO_MIME.has(file.type)) {
      toast('Logo hanya mendukung format PNG, JPG, atau WebP.', 'error');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast('Ukuran file logo maksimal 10 MB.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      toast('Gagal membaca file logo. Coba pilih file lain.', 'error');
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        toast('File gambar logo rusak atau tidak dapat diproses.', 'error');
      };
      img.onload = () => {
        const scale = Math.min(1, 240 / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          toast('Gagal memproses kanvas logo.', 'error');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let dataUrl = canvas.toDataURL('image/png');
        if (dataUrl.length > MAX_LOGO_DATA_URL_LEN) {
          dataUrl = canvas.toDataURL('image/webp', 0.85);
        }
        if (dataUrl.length > MAX_LOGO_DATA_URL_LEN) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        }
        if (dataUrl.length > MAX_LOGO_DATA_URL_LEN) {
          toast('Ukuran logo hasil kompresi terlalu besar. Gunakan gambar logo yang lebih sederhana.', 'error');
          return;
        }
        setPubLogoDataUrl(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitTeamApproval = async () => {
    if (submittingApproval || publishing) return;
    if (!user || !user.emailVerified) {
      toast('Sesi akun terverifikasi diperlukan untuk mengajukan persetujuan tim.', 'error');
      return;
    }
    if (myWorkspaces.length === 0 || !pubEventTitle.trim() || !pubIssuerName.trim()) return;
    setSubmittingApproval(true);
    try {
      const count = mode === 'bulk' && bulkRows.length > 0 ? bulkRows.length : 1;
      await submitBatchApprovalRequest({
        workspace: myWorkspaces[0],
        requesterUid: user.uid,
        requesterName: profile?.displayName || user.displayName || user.email || 'Operator',
        templateId: template.id,
        templateName: template.name,
        eventTitle: pubEventTitle,
        issuerName: pubIssuerName,
        recipientCount: count,
        validUntil: pubValidUntil || undefined,
        requireAccessCode: pubRequireAccessCode,
      });
      toast('Pengajuan persetujuan batch dikirim ke Approver Ruang Kerja Tim.', 'success');
      resetPublishModalState();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengirim pengajuan persetujuan.', 'error');
    } finally {
      if (mountedRef.current) {
        setSubmittingApproval(false);
      }
    }
  };

  const handlePublishBatch = async () => {
    if (publishing || submittingApproval) return;
    if (!user || !subscription || !paidOrAdmin) {
      setUpgradeReason('publish_locked');
      return;
    }
    if (!user.emailVerified) {
      toast('Verifikasi email akun Google Anda terlebih dahulu sebelum menerbitkan ke Cloud.', 'error');
      return;
    }
    if (!pubEventTitle.trim() || !pubIssuerName.trim()) {
      toast('Nama Kegiatan dan Nama Instansi wajib diisi.', 'error');
      return;
    }
    if (pubRequireAccessCode && pubAccessCode.trim().length < 3) {
      toast('Kode Akses Acara minimal 3 karakter saat opsi wajib diaktifkan.', 'error');
      return;
    }
    setPublishing(true);
    try {
      await persistNow();
      const sourceRows =
        mode === 'bulk' && bulkRows.length > 0
          ? bulkRows.map((r, idx) => ({ idx, values: r.values }))
          : [{ idx: 0, values: singleValues }];

      const emailKey = activeVarKeys.find((k) => k.includes('email') || k.includes('surel'));
      const nimKey = activeVarKeys.find(
        (k) => k.includes('nim') || k.includes('nis') || k.includes('nip') || k.includes('npm')
      );
      const phoneKey = activeVarKeys.find(
        (k) =>
          k.includes('wa') ||
          k.includes('whatsapp') ||
          k.includes('hp') ||
          k.includes('telp') ||
          k.includes('phone')
      );
      const serialKey = activeVarKeys.find(
        (k) => k.includes('nomor') || k.includes('serial') || k.includes('no_')
      );

      const recipients: PublishRecipientInput[] = sourceRows.map(({ idx, values }) => {
        const resolved = resolveCertificateValues(template, values, idx);
        const allEntries = Object.entries(values);
        const fallbackEmail =
          emailKey && resolved[emailKey]
            ? resolved[emailKey]
            : allEntries.find(([k]) => /email|surel/i.test(k))?.[1];
        const fallbackNim =
          nimKey && resolved[nimKey]
            ? resolved[nimKey]
            : allEntries.find(([k]) => /nim|nis|nip|npm/i.test(k))?.[1];
        const fallbackPhone =
          phoneKey && resolved[phoneKey]
            ? resolved[phoneKey]
            : allEntries.find(([k]) => /wa|whatsapp|hp|telp|phone/i.test(k))?.[1];

        return {
          recipientName:
            (nameVarKey ? resolved[nameVarKey] : '') ||
            Object.values(resolved).find((v) => v.trim().length > 0) ||
            `Peserta #${idx + 1}`,
          email: fallbackEmail,
          nim: fallbackNim,
          phone: fallbackPhone,
          serialNumber: serialKey ? resolved[serialKey] : undefined,
          resolvedValues: resolved,
        };
      });

      const res = await publishCertificateBatch({
        uid: user.uid,
        isAdmin,
        template,
        subscription,
        pricing,
        currentUsageBytes: getCloudUsageBytes(),
        eventTitle: pubEventTitle,
        issuerName: pubIssuerName,
        issuerLogoDataUrl: isInstansiOrAdmin ? pubLogoDataUrl || undefined : undefined,
        customPortalSlug: pubPortalSlug,
        allowPdfDownload: pubAllowPdf,
        requireAccessCode: pubRequireAccessCode,
        accessCode: pubRequireAccessCode ? pubAccessCode.trim() : undefined,
        accessCodeHint: pubRequireAccessCode ? pubAccessCodeHint.trim() || undefined : undefined,
        validUntil: pubValidUntil || undefined,
        customDomain: isInstansiOrAdmin ? pubCustomDomain || undefined : undefined,
        recipients,
      });

      await refreshAccount();
      if (!mountedRef.current) return;
      setPublishedResult({
        claimUrl: buildClaimUrl(res.portal.slug, res.portal.customDomain),
        sampleVerifyUrl: res.certificates[0]
          ? buildVerifyUrl(res.certificates[0].code, res.portal.customDomain)
          : '',
        total: res.certificates.length,
      });
      toast(`${res.certificates.length} sertifikat berhasil diterbitkan ke Cloud & QR aktif!`, 'success');
    } catch (err) {
      if (mountedRef.current) {
        toast(err instanceof Error ? err.message : 'Gagal menerbitkan batch ke Cloud.', 'error');
      }
    } finally {
      if (mountedRef.current) {
        setPublishing(false);
      }
    }
  };

  const selectedCount = bulkRows.filter((r) => selectedRowIds[r.rowId]).length;
  const totalPreflightWarnings =
    (preflight?.emptyCells.length ?? 0) +
    (preflight?.missingPhotos.length ?? 0) +
    (preflight?.minFontWarnings.length ?? 0);

  const totalBatchPages = Math.max(1, Math.ceil(batches.length / BATCHES_PER_PAGE));
  const safeBatchPage = Math.min(batchPage, totalBatchPages);
  const pagedBatches = batches.slice(
    (safeBatchPage - 1) * BATCHES_PER_PAGE,
    safeBatchPage * BATCHES_PER_PAGE
  );

  const totalSelectivePages = Math.max(
    1,
    Math.ceil(filteredSelectiveRows.length / SELECTIVE_PER_PAGE)
  );
  const safeSelectivePage = Math.min(selectivePage, totalSelectivePages);
  const pagedSelectiveRows = filteredSelectiveRows.slice(
    (safeSelectivePage - 1) * SELECTIVE_PER_PAGE,
    safeSelectivePage * SELECTIVE_PER_PAGE
  );

  const isRunningAllBatches = Boolean(busyKey && busyKey.startsWith('all-'));

  return (
    <div className="pb-safe min-h-0 flex-1 overflow-y-auto bg-[#F6F6F4] p-3.5 pb-10 sm:p-6 lg:p-8 dark:bg-[#0D1015]">
      <div className="mx-auto max-w-5xl space-y-5 sm:space-y-6">
        {/* Header Summary */}
        <div className="flex flex-col gap-2 border-b border-zinc-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-zinc-800">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Ekspor Resolusi Tinggi &amp; Pemeriksaan Pra-Cetak
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              100% bersih tanpa watermark. Dimensi PDF dikunci persis{' '}
              <span className="font-mono font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                {template.paper.widthMm} × {template.paper.heightMm} mm
              </span>{' '}
              untuk cetak 1:1 akurat.
            </p>
          </div>
          <div className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            Mode aktif:{' '}
            <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
              {mode === 'bulk' ? `Massal (${bulkRows.length} peserta)` : 'Satuan (1 lembar)'}
            </strong>{' '}
            · {template.pages.length} Halaman
          </div>
        </div>

        {/* Free Daily Quota Banner (Guests & Free Tier, hidden for Paid & Admin) */}
        {authReady && !paidOrAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-white px-4 py-3 text-xs dark:border-indigo-900/60 dark:bg-zinc-900">
            <div className="flex items-center gap-2.5">
              <Crown className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <div>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Sisa kuota gratis hari ini:{' '}
                  <span className="font-mono text-indigo-600 tabular-nums dark:text-indigo-400">
                    {remainingFree}/{FREE_DAILY_DOWNLOAD_LIMIT}
                  </span>{' '}
                  unduhan satuan (300 DPI)
                </span>
                <span className="ml-2 hidden text-zinc-500 sm:inline dark:text-zinc-400">
                  · Ekspor massal &amp; Verifikasi QR tersedia di paket Pro &amp; Instansi.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/paket')}
              className="h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Upgrade Paket
            </button>
          </div>
        )}

        {/* Preflight Check Summary Banner */}
        {preflight && (
          <div
            className={`rounded-xl border p-4 ${
              totalPreflightWarnings === 0
                ? 'border-emerald-200 bg-white dark:border-emerald-900/50 dark:bg-zinc-900'
                : 'border-amber-200 bg-white dark:border-amber-900/50 dark:bg-zinc-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {totalPreflightWarnings === 0 ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <div>
                  <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {totalPreflightWarnings === 0
                      ? 'Preflight Check Lolos — Siap Cetak HD'
                      : `Preflight Check Menemukan ${totalPreflightWarnings} Catatan`}
                  </h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    <span>Sel wajib kosong: {preflight.emptyCells.length}</span>
                    <span aria-hidden="true">·</span>
                    <span>Foto hilang: {preflight.missingPhotos.length}</span>
                    <span aria-hidden="true">·</span>
                    <span>Teks mentok 6 pt: {preflight.minFontWarnings.length}</span>
                  </p>
                </div>
              </div>

              {totalPreflightWarnings > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('data')}
                  className="h-8 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  Periksa di Tab 2
                </button>
              )}
            </div>

            {preflight.minFontWarnings.length > 0 && (
              <div className="mt-3 rounded-lg bg-amber-50/70 p-2.5 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>Peringatan Ukuran Teks Minimum (6 pt):</strong> Elemen{' '}
                {preflight.minFontWarnings
                  .slice(0, 3)
                  .map((w) => `"${w.elementName}" pada ${w.recipientLabel} (Hal. ${w.pageNumber})`)
                  .join(', ')}
                {preflight.minFontWarnings.length > 3
                  ? ` dan ${preflight.minFontWarnings.length - 3} lainnya`
                  : ''}{' '}
                mencapai batas terkecil Auto-Shrink. Pertimbangkan memperlebar kotak teks di Tab 1.
              </div>
            )}
          </div>
        )}

        {/* Progress Bar when Rendering */}
        {progress && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900/60 dark:bg-zinc-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                <span className="truncate">{progress.label}</span>
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono tabular-nums">
                  {progress.current} / {progress.total} halaman
                </span>
                {isRunningAllBatches && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelAllBatchesRef.current = true;
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <Square className="h-3 w-3" />
                    <span>Hentikan</span>
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                style={{
                  width: `${Math.max(4, Math.round((progress.current / Math.max(1, progress.total)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Settings Column */}
          <div className="space-y-5 lg:col-span-5">
            {/* 1. Quality Selector (150 vs 300 DPI) */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Printer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Resolusi Render (DPI)</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(
                  [
                    [150, '150 DPI', 'Standar Digital (Cepat & Ringan)'],
                    [300, '300 DPI', 'Cetak HD (Tajam untuk Percetakan)'],
                  ] as const
                ).map(([val, title, desc]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={dpi === val}
                    onClick={() => updateExportSettings({ defaultDpi: val })}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      dpi === val
                        ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
                    }`}
                  >
                    <div className="text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                      {title}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                      {desc}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                Ukuran raster output: <span className="font-mono">{pxW} × {pxH} px</span> per halaman.
              </p>
            </div>

            {/* 1B. Alat Percetakan (Instansi / Percetakan): Bleed 3mm, Crop Marks, N-up */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <Scissors className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Alat Percetakan (PDF Siap Potong)</span>
                </div>
                {authReady && !isInstansiOrAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/paket')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:underline dark:text-amber-400"
                  >
                    <Lock className="h-3 w-3" />
                    <span>Khusus Instansi</span>
                  </button>
                )}
              </div>

              <div className={`mt-3 space-y-2.5 text-xs ${!isInstansiOrAdmin ? 'opacity-60' : ''}`}>
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                  <div>
                    <div className="font-medium text-zinc-800 dark:text-zinc-200">
                      Bleed Cetak 3 mm
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Perluas tepi gambar +3 mm agar potong presisi tanpa garis putih.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={effectivePrintOpts.bleedMm === 3}
                    onChange={(e) => updatePrintOption({ bleedMm: e.target.checked ? 3 : 0 })}
                    className="h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                  <div>
                    <div className="font-medium text-zinc-800 dark:text-zinc-200">
                      Crop Marks (Tanda Potong Sudut)
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Tambahkan garis potong tipis 0,4 pt di keempat sudut trim.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={effectivePrintOpts.cropMarks}
                    onChange={(e) => updatePrintOption({ cropMarks: e.target.checked })}
                    className="h-4 w-4 shrink-0 accent-indigo-600"
                  />
                </label>

                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Imposisi Lembar Cetak (N-up)
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([1, 2, 4] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={effectivePrintOpts.nUp === n}
                        onClick={() => updatePrintOption({ nUp: n })}
                        className={`h-8 rounded-lg border font-mono text-xs font-semibold transition-colors ${
                          effectivePrintOpts.nUp === n
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {n}-up
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Filename Pattern Input */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <label
                htmlFor="export-filename-pattern"
                className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
              >
                <Braces className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Pola Nama File Otomatis</span>
              </label>
              <input
                id="export-filename-pattern"
                type="text"
                maxLength={160}
                value={pattern}
                onChange={(e) => updateExportSettings({ filenamePattern: e.target.value })}
                placeholder="Sertifikat_{{nama_peserta}}"
                className="mt-2.5 h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
              {activeVarKeys.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {activeVarKeys.slice(0, 6).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        updateExportSettings({
                          filenamePattern: `${pattern}_{{${k}}}`.slice(0, 160),
                        })
                      }
                      className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 hover:border-indigo-500 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      +{`{{${k}}}`}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3 rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-600 dark:bg-zinc-950 dark:text-zinc-400">
                <div className="break-all">
                  Contoh PDF:{' '}
                  <span className="font-mono font-medium text-zinc-900 dark:text-zinc-200">
                    {sampleBase}.pdf
                  </span>
                </div>
                <div className="mt-0.5 break-all">
                  Contoh PNG:{' '}
                  <span className="font-mono font-medium text-zinc-900 dark:text-zinc-200">
                    {isTwoPage ? `${sampleBase}_Halaman1.png` : `${sampleBase}.png`}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Publish to Cloud & QR Verification */}
            <div className="rounded-xl border border-indigo-200 bg-white p-4 dark:border-indigo-900/60 dark:bg-zinc-900">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Terbitkan ke Cloud &amp; Verifikasi QR</span>
                </h3>
                {authReady && !paidOrAdmin && <Lock className="h-3.5 w-3.5 text-zinc-400" />}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Terbitkan kode verifikasi resmi <code className="font-mono">MCC-YYYY-...</code> dan
                Portal Peserta agar penerima dapat mengecek keaslian &amp; mengunduh PDF 300 DPI
                secara mandiri.
              </p>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={handleOpenPublishModal}
                className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
              >
                <QrCode className="h-4 w-4" />
                <span>
                  {paidOrAdmin ? 'Terbitkan & Buat Portal Peserta' : 'Buka dengan Pro / Instansi'}
                </span>
              </button>
            </div>

            {/* 3B. Distribusi Google Workspace (Drive & Gmail) */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <HardDriveUpload className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Distribusi Google Workspace</span>
                </h3>
                <span className="text-[11px] font-medium text-zinc-500">Drive &amp; Gmail</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Arsipkan sertifikat PDF langsung ke folder Google Drive Anda beserta tautan siap
                WhatsApp, atau kirim lampiran PDF massal via Gmail.
              </p>

              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={handleOpenDriveArchive}
                  className="inline-flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/80 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                >
                  <span className="inline-flex items-center gap-2">
                    <HardDriveUpload className="h-3.5 w-3.5 shrink-0" />
                    <span>Arsip Google Drive &amp; Link WA</span>
                  </span>
                  {authReady && !paidOrAdmin && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                      <Lock className="h-3 w-3" />
                      Pro+
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={handleOpenGmailSender}
                  className="inline-flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
                >
                  <span className="inline-flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span>Kirim Massal PDF via Gmail</span>
                  </span>
                  {authReady && !isInstansiOrAdmin && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                      <Lock className="h-3 w-3" />
                      Instansi
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* 4. Backup / Share .certpack */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Bagikan / Cadangkan Template (.certpack)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Mengemas JSON desain, gambar background, font kustom terpakai, dan nilai variabel
                Global ke 1 arsip portabel. Data peserta tetap dikosongkan demi privasi.
              </p>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={handleExportCertpack}
                className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <PackageOpen className="h-4 w-4" />
                <span>Unduh Paket .certpack</span>
              </button>
            </div>
          </div>

          {/* Right Action Column: Single Export OR Batch List + Selective + Run All */}
          <div className="lg:col-span-7">
            {mode === 'single' ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Unduh Sertifikat Satuan
                </h2>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {isTwoPage
                    ? 'PDF berisi Halaman 1 (Depan) & Halaman 2 (Belakang) siap cetak duplex. PNG dibungkus dalam .zip.'
                    : 'Unduh langsung dalam format PDF cetak akurat atau gambar PNG resolusi tinggi.'}{' '}
                  Variabel Nomor Otomatis (Counter) akan bertambah +1 setelah unduhan berhasil.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() =>
                      runExport('single-pdf', 'pdf', [
                        {
                          rowIndex: 0,
                          values: singleValues,
                          directPhotoBlobs: singlePhotoAssets,
                        },
                      ])
                    }
                    className="flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <FileDown className="h-4 w-4" />
                    <span>Unduh PDF ({dpi} DPI)</span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() =>
                      runExport('single-png', 'png', [
                        {
                          rowIndex: 0,
                          values: singleValues,
                          directPhotoBlobs: singlePhotoAssets,
                        },
                      ])
                    }
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 text-sm font-semibold text-zinc-900 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <FileArchive className="h-4 w-4" />
                    <span>{isTwoPage ? 'Unduh PNG (.zip)' : 'Unduh PNG'}</span>
                  </button>
                </div>
              </div>
            ) : bulkRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-14 text-center dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Belum Ada Data Excel Massal
                </h2>
                <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                  Unggah file Excel pada Tab 2 terlebih dahulu untuk memecah dan mengekspor daftar
                  peserta per batch.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('data')}
                  className="mt-4 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Kembali ke Tab 2: Isi Data
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-zinc-800">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                      Antrean Ekspor Massal ({bulkRows.length} Peserta → {batches.length} Batch)
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      Otomatis dipecah maks. {MAX_BATCH_SIZE} peserta per batch agar stabil di HP.
                      PDF disusun duplex (Hal 1 A → Hal 2 A → Hal 1 B → Hal 2 B).
                    </p>
                  </div>

                  {/* Selective Reprint Button */}
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => {
                      if (!authReady) {
                        toast('Memeriksa status sesi akun...', 'info');
                        return;
                      }
                      if (!bulkAllowed) {
                        setUpgradeReason('bulk_locked');
                        return;
                      }
                      setSelectiveQuery('');
                      setSelectivePage(1);
                      setSelectiveOpen(true);
                    }}
                    className="inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-45 whitespace-nowrap sm:w-auto dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    {bulkAllowed ? (
                      <ListChecks className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-amber-600" />
                    )}
                    <span>Pilih Peserta Tertentu</span>
                  </button>
                </div>

                {authReady && !bulkAllowed && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="flex items-start gap-2">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        <strong>Ekspor Massal Terkunci:</strong> Akun Tamu &amp; Gratis hanya dapat
                        mengunduh satuan (maks. {FREE_DAILY_DOWNLOAD_LIMIT}/hari). Aktifkan paket
                        Pro atau Instansi untuk mengunduh seluruh {bulkRows.length} peserta ini
                        sekaligus.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/paket')}
                      className="h-8 shrink-0 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Buka Ekspor Massal
                    </button>
                  </div>
                )}

                {/* Sequential Run All Batches */}
                {batches.length > 1 && (
                  <div className="mt-4 flex flex-col gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-950/60">
                    <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                      <Layers className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <span className="tabular-nums">
                        Unduh seluruh {batches.length} batch secara berurutan:
                      </span>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => runAllBatchesSequentially('pdf')}
                        className="h-9 rounded-md bg-zinc-900 px-3 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-45 whitespace-nowrap sm:h-8 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        Semua Batch PDF
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => runAllBatchesSequentially('png')}
                        className="h-9 rounded-md border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-45 whitespace-nowrap sm:h-8 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                      >
                        Semua Batch PNG
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                  {pagedBatches.map((b) => {
                    const pdfKey = `batch-${b.batchNumber}-pdf`;
                    const zipKey = `batch-${b.batchNumber}-zip`;
                    const batchRecipients: ExportRecipientInput[] = bulkRows
                      .slice(b.startIdx, b.endIdx)
                      .map((row, idx) => ({
                        rowIndex: b.startIdx + idx,
                        values: row.values,
                        bulkPhotoMap,
                      }));
                    const batchRangeLabel = `Batch_${b.batchNumber}_Peserta_${b.startIdx + 1}-${b.endIdx}`;

                    return (
                      <div
                        key={b.batchNumber}
                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 tabular-nums dark:text-zinc-100">
                            <span>
                              Batch {b.batchNumber} · Peserta {b.startIdx + 1}–{b.endIdx}
                            </span>
                            {(doneKeys[pdfKey] || doneKeys[zipKey]) && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Diunduh
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                            {b.count} peserta × {template.pages.length} halaman ={' '}
                            {b.count * template.pages.length} lembar cetak
                          </div>
                        </div>

                        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              runExport(pdfKey, 'pdf', batchRecipients, batchRangeLabel)
                            }
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-45 whitespace-nowrap"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            <span>PDF Duplex</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              runExport(zipKey, 'png', batchRecipients, batchRangeLabel)
                            }
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-45 whitespace-nowrap dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            <FileArchive className="h-3.5 w-3.5" />
                            <span>PNG .zip</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {totalBatchPages > 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 text-xs text-zinc-500 tabular-nums dark:border-zinc-800">
                    <span>
                      Halaman {safeBatchPage} dari {totalBatchPages} ({batches.length} batch)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeBatchPage <= 1}
                        onClick={() => setBatchPage((p) => Math.max(1, p - 1))}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>Sebelumnya</span>
                      </button>
                      <button
                        type="button"
                        disabled={safeBatchPage >= totalBatchPages}
                        onClick={() => setBatchPage((p) => Math.min(totalBatchPages, p + 1))}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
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
        </div>
      </div>

      {/* Modal Selective Participant Export (Cetak Ulang Peserta Tertentu) */}
      <Modal
        open={selectiveOpen}
        onClose={closeSelectiveModal}
        title="Ekspor Peserta Tertentu (Selective Reprint)"
        subtitle="Centang peserta yang ingin dicetak ulang saja tanpa mengunduh seluruh batch."
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={closeSelectiveModal}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={selectedCount === 0 || Boolean(busyKey)}
              onClick={() => void handleExportSelectedRecipients('png')}
              className="h-9 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-semibold text-zinc-800 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              PNG .zip ({selectedCount})
            </button>
            <button
              type="button"
              disabled={selectedCount === 0 || Boolean(busyKey)}
              onClick={() => void handleExportSelectedRecipients('pdf')}
              className="h-9 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              PDF Duplex ({selectedCount})
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                aria-label="Cari nama atau data peserta"
                value={selectiveQuery}
                onChange={(e) => {
                  setSelectiveQuery(e.target.value);
                  setSelectivePage(1);
                }}
                placeholder="Cari nama atau data peserta..."
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white pr-3 pl-8 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
            <button
              type="button"
              disabled={filteredSelectiveRows.length === 0}
              onClick={() => {
                setSelectedRowIds((prev) => {
                  const next = { ...prev };
                  filteredSelectiveRows.forEach(({ row }) => {
                    next[row.rowId] = true;
                  });
                  return next;
                });
              }}
              className="h-9 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
            >
              Pilih Hasil
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => setSelectedRowIds({})}
              className="h-9 rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
            >
              Reset
            </button>
          </div>

          {filteredSelectiveRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-200 px-4 py-8 text-center text-xs dark:border-zinc-800">
              <p className="text-zinc-500 dark:text-zinc-400">
                Tidak ada peserta yang cocok dengan &ldquo;{selectiveQuery.trim()}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectiveQuery('');
                  setSelectivePage(1);
                }}
                className="mt-2.5 h-8 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200"
              >
                Reset Pencarian
              </button>
            </div>
          ) : (
            <div className="max-h-72 divide-y divide-zinc-200 overflow-y-auto rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {pagedSelectiveRows.map(({ row, idx }) => {
                const label =
                  (nameVarKey ? row.values[nameVarKey] : '') || `Peserta #${idx + 1}`;
                const checked = Boolean(selectedRowIds[row.rowId]);
                return (
                  <label
                    key={row.rowId}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedRowIds((prev) => ({ ...prev, [row.rowId]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="w-8 font-mono text-[11px] tabular-nums text-zinc-400">
                      #{idx + 1}
                    </span>
                    <span className="flex-1 truncate font-medium text-zinc-900 dark:text-zinc-100">
                      {label}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {totalSelectivePages > 1 && (
            <div className="flex items-center justify-between text-xs text-zinc-500 tabular-nums">
              <span>
                Halaman {safeSelectivePage} dari {totalSelectivePages} (
                {filteredSelectiveRows.length} peserta)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeSelectivePage <= 1}
                  onClick={() => setSelectivePage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={safeSelectivePage >= totalSelectivePages}
                  onClick={() => setSelectivePage((p) => Math.min(totalSelectivePages, p + 1))}
                  className="inline-flex h-7 items-center gap-1 rounded border border-zinc-200 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Terbitkan ke Cloud & Aktifkan Verifikasi QR */}
      <Modal
        open={publishOpen}
        onClose={closePublishModal}
        disableClose={publishing || submittingApproval}
        title="Terbitkan ke Cloud & Aktifkan Verifikasi QR"
        subtitle={
          mode === 'bulk' && bulkRows.length > 0
            ? `Menerbitkan ${bulkRows.length} peserta ke database verifikasi myCertiCraft & Portal Peserta.`
            : 'Menerbitkan 1 sertifikat satuan ke database verifikasi myCertiCraft & Portal Peserta.'
        }
        maxWidthClass="max-w-lg"
        footer={
          publishedResult ? (
            <>
              <button
                type="button"
                onClick={closePublishModal}
                className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium dark:border-zinc-700"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  resetPublishModalState();
                  onNavigate('/riwayat');
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Buka Riwayat Terbit</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={publishing || submittingApproval}
                onClick={closePublishModal}
                className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium disabled:opacity-50 dark:border-zinc-700"
              >
                Batal
              </button>
              {isInstansiOrAdmin && myWorkspaces.length > 0 && (
                <button
                  type="button"
                  disabled={
                    submittingApproval ||
                    publishing ||
                    !pubEventTitle.trim() ||
                    !pubIssuerName.trim()
                  }
                  onClick={() => void handleSubmitTeamApproval()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                >
                  {submittingApproval && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Ajukan Persetujuan Tim</span>
                </button>
              )}
              <button
                type="button"
                disabled={
                  publishing ||
                  submittingApproval ||
                  !pubEventTitle.trim() ||
                  !pubIssuerName.trim()
                }
                onClick={() => void handlePublishBatch()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {publishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{publishing ? 'Menerbitkan...' : 'Terbitkan Sekarang'}</span>
              </button>
            </>
          )
        }
      >
        {publishedResult ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
              <strong>Berhasil!</strong> {publishedResult.total} sertifikat kini aktif dan dapat
              diverifikasi secara online.
            </div>
            <div>
              <label
                htmlFor="pub-result-claim-url"
                className="block font-semibold text-zinc-700 dark:text-zinc-300"
              >
                Tautan Portal Klaim Mandiri (/klaim/...)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="pub-result-claim-url"
                  type="text"
                  readOnly
                  value={publishedResult.claimUrl}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                />
                <button
                  type="button"
                  onClick={() =>
                    void copyToClipboard(
                      publishedResult.claimUrl,
                      'Tautan portal klaim disalin.'
                    )
                  }
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 font-semibold hover:bg-zinc-50 dark:border-zinc-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin</span>
                </button>
              </div>
            </div>
            {publishedResult.sampleVerifyUrl && (
              <div>
                <label
                  htmlFor="pub-result-verify-url"
                  className="block font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Contoh Tautan Verifikasi QR (Peserta #1)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="pub-result-verify-url"
                    type="text"
                    readOnly
                    value={publishedResult.sampleVerifyUrl}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void copyToClipboard(
                        publishedResult.sampleVerifyUrl,
                        'Tautan verifikasi disalin.'
                      )
                    }
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 font-semibold hover:bg-zinc-50 dark:border-zinc-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3.5 text-xs">
            <label className="block space-y-1">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Nama Kegiatan / Judul Sertifikat
              </span>
              <input
                type="text"
                maxLength={200}
                value={pubEventTitle}
                onChange={(e) => setPubEventTitle(e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Nama Instansi / Penerbit Resmi
              </span>
              <input
                type="text"
                maxLength={160}
                value={pubIssuerName}
                onChange={(e) => setPubIssuerName(e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Slug URL Portal (/klaim/...)
                </span>
                <input
                  type="text"
                  maxLength={64}
                  value={pubPortalSlug}
                  onChange={(e) => setPubPortalSlug(e.target.value.toLowerCase())}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Masa Berlaku Hingga (Opsional)
                </span>
                <input
                  type="date"
                  value={pubValidUntil}
                  onChange={(e) => setPubValidUntil(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>
            </div>

            {isInstansiOrAdmin && verifiedDomains.length > 0 && (
              <label className="block space-y-1">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Domain Verifikasi Kustom (Instansi)
                </span>
                <select
                  value={pubCustomDomain}
                  onChange={(e) => setPubCustomDomain(e.target.value)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="">Domain Default (myCertiCraft)</option>
                  {verifiedDomains.map((d) => (
                    <option key={d.id} value={d.hostname}>
                      https://{d.hostname} (Terverifikasi)
                    </option>
                  ))}
                </select>
              </label>
            )}

            {isInstansiOrAdmin && (
              <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">Branding Logo Instansi (Eksklusif Instansi)</div>
                    <div className="text-[11px] text-zinc-500">
                      Ditampilkan di header halaman Verifikasi &amp; Portal Peserta (maks. 10 MB).
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {pubLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPubLogoDataUrl('')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-[11px] font-semibold hover:bg-zinc-50 dark:border-zinc-700">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{pubLogoDataUrl ? 'Ganti Logo' : 'Unggah Logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadIssuerLogo}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                {pubLogoDataUrl && (
                  <img
                    src={pubLogoDataUrl}
                    alt="Preview Logo Instansi"
                    className="mt-2 h-10 rounded border border-zinc-200 bg-white object-contain p-1"
                  />
                )}
              </div>
            )}

            <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <div className="font-semibold">Wajibkan Kode Akses Acara</div>
                  <div className="text-[11px] text-zinc-500">
                    Jika aktif, peserta wajib memasukkan Kode Akses selain Email/NIM/ID di Portal
                    Klaim.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={pubRequireAccessCode}
                  onChange={(e) => setPubRequireAccessCode(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-indigo-600"
                />
              </label>
              {pubRequireAccessCode && (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    maxLength={40}
                    value={pubAccessCode}
                    onChange={(e) => setPubAccessCode(e.target.value)}
                    placeholder="Kode Akses (mis. SEMNAS2026)"
                    className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <input
                    type="text"
                    maxLength={160}
                    value={pubAccessCodeHint}
                    onChange={(e) => setPubAccessCodeHint(e.target.value)}
                    placeholder="Petunjuk opsional (mis. di grup WA)"
                    className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
              <div>
                <div className="font-semibold">Izinkan Peserta Mengunduh PDF 300 DPI</div>
                <div className="text-[11px] text-zinc-500">
                  Snapshot desain disimpan ringan di portal agar peserta bisa unduh mandiri.
                </div>
              </div>
              <input
                type="checkbox"
                checked={pubAllowPdf}
                onChange={(e) => setPubAllowPdf(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-indigo-600"
              />
            </label>
          </div>
        )}
      </Modal>

      <GoogleDriveArchiveModal
        open={driveArchiveOpen}
        onClose={() => setDriveArchiveOpen(false)}
        template={template}
        recipients={workspaceRecipients}
        dpi={dpi}
        filenamePattern={pattern}
        printOptions={effectivePrintOpts}
      />

      <GmailBulkSenderModal
        open={gmailSenderOpen}
        onClose={() => setGmailSenderOpen(false)}
        template={template}
        recipients={workspaceRecipients}
        dpi={dpi}
        filenamePattern={pattern}
        printOptions={effectivePrintOpts}
      />

      <QuotaUpgradeModal
        reason={upgradeReason}
        onClose={() => setUpgradeReason(null)}
        onNavigatePricing={() => onNavigate('/paket')}
      />
    </div>
  );
}
