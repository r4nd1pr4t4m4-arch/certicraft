import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  Eye,
  SlidersHorizontal,
  Calculator,
  History,
  FileDown,
  Copy,
  MessageCircle,
  Save,
  ChevronDown,
  ChevronUp,
  Plus,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  X,
  Scissors,
  Wrench,
  BookOpen,
  Users,
  BarChart3,
  Lock,
  Unlock,
  Printer,
  ClipboardList,
  Sparkles,
  CopyCheck,
  Split,
  Zap,
  Crown,
  Settings2,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import { formatIdr, getAiPrintQuotaStatus } from '@/src/lib/cloud/pricing-engine';
import {
  applyAllAiSuggestions,
  applyAllColorSuggestions,
  applyBlankPageExclusions,
  applyPrintRecommendation,
  applySpkOperatorNote,
  fetchPrintAiQuota,
  requestPrintAiAnalysis,
  revertAiChanges,
  toggleColorSuggestionForPage,
  type ServerAiPrintQuota,
} from '@/src/lib/print-calculator/ai-analysis-service';
import { formatBytes } from '@/src/lib/storage';
import { triggerBlobDownload } from '@/src/lib/export/filename';
import { createId } from '@/src/lib/utils/id';
import {
  analyzeDocumentFile,
  isOfficeDriveFile,
  type AnalysisProgress,
} from '@/src/lib/print-calculator/analyzer';
import { calculateCartPricing } from '@/src/lib/print-calculator/pricing-engine';
import {
  buildSplitPdfFilename,
  splitPdfByPages,
} from '@/src/lib/print-calculator/pdf-splitter';
import { createDefaultShopConfig } from '@/src/lib/print-calculator/starters';
import {
  buildQuoteRecordFromCart,
  deletePrintCustomer,
  deletePrintPriceProfile,
  deletePrintQuote,
  getPrintOfficeConversionUsage,
  getPrintShopConfig,
  listPrintCustomers,
  listPrintPriceProfiles,
  listPrintQuotes,
  recordPrintOfficeConversionUsage,
  savePrintCustomer,
  savePrintPriceProfile,
  savePrintQuote,
  savePrintShopConfig,
  setDefaultPrintPriceProfile,
  updatePrintQuotePayment,
  updatePrintQuoteStatus,
  upsertCustomerFromQuote,
} from '@/src/lib/print-calculator/firestore-service';
import {
  computeOfficeConversionQuotaStatus,
  resolvePrintCalculatorEntitlements,
  type PrintConversionUsageRecord,
  type PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';
import {
  buildWhatsAppDirectUrl,
  formatWhatsAppQuoteSummary,
  generateQuotePdfBlob,
  generateSpkPdfBlob,
} from '@/src/lib/print-calculator/quote-export';
import { matchProfilePaperTypeId } from '@/src/lib/print-calculator/docx-ooxml';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
  getWorkspaceAuthSnapshot,
  subscribeWorkspaceAuth,
  WorkspaceAuthError,
} from '@/src/lib/workspace/google-workspace-auth';
import { deleteDriveTempFiles } from '@/src/lib/workspace/workspace-api';
import {
  CUSTOMER_TYPE_META,
  type CartFileItem,
  type CartOrderExtra,
  type ColorTier,
  type CustomerType,
  type ManualDiscountType,
  type NupLayoutId,
  type OrderModifiersInput,
  type PaymentMethod,
  type PaymentStatus,
  type PrintCustomer,
  type PrintPackagePreset,
  type PrintPriceProfile,
  type PrintQualityId,
  type PrintQuoteRecord,
  type PrintQuoteStatus,
  type PrintShopConfig,
  type PrintSideMode,
  type PrintUiMode,
  type PrintUiModeConfig,
} from '@/src/lib/print-calculator/types';
import {
  FULL_UI_VISIBILITY,
  PRINT_UI_MODE_LABELS,
  resolveEffectivePrintUiMode,
  sanitizeUiModeConfig,
} from '@/src/lib/print-calculator/ui-mode';
import { PageInspectorModal } from './PageInspectorModal';
import { PriceListSettingsTab } from './PriceListSettingsTab';
import { QuoteHistoryTab } from './QuoteHistoryTab';
import { CustomersTab } from './CustomersTab';
import { OwnerAnalyticsTab } from './OwnerAnalyticsTab';
import { OwnerPinModal, type OwnerPinModalMode } from './OwnerPinModal';
import { ThermalReceiptModal } from './ThermalReceiptModal';
import { PrintFeatureUpgradeModal } from './PrintFeatureUpgradeModal';
import { PrintUiModeCustomModal } from './PrintUiModeCustomModal';
import { AiAnalysisPanel } from './AiAnalysisPanel';
import {
  buildPrintCalculatorRoute,
  type AppNavigate,
  type PrintSettingsSection,
  type PrintWorkbenchTab,
} from '@/src/lib/routing/app-routes';

interface PrintCalculatorPageProps {
  routeTab: PrintWorkbenchTab;
  routeSettingsSection: PrintSettingsSection;
  onNavigate: AppNavigate;
}

export function PrintCalculatorPage({
  routeTab,
  routeSettingsSection,
  onNavigate,
}: PrintCalculatorPageProps) {
  const { user, subscription, pricing, isAdmin, getEffectiveTier, refreshAccount } =
    useAccountStore();
  const { toast } = useUiStore();

  const effectiveTier = getEffectiveTier();
  const entitlements = useMemo(
    () => resolvePrintCalculatorEntitlements(effectiveTier, isAdmin),
    [effectiveTier, isAdmin]
  );

  // Server-synced AI Document Analysis quota & active analysis state
  const [aiQuotaOverride, setAiQuotaOverride] = useState<ServerAiPrintQuota | null>(null);
  const [analyzingAiFileId, setAnalyzingAiFileId] = useState<string | null>(null);
  const [aiQuotaExhaustedModalOpen, setAiQuotaExhaustedModalOpen] = useState(false);

  const localAiQuota = useMemo(
    () => getAiPrintQuotaStatus(subscription, pricing, isAdmin),
    [subscription, pricing, isAdmin]
  );

  const aiQuota = useMemo(() => {
    if (aiQuotaOverride) return aiQuotaOverride;
    return {
      tier: localAiQuota.tier,
      isEligible: localAiQuota.isEligible,
      dateKey: localAiQuota.dateKey,
      periodKey: localAiQuota.periodKey,
      dailyLimit: localAiQuota.dailyLimit,
      dailyUsed: localAiQuota.dailyUsed,
      dailyRemaining: localAiQuota.dailyRemaining,
      monthlyLimit: localAiQuota.monthlyLimit,
      monthlyUsed: localAiQuota.monthlyUsed,
      monthlyRemaining: localAiQuota.monthlyRemaining,
      addonBalance: localAiQuota.addonBalance,
      addonMaxCap: localAiQuota.addonMaxCap,
      maxPurchasableAddon: localAiQuota.maxPurchasableAddon,
      canUseIncluded: localAiQuota.canUseIncluded,
      canUseAddon: localAiQuota.canUseAddon,
      canUseNow: localAiQuota.canUseNow,
      nextSource: localAiQuota.nextSource,
    };
  }, [aiQuotaOverride, localAiQuota]);

  useEffect(() => {
    let cancelled = false;
    if (!user || !entitlements.canUseAiDocumentAnalysis) {
      setAiQuotaOverride(null);
      return;
    }
    void user
      .getIdToken()
      .then((token) => fetchPrintAiQuota(token))
      .then((res) => {
        if (!cancelled && res.ok && res.quota) {
          setAiQuotaOverride(res.quota);
        }
      })
      .catch(() => {
        // Fallback smoothly to local Firestore snapshot quota
      });
    return () => {
      cancelled = true;
    };
  }, [user, entitlements.canUseAiDocumentAnalysis, subscription?.updatedAt]);

  // Feature Upgrade Preview Modal state
  const [upgradeFeatureKey, setUpgradeFeatureKey] = useState<PrintFeatureKey | null>(null);
  const [upgradeContextDetail, setUpgradeContextDetail] = useState<string | null>(null);

  const openUpgradeModal = useCallback((key: PrintFeatureKey, detail?: string) => {
    setUpgradeFeatureKey(key);
    setUpgradeContextDetail(detail ?? null);
  }, []);

  const activeTab: PrintWorkbenchTab = routeTab;
  const setActiveTab = useCallback(
    (
      nextTab: PrintWorkbenchTab,
      options?: {
        settingsSection?: PrintSettingsSection;
        replace?: boolean;
        preserveScroll?: boolean;
      }
    ) => {
      const targetSection: PrintSettingsSection =
        nextTab === 'pricing'
          ? options?.settingsSection ?? (routeTab === 'pricing' ? routeSettingsSection : 'general')
          : 'general';
      onNavigate(buildPrintCalculatorRoute(nextTab, targetSection), {
        replace: options?.replace,
        preserveScroll: options?.preserveScroll ?? true,
      });
    },
    [onNavigate, routeTab, routeSettingsSection]
  );

  const handleSelectSettingsSection = useCallback(
    (nextSection: PrintSettingsSection, options?: { replace?: boolean }) => {
      onNavigate(buildPrintCalculatorRoute('pricing', nextSection), {
        replace: options?.replace,
        preserveScroll: true,
      });
    },
    [onNavigate]
  );

  const [profiles, setProfiles] = useState<PrintPriceProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [loadingProfiles, setLoadingProfiles] = useState(true);

  const [quotes, setQuotes] = useState<PrintQuoteRecord[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(true);

  const [shopConfig, setShopConfig] = useState<PrintShopConfig | null>(null);
  const [customers, setCustomers] = useState<PrintCustomer[]>([]);
  const [officeUsage, setOfficeUsage] = useState<PrintConversionUsageRecord | null>(null);

  // Owner Mode PIN protection (unlocked in session RAM only)
  const [ownerUnlocked, setOwnerUnlocked] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<OwnerPinModalMode>('unlock');

  // Adaptive UI Display Mode (Sederhana / Lengkap / Kustom)
  const [customUiModalOpen, setCustomUiModalOpen] = useState(false);
  const [savingUiMode, setSavingUiMode] = useState(false);
  const pendingUiModeActionRef = useRef<(() => void) | null>(null);

  // Thermal Receipt preview/print modal
  const [thermalModalQuote, setThermalModalQuote] = useState<PrintQuoteRecord | null>(null);

  // Active Cart State (client memory only — customer files never leave browser)
  const [cartFiles, setCartFiles] = useState<CartFileItem[]>([]);
  const [orderExtras, setOrderExtras] = useState<CartOrderExtra[]>([]);
  const [expandedServicesMap, setExpandedServicesMap] = useState<Record<string, boolean>>({});
  const [inspectFileId, setInspectFileId] = useState<string | null>(null);
  const [splittingKey, setSplittingKey] = useState<string | null>(null);

  // Customer & Order Form
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('umum');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState('');

  // Order Modifiers (Express, Manual Cashier Discount, PPN)
  const [expressEnabled, setExpressEnabled] = useState(false);
  const [manualDiscountType, setManualDiscountType] = useState<ManualDiscountType>('none');
  const [manualDiscountValue, setManualDiscountValue] = useState('');
  const [manualDiscountNote, setManualDiscountNote] = useState('');
  const [ppnEnabled, setPpnEnabled] = useState(false);

  // Payment Tracking & Schedule
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [dpAmountInput, setDpAmountInput] = useState('');
  const [estimatedFinishInput, setEstimatedFinishInput] = useState('');

  // Custom Order Extra inline form
  const [customExtraLabel, setCustomExtraLabel] = useState('');
  const [customExtraPrice, setCustomExtraPrice] = useState('');

  // Upload & analysis state
  const [isDragging, setIsDragging] = useState(false);
  const [analyzingFileName, setAnalyzingFileName] = useState<string | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Google Drive DOCX / PPTX -> PDF conversion state (RAM only)
  const [workspaceAuth, setWorkspaceAuth] = useState(() => getWorkspaceAuthSnapshot());
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [docxErrorBanner, setDocxErrorBanner] = useState<{
    kind: 'auth_required' | 'offline_or_api';
    message: string;
  } | null>(null);
  const [pendingDocxFiles, setPendingDocxFiles] = useState<File[]>([]);
  const [sessionTempDriveFiles, setSessionTempDriveFiles] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleaningDriveFiles, setCleaningDriveFiles] = useState(false);

  // Action busy states
  const [savingQuote, setSavingQuote] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingSpk, setExportingSpk] = useState(false);

  useEffect(() => {
    return subscribeWorkspaceAuth(() => {
      setWorkspaceAuth(getWorkspaceAuthSnapshot());
    });
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0] ?? null,
    [profiles, activeProfileId]
  );

  // Load profiles, quotes, shopConfig, customers, and office conversion quota from Firestore
  const loadCloudData = useCallback(async () => {
    if (!user?.uid) return;
    setLoadingProfiles(true);
    setLoadingQuotes(true);
    try {
      const [
        loadedProfiles,
        loadedQuotes,
        loadedShopConfig,
        loadedCustomers,
        loadedOfficeUsage,
      ] = await Promise.all([
        listPrintPriceProfiles(user.uid, entitlements.maxPriceProfiles),
        listPrintQuotes(user.uid),
        getPrintShopConfig(user.uid),
        listPrintCustomers(user.uid),
        getPrintOfficeConversionUsage(user.uid),
      ]);
      setProfiles(loadedProfiles);
      setActiveProfileId((prev) => {
        if (prev && loadedProfiles.some((p) => p.id === prev)) return prev;
        const def = loadedProfiles.find((p) => p.isDefault) ?? loadedProfiles[0];
        return def?.id ?? '';
      });
      setQuotes(loadedQuotes);
      setShopConfig(loadedShopConfig);
      setCustomers(loadedCustomers);
      setOfficeUsage(loadedOfficeUsage);
    } catch (err) {
      toast(
        err instanceof Error
          ? 'Gagal memuat data percetakan dari Cloud. Coba muat ulang.'
          : 'Gagal memuat data Cloud.',
        'error'
      );
    } finally {
      setLoadingProfiles(false);
      setLoadingQuotes(false);
    }
  }, [user?.uid, entitlements.maxPriceProfiles, toast]);

  useEffect(() => {
    void loadCloudData();
  }, [loadCloudData]);

  // Keep locked toggles safely reset if subscription downgrades during session
  useEffect(() => {
    if (!entitlements.canUseExpressFee && expressEnabled) setExpressEnabled(false);
    if (!entitlements.canUsePpnTax && ppnEnabled) setPpnEnabled(false);
    if (!entitlements.canTrackPayment && paymentStatus !== 'unpaid') {
      setPaymentStatus('unpaid');
      setDpAmountInput('');
    }
    if (!entitlements.canUseOwnerPinAndHpp && ownerUnlocked) {
      setOwnerUnlocked(false);
    }
  }, [
    entitlements.canUseExpressFee,
    entitlements.canUsePpnTax,
    entitlements.canTrackPayment,
    entitlements.canUseOwnerPinAndHpp,
    expressEnabled,
    ppnEnabled,
    paymentStatus,
    ownerUnlocked,
  ]);

  const officeQuota = useMemo(
    () => computeOfficeConversionQuotaStatus(officeUsage, entitlements),
    [officeUsage, entitlements]
  );

  const quoteExportTierOptions = useMemo(
    () => ({
      allowShopBranding: entitlements.canUseShopBranding,
      allowPaymentDetails: entitlements.canTrackPayment,
      showFreeWatermark: !entitlements.canUseShopBranding,
    }),
    [entitlements.canUseShopBranding, entitlements.canTrackPayment]
  );

  // Also react to subscription updates cleanly
  void subscription;

  const effectiveShopConfig = useMemo(
    () => shopConfig ?? (user?.uid ? createDefaultShopConfig(user.uid) : null),
    [shopConfig, user?.uid]
  );

  const resolvedUiMode = useMemo(
    () => resolveEffectivePrintUiMode(effectiveShopConfig?.uiModeConfig, entitlements),
    [effectiveShopConfig?.uiModeConfig, entitlements]
  );
  const uiVisibility = resolvedUiMode.visibility;

  // Auto-fallback to Calculator tab if the active tab is hidden by current UI mode (uses replaceState to keep Back clean)
  useEffect(() => {
    if (loadingProfiles) return;
    if (activeTab === 'pricing' && !uiVisibility.tab_pricing) {
      setActiveTab('calculator', { replace: true });
    } else if (activeTab === 'history' && !uiVisibility.tab_history) {
      setActiveTab('calculator', { replace: true });
    } else if (activeTab === 'customers' && !uiVisibility.tab_customers) {
      setActiveTab('calculator', { replace: true });
    } else if (activeTab === 'analytics' && !uiVisibility.tab_analytics) {
      setActiveTab('calculator', { replace: true });
    }
  }, [
    loadingProfiles,
    activeTab,
    setActiveTab,
    uiVisibility.tab_pricing,
    uiVisibility.tab_history,
    uiVisibility.tab_customers,
    uiVisibility.tab_analytics,
  ]);

  const orderModifiers = useMemo<OrderModifiersInput>(() => {
    const parsedDisc = Math.max(0, Number(manualDiscountValue) || 0);
    return {
      expressEnabled,
      expressFeeType: effectiveShopConfig?.expressFeeType ?? 'percent',
      expressFeeValue: effectiveShopConfig?.expressFeeValue ?? 25,
      expressLabel: effectiveShopConfig?.expressLabel ?? 'Cetak Express / Kilat',
      manualDiscountType,
      manualDiscountValue: parsedDisc,
      manualDiscountNote: manualDiscountNote.trim(),
      ppnEnabled,
      ppnRatePct: effectiveShopConfig?.ppnRatePct ?? 11,
    };
  }, [
    expressEnabled,
    effectiveShopConfig,
    manualDiscountType,
    manualDiscountValue,
    manualDiscountNote,
    ppnEnabled,
  ]);

  const calc = useMemo(() => {
    if (!activeProfile) return null;
    return calculateCartPricing(
      cartFiles,
      orderExtras,
      activeProfile,
      orderModifiers,
      effectiveShopConfig?.cogsConfig
    );
  }, [cartFiles, orderExtras, activeProfile, orderModifiers, effectiveShopConfig]);

  const customerSuggestions = useMemo(() => {
    if (entitlements.maxCustomers === 0) return [];
    const q = customerName.trim().toLowerCase();
    if (!q || customers.length === 0) return [];
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [customerName, customers, entitlements.maxCustomers]);

  const nextWholesaleHint = useMemo(() => {
    if (!activeProfile || !calc || activeProfile.wholesaleScope !== 'cart_total') return null;
    const sorted = [...activeProfile.wholesaleTiers].sort(
      (a, b) => a.minSheets - b.minSheets
    );
    const next = sorted.find((t) => t.minSheets > calc.totalPhysicalSheets);
    if (!next) return null;
    return {
      remainingSheets: next.minSheets - calc.totalPhysicalSheets,
      discountPct: next.discountPct,
    };
  }, [activeProfile, calc]);

  // Handle PDF / DOCX files upload
  const processUploadedFiles = useCallback(
    async (fileList: FileList | File[], overrideDriveToken?: string | null) => {
      if (!activeProfile) {
        toast('Daftar harga belum siap. Mohon tunggu sebentar.', 'info');
        return;
      }
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;

      const defaultPaperId = activeProfile.paperTypes[0]?.id ?? '';
      const defaultCoverId = activeProfile.coverOptions[0]?.id ?? 'cover_none';
      const driveToken = overrideDriveToken ?? getWorkspaceAccessToken();

      let addedCount = 0;
      let hitFileCap = false;
      let hitOfficeQuotaReason: 'daily' | 'monthly' | null = null;
      let runningOfficeUsage = officeUsage;
      const deferredDocxForAuth: File[] = [];
      let nextBanner: { kind: 'auth_required' | 'offline_or_api'; message: string } | null =
        null;

      for (const file of files) {
        if (controller.signal.aborted) break;

        if (
          entitlements.maxCartFiles !== null &&
          cartFiles.length + addedCount >= entitlements.maxCartFiles
        ) {
          hitFileCap = true;
          break;
        }

        if (file.size > 80 * 1024 * 1024) {
          toast(`File "${file.name}" melebihi batas 80 MB.`, 'error');
          continue;
        }
        const officeKind = isOfficeDriveFile(file);
        const isOffice = officeKind !== null;

        if (isOffice) {
          const currentQuota = computeOfficeConversionQuotaStatus(
            runningOfficeUsage,
            entitlements
          );
          if (!currentQuota.allowed) {
            hitOfficeQuotaReason = currentQuota.exhaustedReason ?? 'daily';
            continue;
          }
        }

        setAnalyzingFileName(file.name);
        setAnalysisProgress({
          currentPage: 0,
          totalPages: 1,
          stage: officeKind
            ? `Menghubungkan konversi ${officeKind.toUpperCase()} → PDF via Google Drive...`
            : 'Membuka & memindai dokumen...',
        });

        try {
          const result = await analyzeDocumentFile(
            file,
            activeProfile.colorSettings,
            (p) => setAnalysisProgress(p),
            controller.signal,
            driveToken
          );
          const matchedPaperId = result.detectedPaperName
            ? matchProfilePaperTypeId(
                result.detectedPaperName,
                activeProfile.paperTypes
              )
            : null;
          const item: CartFileItem = {
            id: `file_${createId()}`,
            fileName: result.fileName,
            fileType: result.fileType,
            fileSizeBytes: result.fileSizeBytes,
            isEstimatedLayout: result.isEstimatedLayout,
            analysisNote: result.analysisNote,
            conversionSource: result.conversionSource,
            convertedPdfBlob: result.convertedPdfBlob,
            convertedPdfName: result.convertedPdfName,
            sourcePdfBytes: result.sourcePdfBytes,
            detectedPaperName: result.detectedPaperName,
            detectedPaperSizeMm: result.detectedPaperSizeMm,
            preflight: result.preflight,
            driveTempFileId: result.driveTempFileId,
            sourceFile: file,
            pages: result.pages,
            paperTypeId: matchedPaperId ?? defaultPaperId,
            sideMode: 'simplex',
            printQualityId: 'standard',
            nupLayoutId: '1up',
            pageRangeInput: '',
            copies: 1,
            coverOptionId: defaultCoverId,
            finishingIds: [],
            cuttingSelections: [],
            editSelections: [],
          };
          setCartFiles((prev) => [...prev, item]);
          if (result.driveTempFileId) {
            setSessionTempDriveFiles((prev) => [
              ...prev,
              {
                id: result.driveTempFileId!,
                name: result.driveTempFileName || file.name,
              },
            ]);
          }
          if (isOffice && result.conversionSource === 'google_drive_pdf' && user?.uid) {
            try {
              const updatedUsage = await recordPrintOfficeConversionUsage(user.uid, 1);
              runningOfficeUsage = updatedUsage;
              setOfficeUsage(updatedUsage);
            } catch {
              // Non-blocking fallback: keep in-memory increment
              const prevQ = computeOfficeConversionQuotaStatus(runningOfficeUsage, entitlements);
              const fallbackUsage: PrintConversionUsageRecord = {
                uid: user.uid,
                dateKey: prevQ.dateKey,
                dailyCount: prevQ.dailyUsed + 1,
                monthKey: prevQ.monthKey,
                monthlyCount: prevQ.monthlyUsed + 1,
                updatedAt: new Date().toISOString(),
              };
              runningOfficeUsage = fallbackUsage;
              setOfficeUsage(fallbackUsage);
            }
          }
          addedCount += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : `Gagal memindai "${file.name}".`;
          if (msg.includes('dibatalkan')) continue;

          if (isOffice && err instanceof WorkspaceAuthError) {
            deferredDocxForAuth.push(file);
            nextBanner = {
              kind: 'auth_required',
              message:
                'Konversi otomatis DOCX / PPTX → PDF memerlukan koneksi Google Drive agar jumlah halaman akurat. Hubungkan Google Drive Anda atau unggah file dalam format .PDF.',
            };
          } else if (isOffice) {
            nextBanner = {
              kind: 'offline_or_api',
              message: `${msg} Silakan unggah file dalam format .PDF agar akurasi halaman tetap terjamin.`,
            };
            toast(msg, 'error');
          } else {
            toast(msg, 'error');
          }
        }
      }

      abortRef.current = null;
      setAnalyzingFileName(null);
      setAnalysisProgress(null);

      if (deferredDocxForAuth.length > 0) {
        setPendingDocxFiles(deferredDocxForAuth);
      } else if (addedCount > 0 && !nextBanner) {
        setPendingDocxFiles([]);
      }

      if (nextBanner) {
        setDocxErrorBanner(nextBanner);
      } else if (addedCount > 0) {
        setDocxErrorBanner(null);
      }

      if (addedCount > 0) {
        toast(
          `${addedCount} dokumen selesai dianalisis dan masuk ke keranjang.`,
          'success'
        );
      }

      if (hitOfficeQuotaReason) {
        const latestQ = computeOfficeConversionQuotaStatus(runningOfficeUsage, entitlements);
        openUpgradeModal(
          'office_conversion_quota',
          hitOfficeQuotaReason === 'monthly'
            ? `Kuota bulanan konversi DOCX/PPTX habis (${latestQ.monthlyUsed}/${latestQ.monthlyLimit} bulan ini). Unggah file PDF atau tingkatkan ke Pro.`
            : `Kuota harian konversi DOCX/PPTX habis (${latestQ.dailyUsed}/${latestQ.dailyLimit} hari ini · ${latestQ.monthlyUsed}/${latestQ.monthlyLimit} bulan ini). Unggah file PDF atau tingkatkan ke Pro.`
        );
      } else if (hitFileCap && entitlements.maxCartFiles !== null) {
        openUpgradeModal(
          'cart_file_limit',
          `Keranjang Gratis dibatasi maksimal ${entitlements.maxCartFiles} file per antrean. Hapus salah satu file atau tingkatkan ke Pro untuk multi-file tanpa batas.`
        );
      }
    },
    [
      activeProfile,
      cartFiles.length,
      entitlements,
      officeUsage,
      openUpgradeModal,
      toast,
      user?.uid,
    ]
  );

  const handleConnectGoogleDrive = useCallback(
    async (retryPending = false) => {
      setConnectingDrive(true);
      try {
        const res = await connectGoogleWorkspace();
        setWorkspaceAuth(getWorkspaceAuthSnapshot());
        setDocxErrorBanner(null);
        toast(
          `Google Drive terhubung (${res.user.email || 'Akun Google'}). Siap konversi DOCX → PDF.`,
          'success'
        );
        if (retryPending && pendingDocxFiles.length > 0) {
          const queued = [...pendingDocxFiles];
          setPendingDocxFiles([]);
          await processUploadedFiles(queued, res.accessToken);
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal menghubungkan Google Drive. Pastikan pop-up diizinkan lalu coba lagi.';
        toast(msg, 'error');
      } finally {
        setConnectingDrive(false);
      }
    },
    [pendingDocxFiles, processUploadedFiles, toast]
  );

  const handleDisconnectGoogleDrive = useCallback(() => {
    clearWorkspaceAccessToken();
    setWorkspaceAuth(getWorkspaceAuthSnapshot());
    toast('Sesi koneksi Google Drive diputus.', 'info');
  }, [toast]);

  const handleConfirmCleanupDriveFiles = useCallback(async () => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setCleanupModalOpen(false);
      setDocxErrorBanner({
        kind: 'auth_required',
        message:
          'Sesi Google Drive telah berakhir. Hubungkan kembali Google Drive untuk membersihkan file sementara.',
      });
      return;
    }
    if (sessionTempDriveFiles.length === 0) {
      setCleanupModalOpen(false);
      return;
    }

    setCleaningDriveFiles(true);
    try {
      const ids = sessionTempDriveFiles.map((f) => f.id);
      const { deletedIds, failedIds } = await deleteDriveTempFiles(token, ids);
      const deletedSet = new Set(deletedIds);
      setSessionTempDriveFiles((prev) => prev.filter((f) => !deletedSet.has(f.id)));
      setCleanupModalOpen(false);
      if (failedIds.length === 0) {
        toast(`${deletedIds.length} file sementara berhasil dihapus dari Google Drive.`, 'success');
      } else {
        toast(
          `${deletedIds.length} file terhapus, ${failedIds.length} file gagal dihapus.`,
          'info'
        );
      }
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Gagal menghapus file sementara di Google Drive.',
        'error'
      );
    } finally {
      setCleaningDriveFiles(false);
    }
  }, [sessionTempDriveFiles, toast]);

  const handleDownloadConvertedPdf = useCallback(
    (item: CartFileItem) => {
      if (!item.convertedPdfBlob) return;
      const pdfName =
        item.convertedPdfName ||
        `${item.fileName.replace(/\.(docx|pptx|jpe?g|png|webp)$/i, '').trim() || 'Dokumen'}.pdf`;
      triggerBlobDownload(item.convertedPdfBlob, pdfName);
      toast(`File "${pdfName}" berhasil diunduh.`, 'success');
    },
    [toast]
  );

  // Operator Smart Split PDF (BW / Warna) & Copyable Page Ranges
  const handleSmartSplitPdf = useCallback(
    async (item: CartFileItem, kind: 'BW' | 'Warna', pageNumbers: number[]) => {
      if (!entitlements.canSmartSplitPdf) {
        openUpgradeModal('smart_split_pdf');
        return;
      }
      if (!item.sourcePdfBytes || pageNumbers.length === 0) {
        toast('Data PDF sumber belum siap untuk dipisahkan.', 'error');
        return;
      }
      const key = `${item.id}_${kind}`;
      setSplittingKey(key);
      try {
        const blob = await splitPdfByPages(item.sourcePdfBytes, pageNumbers);
        const filename = buildSplitPdfFilename(item.fileName, kind);
        triggerBlobDownload(blob, filename);
        toast(
          `File "${filename}" (${pageNumbers.length} halaman) berhasil diunduh.`,
          'success'
        );
      } catch (err) {
        toast(
          err instanceof Error ? err.message : `Gagal memisahkan halaman ${kind}.`,
          'error'
        );
      } finally {
        setSplittingKey(null);
      }
    },
    [entitlements.canSmartSplitPdf, openUpgradeModal, toast]
  );

  const handleCopyPageRanges = useCallback(
    async (label: string, summary: string) => {
      if (!entitlements.canSmartSplitPdf) {
        openUpgradeModal('smart_split_pdf');
        return;
      }
      if (!summary) return;
      try {
        await navigator.clipboard.writeText(summary);
        toast(`Rentang halaman ${label} (${summary}) disalin ke clipboard.`, 'success');
      } catch {
        toast('Gagal menyalin rentang halaman.', 'error');
      }
    },
    [entitlements.canSmartSplitPdf, openUpgradeModal, toast]
  );

  // 1-Click Package Presets & Apply Settings to All Files
  const handleApplyPackagePreset = useCallback(
    (preset: PrintPackagePreset) => {
      if (!activeProfile) return;
      if (cartFiles.length === 0) {
        toast('Unggah minimal satu file terlebih dahulu untuk menerapkan preset paket.', 'info');
        return;
      }
      const kw = preset.paperKeyword.toLowerCase();
      const matchedPaper =
        activeProfile.paperTypes.find(
          (p) =>
            p.name.toLowerCase().includes(kw) ||
            `${p.name} ${p.sizeLabel}`.toLowerCase().includes(kw)
        ) ?? activeProfile.paperTypes[0];
      const validCover = activeProfile.coverOptions.some((c) => c.id === preset.coverOptionId)
        ? preset.coverOptionId
        : activeProfile.coverOptions[0]?.id ?? 'cover_none';
      const validFinishing = preset.finishingIds.filter((fid) =>
        activeProfile.finishingOptions.some((f) => f.id === fid)
      );

      setCartFiles((prev) =>
        prev.map((it) => ({
          ...it,
          paperTypeId: matchedPaper?.id ?? it.paperTypeId,
          sideMode: preset.nupLayoutId === 'booklet' ? 'duplex' : preset.sideMode,
          printQualityId: preset.printQualityId,
          nupLayoutId: preset.nupLayoutId,
          coverOptionId: validCover,
          finishingIds: validFinishing,
        }))
      );
      toast(`Preset "${preset.name}" diterapkan ke ${cartFiles.length} file di keranjang.`, 'success');
    },
    [activeProfile, cartFiles.length, toast]
  );

  const handleApplyFileSettingsToAll = useCallback(
    (source: CartFileItem) => {
      if (!entitlements.canApplyToAll) {
        openUpgradeModal('apply_to_all');
        return;
      }
      if (cartFiles.length <= 1) return;
      setCartFiles((prev) =>
        prev.map((it) =>
          it.id === source.id
            ? it
            : {
                ...it,
                paperTypeId: source.paperTypeId,
                sideMode: source.sideMode,
                printQualityId: source.printQualityId,
                nupLayoutId: source.nupLayoutId,
                copies: source.copies,
                coverOptionId: source.coverOptionId,
                finishingIds: [...source.finishingIds],
              }
        )
      );
      toast(`Pengaturan dari "${source.fileName}" diterapkan ke semua file.`, 'success');
    },
    [cartFiles.length, entitlements.canApplyToAll, openUpgradeModal, toast]
  );

  const handleCancelAnalysis = () => {
    abortRef.current?.abort();
    setAnalyzingFileName(null);
    setAnalysisProgress(null);
    toast('Analisis dokumen dibatalkan.', 'info');
  };

  // Cart File Mutations
  const updateCartFile = useCallback(
    (fileId: string, updater: (item: CartFileItem) => CartFileItem) => {
      setCartFiles((prev) => prev.map((it) => (it.id === fileId ? updater(it) : it)));
    },
    []
  );

  const removeCartFile = useCallback((fileId: string) => {
    setCartFiles((prev) => prev.filter((it) => it.id !== fileId));
    setInspectFileId((curr) => (curr === fileId ? null : curr));
  }, []);

  const handleUpdatePageTier = useCallback(
    (fileId: string, pageNumber: number, override: ColorTier | null) => {
      updateCartFile(fileId, (item) => ({
        ...item,
        pages: item.pages.map((p) =>
          p.pageNumber === pageNumber ? { ...p, manualTierOverride: override } : p
        ),
      }));
    },
    [updateCartFile]
  );

  const handleTogglePageIncluded = useCallback(
    (fileId: string, pageNumber: number) => {
      updateCartFile(fileId, (item) => ({
        ...item,
        pages: item.pages.map((p) =>
          p.pageNumber === pageNumber ? { ...p, included: !p.included } : p
        ),
      }));
    },
    [updateCartFile]
  );

  const handleResetAllOverrides = useCallback(
    (fileId: string) => {
      updateCartFile(fileId, (item) => ({
        ...item,
        pages: item.pages.map((p) => ({
          ...p,
          manualTierOverride: null,
          included: true,
        })),
      }));
      toast('Semua halaman dikembalikan ke deteksi otomatis.', 'info');
    },
    [updateCartFile, toast]
  );

  const handleToggleFinishing = (fileId: string, finId: string) => {
    updateCartFile(fileId, (item) => {
      const exists = item.finishingIds.includes(finId);
      return {
        ...item,
        finishingIds: exists
          ? item.finishingIds.filter((id) => id !== finId)
          : [...item.finishingIds, finId],
      };
    });
  };

  const handleToggleServiceSelection = (
    fileId: string,
    field: 'cuttingSelections' | 'editSelections',
    optionId: string
  ) => {
    updateCartFile(fileId, (item) => {
      const list = item[field];
      const exists = list.some((s) => s.optionId === optionId);
      return {
        ...item,
        [field]: exists
          ? list.filter((s) => s.optionId !== optionId)
          : [...list, { optionId, quantity: 1 }],
      };
    });
  };

  const handleServiceQtyChange = (
    fileId: string,
    field: 'cuttingSelections' | 'editSelections',
    optionId: string,
    qty: number
  ) => {
    const safeQty = Math.max(1, Math.min(999, Math.floor(qty || 1)));
    updateCartFile(fileId, (item) => ({
      ...item,
      [field]: item[field].map((s) =>
        s.optionId === optionId ? { ...s, quantity: safeQty } : s
      ),
    }));
  };

  // Order-level extra services
  const handleAddOrderExtraFromOption = (kind: 'cutting' | 'edit', optionId: string) => {
    if (!activeProfile || !optionId) return;
    const source =
      kind === 'cutting'
        ? activeProfile.cuttingOptions.find((c) => c.id === optionId)
        : activeProfile.editServiceOptions.find((e) => e.id === optionId);
    if (!source) return;
    setOrderExtras((prev) => [
      ...prev,
      {
        id: `ex_${createId()}`,
        kind,
        optionId: source.id,
        label: source.name,
        unitPriceIdr: source.priceIdr,
        quantity: 1,
      },
    ]);
  };

  const handleAddCustomOrderExtra = () => {
    const label = customExtraLabel.trim();
    const price = Math.max(0, Math.round(Number(customExtraPrice) || 0));
    if (!label || price <= 0) {
      toast('Isi nama jasa dan nominal harga lebih dari Rp0.', 'info');
      return;
    }
    setOrderExtras((prev) => [
      ...prev,
      {
        id: `ex_${createId()}`,
        kind: 'custom_edit',
        label,
        unitPriceIdr: price,
        quantity: 1,
      },
    ]);
    setCustomExtraLabel('');
    setCustomExtraPrice('');
  };

  // Output Actions: Save to History, Thermal Receipt, Nota A4 PDF, SPK, WhatsApp
  const buildCurrentQuoteSnapshot = useCallback((): PrintQuoteRecord | null => {
    if (!user?.uid || !activeProfile || !calc) return null;
    if (cartFiles.length === 0 && orderExtras.length === 0) return null;
    const paidAmount =
      paymentStatus === 'paid'
        ? calc.grandTotalIdr
        : paymentStatus === 'dp'
          ? Math.min(calc.grandTotalIdr, Math.max(0, Math.round(Number(dpAmountInput) || 0)))
          : 0;
    const estimatedFinishAt = estimatedFinishInput
      ? new Date(estimatedFinishInput).toISOString()
      : '';
    const aiOperatorNoteByFileId: Record<string, string> = {};
    for (const f of cartFiles) {
      if (f.aiOperatorNote?.trim()) {
        aiOperatorNoteByFileId[f.id] = f.aiOperatorNote.trim();
      }
    }
    return buildQuoteRecordFromCart({
      ownerId: user.uid,
      profile: activeProfile,
      calc,
      customerId: selectedCustomerId,
      customerType,
      customerName,
      customerPhone,
      notes: orderNotes,
      paymentStatus,
      paymentMethod,
      paidAmountIdr: paidAmount,
      estimatedFinishAt,
      aiOperatorNoteByFileId,
    });
  }, [
    user?.uid,
    activeProfile,
    calc,
    cartFiles,
    orderExtras.length,
    selectedCustomerId,
    customerType,
    customerName,
    customerPhone,
    orderNotes,
    paymentStatus,
    paymentMethod,
    dpAmountInput,
    estimatedFinishInput,
  ]);

  // AI Document Analysis handlers (manual per-file trigger + selective apply/undo)
  const handleAnalyzeFileWithAi = useCallback(
    async (file: CartFileItem) => {
      if (!entitlements.canUseAiDocumentAnalysis) {
        openUpgradeModal('ai_document_analysis');
        return;
      }
      if (!user || !activeProfile) {
        toast('Silakan masuk akun terlebih dahulu untuk menggunakan Analisis AI.', 'info');
        return;
      }
      if (analyzingAiFileId) {
        toast('Analisis AI untuk file lain sedang berjalan. Tunggu sebentar.', 'info');
        return;
      }
      if (!isAdmin && !aiQuota.canUseNow) {
        setAiQuotaExhaustedModalOpen(true);
        return;
      }

      setAnalyzingAiFileId(file.id);
      try {
        const idToken = await user.getIdToken();
        const result = await requestPrintAiAnalysis({
          idToken,
          file,
          activeProfile,
        });

        if (result.quota) {
          setAiQuotaOverride(result.quota);
        }

        if (!result.ok || !result.analysis) {
          if (result.code === 'tier_locked') {
            openUpgradeModal('ai_document_analysis');
            return;
          }
          if (result.code === 'quota_exhausted') {
            setAiQuotaExhaustedModalOpen(true);
            return;
          }
          toast(result.error || 'Analisis AI gagal diproses.', 'error');
          return;
        }

        const analysis = result.analysis;
        setCartFiles((prev) =>
          prev.map((item) =>
            item.id === file.id
              ? {
                  ...item,
                  aiAnalysis: analysis,
                  aiAppliedSnapshot: undefined,
                  aiAppliedFlags: undefined,
                }
              : item
          )
        );
        void refreshAccount();
        const sourceNote =
          result.source === 'addon'
            ? ' (1 saldo Add-On terpakai)'
            : result.source === 'included'
              ? ' (1 kuota paket terpakai)'
              : '';
        toast(
          `Analisis AI selesai (${analysis.documentTypeLabel})${sourceNote}. Tinjau saran pada kartu file.`,
          'success'
        );
      } catch {
        toast('Terjadi kendala saat menghubungi layanan Analisis AI.', 'error');
      } finally {
        setAnalyzingAiFileId(null);
      }
    },
    [
      entitlements.canUseAiDocumentAnalysis,
      openUpgradeModal,
      user,
      activeProfile,
      analyzingAiFileId,
      isAdmin,
      aiQuota.canUseNow,
      toast,
      refreshAccount,
    ]
  );

  const handleApplyAllAi = useCallback(
    (fileId: string) => {
      if (!activeProfile) return;
      setCartFiles((prev) =>
        prev.map((f) => (f.id === fileId ? applyAllAiSuggestions(f, activeProfile) : f))
      );
      toast('Semua saran AI diterapkan ke file dan estimasi harga diperbarui.', 'success');
    },
    [activeProfile, toast]
  );

  const handleRevertAi = useCallback(
    (fileId: string) => {
      setCartFiles((prev) => prev.map((f) => (f.id === fileId ? revertAiChanges(f) : f)));
      toast('Perubahan dari AI dibatalkan; konfigurasi file kembali ke semula.', 'info');
    },
    [toast]
  );

  const handleToggleAiColor = useCallback((fileId: string, pageNumber: number) => {
    setCartFiles((prev) =>
      prev.map((f) => (f.id === fileId ? toggleColorSuggestionForPage(f, pageNumber) : f))
    );
  }, []);

  const handleApplyAllAiColors = useCallback(
    (fileId: string) => {
      setCartFiles((prev) => prev.map((f) => (f.id === fileId ? applyAllColorSuggestions(f) : f)));
      toast('Semua koreksi warna dari AI diterapkan.', 'success');
    },
    [toast]
  );

  const handleApplyAiBlanks = useCallback(
    (fileId: string) => {
      setCartFiles((prev) => prev.map((f) => (f.id === fileId ? applyBlankPageExclusions(f) : f)));
      toast('Halaman kosong dari AI dikecualikan dari cetakan.', 'success');
    },
    [toast]
  );

  const handleApplyAiRec = useCallback(
    (fileId: string) => {
      if (!activeProfile) return;
      setCartFiles((prev) =>
        prev.map((f) => (f.id === fileId ? applyPrintRecommendation(f, activeProfile) : f))
      );
      toast('Rekomendasi paket cetak AI diterapkan pada file.', 'success');
    },
    [activeProfile, toast]
  );

  const handleApplyAiSpkNote = useCallback(
    (fileId: string) => {
      setCartFiles((prev) => prev.map((f) => (f.id === fileId ? applySpkOperatorNote(f) : f)));
      toast('Catatan produksi AI disisipkan untuk SPK Operator.', 'success');
    },
    [toast]
  );

  const handleCopyAiSpkNote = useCallback(
    (note: string) => {
      void navigator.clipboard
        ?.writeText(note)
        .then(() => toast('Catatan SPK Operator disalin ke clipboard.', 'success'))
        .catch(() => toast('Gagal menyalin catatan SPK.', 'error'));
    },
    [toast]
  );

  const handleSaveToHistory = async () => {
    if (!user?.uid) return;
    if (
      entitlements.maxSavedQuotes !== null &&
      quotes.length >= entitlements.maxSavedQuotes
    ) {
      openUpgradeModal(
        'saved_quote_limit',
        `Kapasitas riwayat paket ${entitlements.tierShortLabel} telah penuh (${quotes.length}/${entitlements.maxSavedQuotes} transaksi). Data lama tetap aman—hapus transaksi lama atau upgrade paket.`
      );
      return;
    }
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) {
      toast('Unggah minimal satu file atau tambahkan layanan terlebih dahulu.', 'info');
      return;
    }
    setSavingQuote(true);
    try {
      const saved = await savePrintQuote(user.uid, snapshot);
      setQuotes((prev) => [saved, ...prev]);

      // Auto-upsert customer directory if CRM allowed and within tier capacity
      const hasNamedCustomer =
        customerName.trim() && customerName.trim().toLowerCase() !== 'pelanggan umum';
      const existingCust = customers.find(
        (c) =>
          (selectedCustomerId && c.id === selectedCustomerId) ||
          (customerPhone.trim() && c.phone.trim() === customerPhone.trim()) ||
          c.name.trim().toLowerCase() === customerName.trim().toLowerCase()
      );
      const canUpsertCustomer =
        hasNamedCustomer &&
        entitlements.maxCustomers !== 0 &&
        (entitlements.maxCustomers === null ||
          Boolean(existingCust) ||
          customers.length < entitlements.maxCustomers);

      if (canUpsertCustomer) {
        const upserted = await upsertCustomerFromQuote({
          uid: user.uid,
          existingCustomers: customers,
          customerId: selectedCustomerId || undefined,
          name: customerName,
          phone: customerPhone,
          customerType,
          profileId: entitlements.canAutoSwitchCustomerProfile ? (activeProfile?.id ?? '') : '',
          orderTotalIdr: saved.grandTotalIdr,
        });
        if (upserted) {
          setSelectedCustomerId(upserted.id);
          setCustomers((prev) => {
            const exists = prev.some((c) => c.id === upserted.id);
            return exists
              ? prev.map((c) => (c.id === upserted.id ? upserted : c))
              : [upserted, ...prev];
          });
        }
      }

      toast(`Transaksi ${saved.quoteNumber} disimpan ke Cloud.`, 'success');
    } catch {
      toast('Gagal menyimpan transaksi ke Cloud.', 'error');
    } finally {
      setSavingQuote(false);
    }
  };

  const handleDownloadCurrentPdf = async () => {
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) {
      toast('Belum ada item di keranjang untuk dicetak sebagai nota.', 'info');
      return;
    }
    setExportingPdf(true);
    try {
      const blob = await generateQuotePdfBlob(
        snapshot,
        entitlements.canUseShopBranding ? effectiveShopConfig : null,
        quoteExportTierOptions
      );
      triggerBlobDownload(blob, `${snapshot.quoteNumber}.pdf`);
      toast(`Nota A4 ${snapshot.quoteNumber}.pdf berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat nota PDF.', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadCurrentSpk = async () => {
    if (!entitlements.canExportSpk) {
      openUpgradeModal('spk_operator');
      return;
    }
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) {
      toast('Belum ada item di keranjang untuk membuat SPK.', 'info');
      return;
    }
    setExportingSpk(true);
    try {
      const blob = await generateSpkPdfBlob(snapshot);
      triggerBlobDownload(blob, `SPK_${snapshot.quoteNumber}.pdf`);
      toast(`SPK Operator ${snapshot.quoteNumber} (tanpa harga) berhasil diunduh.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat SPK Operator.', 'error');
    } finally {
      setExportingSpk(false);
    }
  };

  const handleOpenCurrentThermal = () => {
    if (!entitlements.canUseThermalReceipt) {
      openUpgradeModal('thermal_receipt');
      return;
    }
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) {
      toast('Belum ada item di keranjang untuk mencetak struk thermal.', 'info');
      return;
    }
    setThermalModalQuote(snapshot);
  };

  const handleCopyCurrentWa = async () => {
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) {
      toast('Belum ada item di keranjang.', 'info');
      return;
    }
    try {
      const text = formatWhatsAppQuoteSummary(
        snapshot,
        entitlements.canUseShopBranding ? effectiveShopConfig : null,
        quoteExportTierOptions
      );
      await navigator.clipboard.writeText(text);
      toast('Ringkasan nota WhatsApp disalin ke clipboard.', 'success');
    } catch {
      toast('Gagal menyalin ringkasan ke clipboard.', 'error');
    }
  };

  const currentWaDirectUrl = useMemo(() => {
    const snapshot = buildCurrentQuoteSnapshot();
    if (!snapshot) return '#';
    return buildWhatsAppDirectUrl(
      snapshot.customerPhone,
      formatWhatsAppQuoteSummary(
        snapshot,
        entitlements.canUseShopBranding ? effectiveShopConfig : null,
        quoteExportTierOptions
      )
    );
  }, [
    buildCurrentQuoteSnapshot,
    effectiveShopConfig,
    entitlements.canUseShopBranding,
    quoteExportTierOptions,
  ]);

  // Customer selection & Repeat Order handlers
  const handleSelectCustomerForCheckout = useCallback(
    (customer: PrintCustomer) => {
      setSelectedCustomerId(customer.id);
      setCustomerName(customer.name);
      setCustomerPhone(customer.phone);
      setCustomerType(customer.customerType);
      setCustomerDropdownOpen(false);
      if (
        entitlements.canAutoSwitchCustomerProfile &&
        customer.defaultProfileId &&
        profiles.some((p) => p.id === customer.defaultProfileId)
      ) {
        setActiveProfileId(customer.defaultProfileId);
        const profName =
          profiles.find((p) => p.id === customer.defaultProfileId)?.name || '';
        toast(
          `Pelanggan "${customer.name}" dipilih · Profil beralih ke "${profName}".`,
          'info'
        );
      } else {
        toast(`Pelanggan "${customer.name}" dipilih di Meja Kasir.`, 'info');
      }
      setActiveTab('calculator');
    },
    [entitlements.canAutoSwitchCustomerProfile, profiles, setActiveTab, toast]
  );

  const handleReorderQuote = useCallback(
    (quote: PrintQuoteRecord) => {
      if (!entitlements.canRepeatOrder) {
        openUpgradeModal('repeat_order');
        return;
      }
      setSelectedCustomerId(quote.customerId || '');
      setCustomerName(quote.customerName === 'Pelanggan Umum' ? '' : quote.customerName);
      setCustomerPhone(quote.customerPhone || '');
      setCustomerType(quote.customerType || 'umum');
      setOrderNotes(quote.notes || '');
      setExpressEnabled(entitlements.canUseExpressFee && Boolean(quote.expressEnabled));
      setPpnEnabled(entitlements.canUsePpnTax && Boolean(quote.ppnEnabled));
      setPaymentMethod(quote.paymentMethod ?? 'cash');
      setPaymentStatus('unpaid');
      setDpAmountInput('');
      if (quote.profileId && profiles.some((p) => p.id === quote.profileId)) {
        setActiveProfileId(quote.profileId);
      }
      setActiveTab('calculator');
      toast(
        `Data pelanggan & profil dari ${quote.quoteNumber} dimuat ke Kasir. Silakan unggah file untuk order ulang.`,
        'info'
      );
    },
    [
      entitlements.canRepeatOrder,
      entitlements.canUseExpressFee,
      entitlements.canUsePpnTax,
      openUpgradeModal,
      profiles,
      setActiveTab,
      toast,
    ]
  );

  // Shop Config & Owner PIN Handlers
  const handleSaveShopConfig = async (updated: PrintShopConfig) => {
    if (!user?.uid) return;
    if (!entitlements.canUseShopBranding) {
      openUpgradeModal('shop_branding');
      return;
    }
    try {
      const saved = await savePrintShopConfig(user.uid, updated);
      setShopConfig(saved);
      toast('Pengaturan toko & branding tersimpan ke Cloud.', 'success');
    } catch {
      toast('Gagal menyimpan pengaturan toko ke Cloud.', 'error');
    }
  };

  const handleSaveOwnerPin = async (hash: string, salt: string) => {
    if (!user?.uid || !effectiveShopConfig) return;
    if (!entitlements.canUseOwnerPinAndHpp) {
      openUpgradeModal('owner_pin_hpp');
      return;
    }
    const saved = await savePrintShopConfig(user.uid, {
      ...effectiveShopConfig,
      ownerPinHash: hash,
      ownerPinSalt: salt,
    });
    setShopConfig(saved);
    toast('PIN Mode Pemilik berhasil disimpan ke Cloud.', 'success');
    const pending = pendingUiModeActionRef.current;
    if (pending) {
      pendingUiModeActionRef.current = null;
      pending();
    }
  };

  const handleOpenOwnerPinModal = (mode: OwnerPinModalMode = 'unlock') => {
    if (!entitlements.canUseOwnerPinAndHpp) {
      openUpgradeModal('owner_pin_hpp');
      return;
    }
    setPinModalMode(mode);
    setPinModalOpen(true);
  };

  // Adaptive UI Mode Cloud Persistence & Optional PIN Guard
  const handleSaveUiModeConfig = useCallback(
    async (nextUiModeConfig: PrintUiModeConfig, successMessage?: string) => {
      if (!user?.uid || !effectiveShopConfig) return;
      setSavingUiMode(true);
      try {
        const sanitized = sanitizeUiModeConfig(nextUiModeConfig);
        const saved = await savePrintShopConfig(user.uid, {
          ...effectiveShopConfig,
          uiModeConfig: sanitized,
        });
        setShopConfig(saved);
        if (successMessage) {
          toast(successMessage, 'success');
        }
      } catch {
        toast('Gagal menyimpan preferensi Mode Tampilan ke Cloud.', 'error');
      } finally {
        setSavingUiMode(false);
      }
    },
    [user?.uid, effectiveShopConfig, toast]
  );

  const runWithUiModePinCheck = useCallback(
    (action: () => void) => {
      if (
        resolvedUiMode.lockUiModeWithPin &&
        Boolean(effectiveShopConfig?.ownerPinHash) &&
        !ownerUnlocked
      ) {
        pendingUiModeActionRef.current = action;
        setPinModalMode('unlock');
        setPinModalOpen(true);
        return;
      }
      action();
    },
    [resolvedUiMode.lockUiModeWithPin, effectiveShopConfig?.ownerPinHash, ownerUnlocked]
  );

  const handleSelectUiMode = useCallback(
    (targetMode: PrintUiMode) => {
      if (targetMode === 'full' && !entitlements.canUseFullUiMode) {
        openUpgradeModal('ui_mode_full');
        return;
      }
      if (targetMode === 'custom' && !entitlements.canUseCustomUiMode) {
        openUpgradeModal('ui_mode_custom');
        return;
      }

      runWithUiModePinCheck(() => {
        if (targetMode === 'custom') {
          setCustomUiModalOpen(true);
          return;
        }
        const currentSaved = effectiveShopConfig?.uiModeConfig;
        void handleSaveUiModeConfig(
          {
            mode: targetMode,
            lockUiModeWithPin: currentSaved?.lockUiModeWithPin ?? false,
            customVisibility: currentSaved?.customVisibility ?? { ...FULL_UI_VISIBILITY },
          },
          `Mode Tampilan diubah ke ${PRINT_UI_MODE_LABELS[targetMode]} (tersinkron ke Cloud).`
        );
      });
    },
    [
      entitlements.canUseFullUiMode,
      entitlements.canUseCustomUiMode,
      openUpgradeModal,
      runWithUiModePinCheck,
      effectiveShopConfig?.uiModeConfig,
      handleSaveUiModeConfig,
    ]
  );

  const handleOpenCustomUiModal = useCallback(() => {
    if (!entitlements.canUseCustomUiMode) {
      openUpgradeModal('ui_mode_custom');
      return;
    }
    runWithUiModePinCheck(() => {
      setCustomUiModalOpen(true);
    });
  }, [entitlements.canUseCustomUiMode, openUpgradeModal, runWithUiModePinCheck]);

  // Customer Directory CRUD Handlers
  const handleSaveCustomer = async (customer: PrintCustomer) => {
    if (!user?.uid) return;
    const isExisting = customers.some((c) => c.id === customer.id);
    if (entitlements.maxCustomers === 0) {
      openUpgradeModal('customer_crm');
      return;
    }
    if (
      !isExisting &&
      entitlements.maxCustomers !== null &&
      customers.length >= entitlements.maxCustomers
    ) {
      openUpgradeModal(
        'customer_limit',
        `Kapasitas pelanggan paket ${entitlements.tierShortLabel} telah penuh (${customers.length}/${entitlements.maxCustomers} pelanggan).`
      );
      return;
    }
    const payload = entitlements.canAutoSwitchCustomerProfile
      ? customer
      : { ...customer, defaultProfileId: '' };
    const saved = await savePrintCustomer(user.uid, payload);
    setCustomers((prev) => {
      const exists = prev.some((c) => c.id === saved.id);
      return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
    });
    toast(`Pelanggan "${saved.name}" tersimpan ke Cloud.`, 'success');
  };

  const handleDeleteCustomer = async (customerId: string) => {
    if (!user?.uid) return;
    try {
      await deletePrintCustomer(user.uid, customerId);
      setCustomers((prev) => prev.filter((c) => c.id !== customerId));
      if (selectedCustomerId === customerId) setSelectedCustomerId('');
      toast('Data pelanggan dihapus.', 'info');
    } catch {
      toast('Gagal menghapus pelanggan.', 'error');
    }
  };

  // Profile Management Handlers
  const handleSaveProfile = async (updated: PrintPriceProfile) => {
    if (!user?.uid) return;
    try {
      const saved = await savePrintPriceProfile(user.uid, updated);
      setProfiles((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      toast(`Daftar harga "${saved.name}" tersimpan ke Cloud.`, 'success');
    } catch {
      toast('Gagal menyimpan profil daftar harga.', 'error');
    }
  };

  const handleCreateProfile = async (basedOn: PrintPriceProfile) => {
    if (!user?.uid) return;
    if (
      entitlements.maxPriceProfiles !== null &&
      profiles.length >= entitlements.maxPriceProfiles
    ) {
      openUpgradeModal(
        'price_profile_limit',
        `Paket ${entitlements.tierShortLabel} mendukung maksimal ${entitlements.maxPriceProfiles} profil daftar harga (${profiles.length}/${entitlements.maxPriceProfiles} terpakai).`
      );
      return;
    }
    const now = new Date().toISOString();
    const copy: PrintPriceProfile = {
      ...structuredClone(basedOn),
      id: `profile_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`,
      name: `${basedOn.name} (Salinan)`.slice(0, 80),
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };
    try {
      const saved = await savePrintPriceProfile(user.uid, copy);
      setProfiles((prev) => [...prev, saved]);
      setActiveProfileId(saved.id);
      toast(`Profil baru "${saved.name}" berhasil dibuat.`, 'success');
    } catch {
      toast('Gagal membuat profil harga baru.', 'error');
    }
  };

  const handleSetDefaultProfile = async (targetId: string) => {
    if (!user?.uid) return;
    try {
      const updated = await setDefaultPrintPriceProfile(user.uid, profiles, targetId);
      setProfiles(updated);
      toast('Profil default berhasil diperbarui.', 'success');
    } catch {
      toast('Gagal mengatur profil default.', 'error');
    }
  };

  const handleDeleteProfile = async (targetId: string) => {
    if (!user?.uid || profiles.length <= 1) return;
    try {
      await deletePrintPriceProfile(user.uid, targetId);
      const remaining = profiles.filter((p) => p.id !== targetId);
      setProfiles(remaining);
      if (activeProfileId === targetId) {
        setActiveProfileId(remaining[0]?.id ?? '');
      }
      toast('Profil daftar harga dihapus.', 'info');
    } catch {
      toast('Gagal menghapus profil daftar harga.', 'error');
    }
  };

  // Quote History Handlers
  const handleUpdateQuoteStatus = async (quoteId: string, status: PrintQuoteStatus) => {
    if (!user?.uid) return;
    try {
      await updatePrintQuoteStatus(user.uid, quoteId, status);
      setQuotes((prev) =>
        prev.map((q) =>
          q.id === quoteId ? { ...q, status, updatedAt: new Date().toISOString() } : q
        )
      );
      toast('Status transaksi diperbarui.', 'success');
    } catch {
      toast('Gagal memperbarui status transaksi.', 'error');
    }
  };

  const handleUpdateQuotePayment = async (
    quoteId: string,
    payload: {
      paymentStatus: PaymentStatus;
      paymentMethod: PaymentMethod;
      paidAmountIdr: number;
      remainingBalanceIdr: number;
      estimatedFinishAt?: string;
      status?: PrintQuoteStatus;
      notes?: string;
    }
  ) => {
    if (!user?.uid) return;
    try {
      await updatePrintQuotePayment(user.uid, quoteId, payload);
      setQuotes((prev) =>
        prev.map((q) =>
          q.id === quoteId
            ? {
                ...q,
                paymentStatus: payload.paymentStatus,
                paymentMethod: payload.paymentMethod,
                paidAmountIdr: payload.paidAmountIdr,
                remainingBalanceIdr: payload.remainingBalanceIdr,
                estimatedFinishAt:
                  typeof payload.estimatedFinishAt === 'string'
                    ? payload.estimatedFinishAt
                    : q.estimatedFinishAt,
                status: payload.status ?? q.status,
                updatedAt: new Date().toISOString(),
              }
            : q
        )
      );
      toast('Status pembayaran berhasil diperbarui.', 'success');
    } catch {
      toast('Gagal memperbarui pembayaran.', 'error');
    }
  };

  const handleDeleteQuote = async (quoteId: string) => {
    if (!user?.uid) return;
    try {
      await deletePrintQuote(user.uid, quoteId);
      setQuotes((prev) => prev.filter((q) => q.id !== quoteId));
      toast('Riwayat transaksi dihapus.', 'info');
    } catch {
      toast('Gagal menghapus riwayat transaksi.', 'error');
    }
  };

  const inspectedFile = useMemo(
    () => cartFiles.find((f) => f.id === inspectFileId) ?? null,
    [cartFiles, inspectFileId]
  );

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader
        currentPath={buildPrintCalculatorRoute(routeTab, routeSettingsSection)}
        onNavigate={onNavigate}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Workbench Title & Mode Switcher */}
        <section className="flex flex-col gap-4 border-b border-zinc-200 pb-5 lg:flex-row lg:items-end lg:justify-between dark:border-zinc-800">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-100 [text-wrap:balance]">
              Kalkulator Harga Cetak Percetakan
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-zinc-600 sm:text-sm dark:text-zinc-400">
              Unggah PDF, DOCX, PPTX, atau gambar pelanggan untuk analisis warna otomatis, Smart Split PDF BW/Warna,
              Struk Thermal 58/80mm, Nota QRIS, SPK Operator, pelacakan DP/Lunas, dan laporan keuangan.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                {entitlements.tierLabel}
              </span>
              {!officeQuota.unlimited && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Konversi DOCX/PPTX tersisa:{' '}
                    <strong
                      className={
                        officeQuota.dailyRemaining === 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-zinc-800 dark:text-zinc-200'
                      }
                    >
                      {officeQuota.dailyRemaining}/{officeQuota.dailyLimit}
                    </strong>{' '}
                    hari ini ({officeQuota.monthlyRemaining}/{officeQuota.monthlyLimit} bulan ini)
                  </span>
                </>
              )}
              {entitlements.canUseAiDocumentAnalysis && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                    <span>
                      Analisis AI:{' '}
                      <strong
                        className={
                          !isAdmin && !aiQuota.canUseNow
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-zinc-800 dark:text-zinc-200'
                        }
                      >
                        {isAdmin
                          ? 'Tak Terbatas'
                          : `${aiQuota.dailyRemaining}/${aiQuota.dailyLimit} hr`}
                      </strong>
                      {!isAdmin && (
                        <>
                          {' '}
                          ({aiQuota.monthlyRemaining}/{aiQuota.monthlyLimit} bln · Add-On{' '}
                          <strong className="text-zinc-800 dark:text-zinc-200">
                            {aiQuota.addonBalance}
                          </strong>
                          )
                        </>
                      )}
                    </span>
                    {!isAdmin && (!aiQuota.canUseIncluded || aiQuota.dailyRemaining <= 2) && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/paket')}
                        className="ml-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        + Add-On
                      </button>
                    )}
                  </span>
                </>
              )}
              {entitlements.maxCartFiles !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Antrean: {cartFiles.length}/{entitlements.maxCartFiles} file
                  </span>
                </>
              )}
              {entitlements.tier !== 'institution' && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/paket')}
                    className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <Crown className="h-3 w-3" />
                    <span>Upgrade Paket</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Adaptive UI Display Mode Switcher */}
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900"
              role="group"
              aria-label="Mode Tampilan UI Kalkulator Cetak"
            >
              {(['simple', 'full', 'custom'] as PrintUiMode[]).map((modeKey) => {
                const isActive = resolvedUiMode.effectiveMode === modeKey;
                const isTierLocked =
                  (modeKey === 'full' && !entitlements.canUseFullUiMode) ||
                  (modeKey === 'custom' && !entitlements.canUseCustomUiMode);
                const isPinGuarded =
                  !isTierLocked &&
                  resolvedUiMode.lockUiModeWithPin &&
                  Boolean(effectiveShopConfig?.ownerPinHash) &&
                  !ownerUnlocked;

                return (
                  <button
                    key={modeKey}
                    type="button"
                    disabled={savingUiMode}
                    onClick={() => handleSelectUiMode(modeKey)}
                    title={
                      isTierLocked
                        ? modeKey === 'full'
                          ? 'Mode Lengkap tersedia di Paket Pro & Instansi'
                          : 'Mode Kustom eksklusif Paket Instansi / Percetakan'
                        : isPinGuarded
                          ? `Mode ${PRINT_UI_MODE_LABELS[modeKey]} (memerlukan PIN Pemilik)`
                          : `Aktifkan Mode ${PRINT_UI_MODE_LABELS[modeKey]}`
                    }
                    className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
                      isActive
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span>{PRINT_UI_MODE_LABELS[modeKey]}</span>
                    {isTierLocked && (
                      <Lock className="h-3 w-3 opacity-75" />
                    )}
                  </button>
                );
              })}

              {resolvedUiMode.effectiveMode === 'custom' && (
                <button
                  type="button"
                  disabled={savingUiMode}
                  onClick={handleOpenCustomUiModal}
                  title="Pilih tombol & fitur yang ditampilkan pada Mode Kustom"
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-xs font-semibold whitespace-nowrap text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>Atur</span>
                  <span className="font-mono text-[10.5px] tabular-nums opacity-85">
                    {resolvedUiMode.enabledCount}/{resolvedUiMode.totalCount}
                  </span>
                </button>
              )}
            </div>

            {/* Workspace Tabs */}
            <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setActiveTab('calculator')}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeTab === 'calculator'
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                <span>Kalkulator</span>
                {cartFiles.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums opacity-90">
                    ({cartFiles.length})
                  </span>
                )}
              </button>
              {uiVisibility.tab_pricing && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pricing')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    activeTab === 'pricing'
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Harga &amp; Toko</span>
                </button>
              )}
              {uiVisibility.tab_history && (
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    activeTab === 'history'
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Riwayat</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({quotes.length})
                  </span>
                </button>
              )}
              {uiVisibility.tab_customers && (
                <button
                  type="button"
                  onClick={() => setActiveTab('customers')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    activeTab === 'customers'
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Pelanggan</span>
                  {entitlements.maxCustomers === 0 ? (
                    <Lock className="h-3 w-3 opacity-70" />
                  ) : (
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      ({customers.length})
                    </span>
                  )}
                </button>
              )}
              {uiVisibility.tab_analytics && (
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    activeTab === 'analytics'
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>Laporan</span>
                  {(entitlements.analyticsAccess === 'none' ||
                    (entitlements.analyticsAccess === 'full' && !ownerUnlocked)) && (
                    <Lock className="h-3 w-3 opacity-70" />
                  )}
                </button>
              )}
            </div>

            {/* Owner Mode Lock/Unlock Button */}
            {uiVisibility.header_owner_mode &&
              (entitlements.canUseOwnerPinAndHpp && ownerUnlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    setOwnerUnlocked(false);
                    toast('Mode Pemilik dikunci kembali.', 'info');
                  }}
                  title="Kunci Mode Pemilik agar HPP & Laba tidak tampil"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold whitespace-nowrap text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Pemilik Aktif</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenOwnerPinModal('unlock')}
                  title={
                    entitlements.canUseOwnerPinAndHpp
                      ? 'Buka Mode Pemilik dengan PIN rahasia'
                      : 'Khusus Paket Instansi / Percetakan'
                  }
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Lock className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Mode Pemilik</span>
                  {!entitlements.canUseOwnerPinAndHpp && (
                    <span className="text-[10.5px] font-medium text-indigo-600 dark:text-indigo-400">
                      Instansi
                    </span>
                  )}
                </button>
              ))}
          </div>
        </section>

        {/* Loading Initial Cloud Profiles */}
        {loadingProfiles ? (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="h-40 animate-pulse rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" />
              <div className="h-56 animate-pulse rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" />
            </div>
            <div className="h-96 animate-pulse rounded-xl border border-zinc-200 bg-white lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900" />
          </div>
        ) : activeTab === 'pricing' ? (
          <div className="mt-6">
            <PriceListSettingsTab
              profiles={profiles}
              activeProfileId={activeProfile?.id ?? ''}
              shopConfig={effectiveShopConfig}
              ownerUnlocked={ownerUnlocked}
              entitlements={entitlements}
              uiVisibility={uiVisibility}
              activeSection={routeSettingsSection}
              onSelectSection={handleSelectSettingsSection}
              onRequestUpgrade={openUpgradeModal}
              onSelectProfile={setActiveProfileId}
              onSaveProfile={handleSaveProfile}
              onCreateProfile={handleCreateProfile}
              onSetDefaultProfile={handleSetDefaultProfile}
              onDeleteProfile={handleDeleteProfile}
              onSaveShopConfig={handleSaveShopConfig}
              onRequestUnlockOwner={() => handleOpenOwnerPinModal('unlock')}
              onRequestChangePin={() =>
                handleOpenOwnerPinModal(
                  effectiveShopConfig?.ownerPinHash ? 'change' : 'setup'
                )
              }
              onToast={toast}
            />
          </div>
        ) : activeTab === 'history' ? (
          <div className="mt-6">
            <QuoteHistoryTab
              quotes={quotes}
              loading={loadingQuotes}
              shopConfig={effectiveShopConfig}
              ownerUnlocked={ownerUnlocked}
              entitlements={entitlements}
              uiVisibility={uiVisibility}
              onRequestUpgrade={openUpgradeModal}
              onUpdateStatus={handleUpdateQuoteStatus}
              onUpdatePayment={handleUpdateQuotePayment}
              onDeleteQuote={handleDeleteQuote}
              onOpenThermalReceipt={(q) => {
                if (!entitlements.canUseThermalReceipt) {
                  openUpgradeModal('thermal_receipt');
                  return;
                }
                setThermalModalQuote(q);
              }}
              onReorderQuote={handleReorderQuote}
              onToast={toast}
            />
          </div>
        ) : activeTab === 'customers' ? (
          <div className="mt-6">
            <CustomersTab
              ownerId={user?.uid ?? ''}
              customers={customers}
              profiles={profiles}
              entitlements={entitlements}
              onRequestUpgrade={openUpgradeModal}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onSelectForCheckout={handleSelectCustomerForCheckout}
            />
          </div>
        ) : activeTab === 'analytics' ? (
          <div className="mt-6">
            <OwnerAnalyticsTab
              ownerUnlocked={ownerUnlocked}
              hasPinConfigured={Boolean(effectiveShopConfig?.ownerPinHash)}
              quotes={quotes}
              entitlements={entitlements}
              uiVisibility={uiVisibility}
              onRequestUpgrade={openUpgradeModal}
              onRequestUnlock={() => handleOpenOwnerPinModal('unlock')}
              onLockOwner={() => {
                setOwnerUnlocked(false);
                toast('Mode Pemilik dikunci kembali.', 'info');
              }}
            />
          </div>
        ) : (
          /* TAB 1: CALCULATOR & CART */
          <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* LEFT COLUMN: Google Drive Status + Upload Zone + File Queue */}
            <div className="space-y-4 lg:col-span-8">
              {/* Google Drive DOCX -> PDF Status Strip */}
              <div className="flex flex-col gap-2.5 rounded-xl border border-zinc-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex min-w-0 items-start gap-2.5">
                  {workspaceAuth.accessToken ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <svg
                      viewBox="0 0 48 48"
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  )}
                  <div className="min-w-0 text-xs">
                    {workspaceAuth.accessToken ? (
                      <>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          Konversi DOCX &amp; PPTX → PDF via Google Drive Aktif
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                          Terhubung sebagai{' '}
                          <span className="font-medium text-zinc-700 dark:text-zinc-300">
                            {workspaceAuth.connectedEmail || user?.email || 'Akun Google'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>DOCX &amp; PPTX dikonversi ke PDF otomatis sebelum pemindaian warna</span>
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          Hubungkan Google Drive untuk Konversi DOCX &amp; PPTX → PDF Otomatis
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                          <strong>PDF &amp; Gambar</strong> langsung dipindai lokal · <strong>DOCX &amp; PPTX</strong> memerlukan Google Drive agar jumlah halaman presisi
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {workspaceAuth.accessToken ? (
                    <>
                      {sessionTempDriveFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCleanupModalOpen(true)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 text-xs font-medium whitespace-nowrap text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 dark:hover:bg-amber-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Bersihkan Drive ({sessionTempDriveFiles.length})</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDisconnectGoogleDrive}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium whitespace-nowrap text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Putus Sesi</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={connectingDrive}
                      onClick={() => void handleConnectGoogleDrive(pendingDocxFiles.length > 0)}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 text-xs font-semibold whitespace-nowrap text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
                    >
                      {connectingDrive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                      ) : (
                        <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                      )}
                      <span>
                        {connectingDrive ? 'Menghubungkan...' : 'Hubungkan Google Drive'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Strict DOCX Conversion Error / Auth Required Banner */}
              {docxErrorBanner && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <div className="space-y-2">
                        <p className="leading-relaxed font-medium">{docxErrorBanner.message}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          {docxErrorBanner.kind === 'auth_required' && (
                            <button
                              type="button"
                              disabled={connectingDrive}
                              onClick={() =>
                                void handleConnectGoogleDrive(pendingDocxFiles.length > 0)
                              }
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
                            >
                              {connectingDrive && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>
                                {pendingDocxFiles.length > 0
                                  ? `Hubungkan Google Drive & Konversi (${pendingDocxFiles.length} DOCX)`
                                  : 'Hubungkan Google Drive'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-900 transition-colors hover:bg-rose-50 dark:border-rose-800 dark:bg-zinc-900 dark:text-rose-200 dark:hover:bg-rose-950/50"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>Unggah File PDF</span>
                          </button>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Tutup peringatan"
                      onClick={() => {
                        setDocxErrorBanner(null);
                        setPendingDocxFiles([]);
                      }}
                      className="rounded p-1 text-rose-700 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files?.length) {
                    void processUploadedFiles(e.dataTransfer.files);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/30'
                    : 'border-zinc-300 bg-white hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-indigo-500'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.pptx,.jpg,.jpeg,.png,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void processUploadedFiles(e.target.files);
                    }
                    e.target.value = '';
                  }}
                  className="hidden"
                />

                {analyzingFileName ? (
                  <div className="mx-auto max-w-md space-y-3 py-2">
                    <div className="flex items-center justify-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="truncate">Memproses: {analyzingFileName}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all"
                        style={{
                          width: `${
                            analysisProgress && analysisProgress.totalPages > 0
                              ? Math.max(
                                  8,
                                  Math.round(
                                    (analysisProgress.currentPage /
                                      analysisProgress.totalPages) *
                                      100
                                  )
                                )
                              : 16
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                      <span>{analysisProgress?.stage || 'Memproses...'}</span>
                      <button
                        type="button"
                        onClick={handleCancelAnalysis}
                        className="font-medium text-rose-600 hover:underline dark:text-rose-400"
                      >
                        Batalkan
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                      <Upload className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Tarik &amp; lepaskan PDF, DOCX, PPTX, atau Gambar (JPG/PNG/WebP)
                      </p>
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        PDF &amp; Gambar dipindai lokal instan · DOCX &amp; PPTX dikonversi ke PDF via Google Drive + auto-deteksi ukuran kertas
                      </p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Pilih File PDF / DOCX / PPTX / Gambar</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 1-Click Package Presets Bar */}
              {uiVisibility.calc_quick_presets &&
                effectiveShopConfig &&
                effectiveShopConfig.packagePresets.length > 0 && (
                <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Preset Paket Cepat 1-Klik</span>
                    </div>
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                      Terapkan ke semua file di keranjang
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {effectiveShopConfig.packagePresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={cartFiles.length === 0}
                        onClick={() => handleApplyPackagePreset(preset)}
                        title={preset.description}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium whitespace-nowrap text-zinc-800 transition-colors hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300"
                      >
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Cart File Items */}
              {cartFiles.length === 0 ? (
                <div className="rounded-xl border border-zinc-200 bg-white px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
                  <FileText className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-700" />
                  <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Keranjang dokumen masih kosong
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Unggah file PDF, DOCX, PPTX, atau foto pelanggan di atas. Sistem otomatis mendeteksi ukuran kertas,
                    cakupan warna, dan menghitung harga sesuai profil{' '}
                    <strong>{activeProfile?.name}</strong>.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {cartFiles.map((item, idx) => {
                    const res = calc?.files[idx];
                    if (!res || !activeProfile) return null;
                    const servicesOpen = Boolean(expandedServicesMap[item.id]);
                    const activeServiceCount =
                      (item.coverOptionId && item.coverOptionId !== 'cover_none' ? 1 : 0) +
                      item.finishingIds.length +
                      item.cuttingSelections.length +
                      item.editSelections.length;

                    return (
                      <article
                        key={item.id}
                        className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        {/* File Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-zinc-800">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                {idx + 1}.
                              </span>
                              <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {item.fileName}
                              </h3>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                              <span className="font-mono uppercase">
                                {item.conversionSource === 'google_drive_pdf'
                                  ? `${item.fileType.toUpperCase()} → PDF`
                                  : item.conversionSource === 'image_pdf'
                                    ? 'GAMBAR → PDF'
                                    : item.fileType}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatBytes(item.fileSizeBytes)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{item.pages.length} halaman</span>
                              {item.detectedPaperName && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.detectedPaperName}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {res.sideTierCounts.bw} BW
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-sky-700 dark:text-sky-400">
                                {res.sideTierCounts.color_low} ≤30%
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 dark:text-amber-400">
                                {res.sideTierCounts.color_mid} ≤60%
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-rose-700 dark:text-rose-400">
                                {res.sideTierCounts.color_high} &gt;60%
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {uiVisibility.calc_apply_all && cartFiles.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleApplyFileSettingsToAll(item)}
                                title={
                                  entitlements.canApplyToAll
                                    ? 'Terapkan kertas, sisi, kualitas, N-up, rangkap, cover & jilid file ini ke semua file lain'
                                    : 'Tersedia di Paket Pro & Instansi'
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                              >
                                {entitlements.canApplyToAll ? (
                                  <CopyCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                ) : (
                                  <Lock className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                                )}
                                <span>Terapkan ke Semua</span>
                              </button>
                            )}
                            {item.convertedPdfBlob && (
                              <button
                                type="button"
                                onClick={() => handleDownloadConvertedPdf(item)}
                                title="Unduh file PDF hasil konversi untuk langsung dicetak"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold whitespace-nowrap text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                              >
                                <FileDown className="h-3.5 w-3.5" />
                                <span>Unduh PDF</span>
                              </button>
                            )}
                            {uiVisibility.calc_ai_optimize && (
                              <button
                                type="button"
                                disabled={Boolean(analyzingAiFileId)}
                                onClick={() => void handleAnalyzeFileWithAi(item)}
                                title={
                                  entitlements.canUseAiDocumentAnalysis
                                    ? 'Pindai dokumen dengan AI untuk filter salah warna, cek halaman kosong, rekomendasi cetak, dan catatan SPK'
                                    : 'Fitur Analisis AI khusus Paket Pro & Instansi'
                                }
                                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-60 ${
                                  entitlements.canUseAiDocumentAnalysis
                                    ? 'border-indigo-300 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70'
                                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                                }`}
                              >
                                {analyzingAiFileId === item.id ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    <span>Menganalisis AI...</span>
                                  </>
                                ) : entitlements.canUseAiDocumentAnalysis ? (
                                  <>
                                    <Sparkles className="h-3.5 w-3.5" />
                                    <span>
                                      {item.aiAnalysis ? 'Analisis Ulang AI' : 'Optimalkan dengan AI'}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                                    <span>Optimalkan AI (Pro)</span>
                                  </>
                                )}
                              </button>
                            )}
                            {uiVisibility.calc_page_inspector && (
                              <button
                                type="button"
                                onClick={() => setInspectFileId(item.id)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium whitespace-nowrap text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Rincian Halaman</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeCartFile(item.id)}
                              title="Hapus file dari keranjang"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-rose-600 transition-colors hover:bg-rose-50 dark:border-zinc-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Google Drive Converted PDF Info Bar */}
                        {item.conversionSource === 'google_drive_pdf' && (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[11px] text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200">
                            <div className="flex min-w-0 items-center gap-2">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span className="truncate">
                                <strong>
                                  {item.fileType === 'pptx'
                                    ? 'PPTX terkonversi ke PDF via Google Drive'
                                    : 'DOCX terkonversi ke PDF via Google Drive'}
                                </strong>
                                <span aria-hidden="true"> · </span>
                                <span>Jumlah halaman &amp; warna dipindai dari PDF hasil konversi</span>
                                {item.detectedPaperSizeMm && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono tabular-nums">
                                      {item.detectedPaperName} ({item.detectedPaperSizeMm})
                                    </span>
                                  </>
                                )}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Mixed Paper Size / Orientation Preflight Warning */}
                        {uiVisibility.calc_preflight_warning &&
                          item.preflight &&
                          (item.preflight.hasMixedSizes ||
                            item.preflight.hasMixedOrientation) &&
                          (entitlements.fullMixedPaperPreflight ? (
                            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                              <span>
                                <strong>Preflight Kertas Campuran:</strong>{' '}
                                {item.preflight.warningMessage}
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openUpgradeModal('mixed_paper_preflight')}
                              className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-left text-[11px] text-amber-950 transition-colors hover:bg-amber-100/70 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                            >
                              <span className="flex items-center gap-2">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                <span>
                                  <strong>Terdeteksi ukuran/orientasi campuran.</strong> Lihat detail preflight di Paket Pro.
                                </span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300">
                                <Lock className="h-3 w-3" />
                                Pro
                              </span>
                            </button>
                          ))}

                        {/* Operator Smart Split PDF & Copyable Page Ranges Bar */}
                        {uiVisibility.calc_smart_split &&
                          (res.bwPageNumbers.length > 0 || res.colorPageNumbers.length > 0) && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/80 px-3 py-2 text-[11px] dark:border-zinc-800 dark:bg-zinc-950/70">
                            <span className="inline-flex items-center gap-1 font-semibold text-zinc-700 dark:text-zinc-300">
                              <Split className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                              Alat Operator:
                              {!entitlements.canSmartSplitPdf && (
                                <span className="ml-0.5 inline-flex items-center gap-0.5 font-medium text-indigo-600 dark:text-indigo-400">
                                  <Lock className="h-2.5 w-2.5" />
                                  Pro
                                </span>
                              )}
                            </span>

                            {res.bwPageNumbers.length > 0 && (
                              <div className="inline-flex flex-wrap items-center gap-1">
                                {item.sourcePdfBytes && (
                                  <button
                                    type="button"
                                    disabled={splittingKey === `${item.id}_BW`}
                                    onClick={() =>
                                      void handleSmartSplitPdf(item, 'BW', res.bwPageNumbers)
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2 font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                                  >
                                    {splittingKey === `${item.id}_BW` ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : entitlements.canSmartSplitPdf ? (
                                      <FileDown className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                                    )}
                                    <span>PDF BW ({res.bwPageNumbers.length})</span>
                                  </button>
                                )}
                                {res.bwPageRangeSummary && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyPageRanges('BW', res.bwPageRangeSummary)
                                    }
                                    title={
                                      entitlements.canSmartSplitPdf
                                        ? `Salin rentang halaman BW: ${res.bwPageRangeSummary}`
                                        : 'Salin rentang halaman khusus Paket Pro & Instansi'
                                    }
                                    className="inline-flex h-7 max-w-[190px] items-center gap-1 truncate rounded-md border border-zinc-200 bg-white px-2 font-mono text-[10.5px] text-zinc-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-indigo-300"
                                  >
                                    {entitlements.canSmartSplitPdf ? (
                                      <Copy className="h-3 w-3 shrink-0" />
                                    ) : (
                                      <Lock className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />
                                    )}
                                    <span className="truncate">BW: {res.bwPageRangeSummary}</span>
                                  </button>
                                )}
                              </div>
                            )}

                            {res.colorPageNumbers.length > 0 && (
                              <div className="inline-flex flex-wrap items-center gap-1">
                                {item.sourcePdfBytes && (
                                  <button
                                    type="button"
                                    disabled={splittingKey === `${item.id}_Warna`}
                                    onClick={() =>
                                      void handleSmartSplitPdf(item, 'Warna', res.colorPageNumbers)
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                                  >
                                    {splittingKey === `${item.id}_Warna` ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : entitlements.canSmartSplitPdf ? (
                                      <FileDown className="h-3 w-3" />
                                    ) : (
                                      <Lock className="h-3 w-3" />
                                    )}
                                    <span>PDF Warna ({res.colorPageNumbers.length})</span>
                                  </button>
                                )}
                                {res.colorPageRangeSummary && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyPageRanges('Warna', res.colorPageRangeSummary)
                                    }
                                    title={
                                      entitlements.canSmartSplitPdf
                                        ? `Salin rentang halaman Warna: ${res.colorPageRangeSummary}`
                                        : 'Salin rentang halaman khusus Paket Pro & Instansi'
                                    }
                                    className="inline-flex h-7 max-w-[190px] items-center gap-1 truncate rounded-md border border-zinc-200 bg-white px-2 font-mono text-[10.5px] text-zinc-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-indigo-300"
                                  >
                                    {entitlements.canSmartSplitPdf ? (
                                      <Copy className="h-3 w-3 shrink-0" />
                                    ) : (
                                      <Lock className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />
                                    )}
                                    <span className="truncate">
                                      Warna: {res.colorPageRangeSummary}
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Expandable AI Document Analysis Summary Panel */}
                        {item.aiAnalysis && activeProfile && (
                          <AiAnalysisPanel
                            file={item}
                            profile={activeProfile}
                            onApplyAll={handleApplyAllAi}
                            onRevertAll={handleRevertAi}
                            onToggleColorSuggestion={handleToggleAiColor}
                            onApplyAllColors={handleApplyAllAiColors}
                            onApplyBlankExclusions={handleApplyAiBlanks}
                            onApplyRecommendation={handleApplyAiRec}
                            onApplySpkNote={handleApplyAiSpkNote}
                            onCopySpkNote={handleCopyAiSpkNote}
                          />
                        )}

                        {/* Core Print Controls Grid */}
                        <div
                          className={`mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 ${
                            uiVisibility.calc_file_quality_nup ? 'xl:grid-cols-3' : 'xl:grid-cols-2'
                          }`}
                        >
                          {/* Paper Type */}
                          <label className="space-y-1 text-xs">
                            <span className="font-medium text-zinc-600 dark:text-zinc-400">
                              Jenis &amp; Ukuran Kertas
                            </span>
                            <select
                              value={item.paperTypeId}
                              onChange={(e) =>
                                updateCartFile(item.id, (it) => ({
                                  ...it,
                                  paperTypeId: e.target.value,
                                }))
                              }
                              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                            >
                              {activeProfile.paperTypes.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.sizeLabel})
                                </option>
                              ))}
                            </select>
                          </label>

                          {/* Side Mode */}
                          <div className="space-y-1 text-xs">
                            <span className="block font-medium text-zinc-600 dark:text-zinc-400">
                              Sisi Cetak {item.nupLayoutId === 'booklet' ? '(Auto Dupleks)' : ''}
                            </span>
                            <div className="grid h-9 grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-950">
                              {(['simplex', 'duplex'] as PrintSideMode[]).map((mode) => {
                                const disabled =
                                  item.nupLayoutId === 'booklet' && mode === 'simplex';
                                const active = res.effectiveSideMode === mode;
                                return (
                                  <button
                                    key={mode}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() =>
                                      updateCartFile(item.id, (it) => ({
                                        ...it,
                                        sideMode: mode,
                                      }))
                                    }
                                    className={`rounded-md text-xs font-semibold transition-colors disabled:opacity-40 ${
                                      active
                                        ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                                    }`}
                                  >
                                    {mode === 'simplex' ? 'Satu Sisi' : 'Dupleks'}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {uiVisibility.calc_file_quality_nup && (
                            <>
                              {/* Print Quality */}
                              <label className="space-y-1 text-xs">
                                <span className="font-medium text-zinc-600 dark:text-zinc-400">
                                  Kualitas Cetak
                                </span>
                                <select
                                  value={item.printQualityId}
                                  onChange={(e) =>
                                    updateCartFile(item.id, (it) => ({
                                      ...it,
                                      printQualityId: e.target.value as PrintQualityId,
                                    }))
                                  }
                                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                                >
                                  {activeProfile.printQualityOptions.map((q) => (
                                    <option key={q.id} value={q.id}>
                                      {q.label}
                                      {q.surchargeValue > 0
                                        ? q.surchargeType === 'percent'
                                          ? ` (+${q.surchargeValue}%)`
                                          : ` (+${formatIdr(q.surchargeValue)}/sisi)`
                                        : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              {/* N-up Layout */}
                              <label className="space-y-1 text-xs">
                                <span className="font-medium text-zinc-600 dark:text-zinc-400">
                                  Tata Letak N-up / Booklet
                                </span>
                                <select
                                  value={item.nupLayoutId}
                                  onChange={(e) => {
                                    const nextNup = e.target.value as NupLayoutId;
                                    updateCartFile(item.id, (it) => ({
                                      ...it,
                                      nupLayoutId: nextNup,
                                      sideMode: nextNup === 'booklet' ? 'duplex' : it.sideMode,
                                    }));
                                  }}
                                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                                >
                                  {activeProfile.nupOptions.map((n) => (
                                    <option key={n.id} value={n.id}>
                                      {n.label}
                                      {n.extraFeeIdr > 0
                                        ? ` (+${formatIdr(n.extraFeeIdr)}${n.extraFeeType === 'per_side' ? '/sisi' : '/dok'})`
                                        : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </>
                          )}

                          {/* Page Range */}
                          <div className="space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-zinc-600 dark:text-zinc-400">
                                Rentang Halaman
                              </span>
                              <div className="flex items-center gap-1.5 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCartFile(item.id, (it) => ({
                                      ...it,
                                      pageRangeInput: '',
                                    }))
                                  }
                                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  Semua
                                </button>
                                <span className="text-zinc-300 dark:text-zinc-700">/</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCartFile(item.id, (it) => ({
                                      ...it,
                                      pageRangeInput: 'ganjil',
                                    }))
                                  }
                                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  Ganjil
                                </button>
                                <span className="text-zinc-300 dark:text-zinc-700">/</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateCartFile(item.id, (it) => ({
                                      ...it,
                                      pageRangeInput: 'genap',
                                    }))
                                  }
                                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  Genap
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              value={item.pageRangeInput}
                              onChange={(e) =>
                                updateCartFile(item.id, (it) => ({
                                  ...it,
                                  pageRangeInput: e.target.value,
                                }))
                              }
                              placeholder={`Semua (1-${item.pages.length}) atau mis. 1-5, 8`}
                              className={`h-9 w-full rounded-lg border bg-white px-2.5 font-mono text-xs focus:outline-none dark:bg-zinc-950 ${
                                res.pageRangeError
                                  ? 'border-rose-500 text-rose-700 dark:text-rose-400'
                                  : 'border-zinc-200 text-zinc-900 focus:border-indigo-500 dark:border-zinc-700 dark:text-zinc-100'
                              }`}
                            />
                            {res.pageRangeError && (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                                {res.pageRangeError}
                              </p>
                            )}
                          </div>

                          {/* Copies */}
                          <label className="space-y-1 text-xs">
                            <span className="font-medium text-zinc-600 dark:text-zinc-400">
                              Jumlah Rangkap (Copy)
                            </span>
                            <div className="flex h-9 items-center">
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartFile(item.id, (it) => ({
                                    ...it,
                                    copies: Math.max(1, it.copies - 1),
                                  }))
                                }
                                className="flex h-9 w-9 items-center justify-center rounded-l-lg border border-r-0 border-zinc-200 bg-zinc-50 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={9999}
                                value={item.copies}
                                onChange={(e) =>
                                  updateCartFile(item.id, (it) => ({
                                    ...it,
                                    copies: Math.max(
                                      1,
                                      Math.min(9999, Math.floor(Number(e.target.value) || 1))
                                    ),
                                  }))
                                }
                                className="h-9 w-full border border-zinc-200 bg-white text-center font-mono text-xs font-semibold tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateCartFile(item.id, (it) => ({
                                    ...it,
                                    copies: Math.min(9999, it.copies + 1),
                                  }))
                                }
                                className="flex h-9 w-9 items-center justify-center rounded-r-lg border border-l-0 border-zinc-200 bg-zinc-50 text-sm font-bold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                              >
                                +
                              </button>
                            </div>
                          </label>
                        </div>

                        {/* Expandable Cover, Finishing, Cutting & Edit Services per File */}
                        {(uiVisibility.calc_file_cover_finishing ||
                          uiVisibility.calc_file_cutting_edit) && (
                          <div className="mt-3.5 border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedServicesMap((prev) => ({
                                  ...prev,
                                  [item.id]: !prev[item.id],
                                }))
                              }
                              className="flex w-full items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:bg-zinc-950/70 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
                            >
                              <span className="flex items-center gap-2">
                                <BookOpen className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span>
                                  {uiVisibility.calc_file_cover_finishing &&
                                  uiVisibility.calc_file_cutting_edit
                                    ? 'Cover Jilid, Finishing, Jasa Potong & Edit File'
                                    : uiVisibility.calc_file_cover_finishing
                                      ? 'Cover Jilid & Finishing'
                                      : 'Jasa Potong & Edit File'}
                                  {activeServiceCount > 0
                                    ? ` · ${activeServiceCount} aktif (${formatIdr(res.servicesSubtotalIdr)})`
                                    : ''}
                                </span>
                              </span>
                              {servicesOpen ? (
                                <ChevronUp className="h-4 w-4 text-zinc-400" />
                              ) : (
                                <ChevronDown className="h-4 w-4 text-zinc-400" />
                              )}
                            </button>

                            {servicesOpen && (
                              <div
                                className={`mt-3 grid grid-cols-1 gap-4 rounded-lg border border-zinc-200 bg-zinc-50/40 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/40 ${
                                  uiVisibility.calc_file_cover_finishing &&
                                  uiVisibility.calc_file_cutting_edit
                                    ? 'md:grid-cols-2'
                                    : 'md:grid-cols-1'
                                }`}
                              >
                                {/* Cover & Finishing */}
                                {uiVisibility.calc_file_cover_finishing && (
                                  <div className="space-y-3">
                                <label className="block space-y-1 text-xs">
                                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                    Cover Jilid (Mika / Bufalo / Hardcover)
                                  </span>
                                  <select
                                    value={item.coverOptionId}
                                    onChange={(e) =>
                                      updateCartFile(item.id, (it) => ({
                                        ...it,
                                        coverOptionId: e.target.value,
                                      }))
                                    }
                                    className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                                  >
                                    {activeProfile.coverOptions.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name}{' '}
                                        {c.priceIdr > 0
                                          ? `(${formatIdr(c.priceIdr)}/dok)`
                                          : '(Gratis)'}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <div className="space-y-1.5">
                                  <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                    Jilid &amp; Finishing
                                  </span>
                                  <div className="space-y-1.5">
                                    {activeProfile.finishingOptions.map((fin) => {
                                      const checked = item.finishingIds.includes(fin.id);
                                      return (
                                        <label
                                          key={fin.id}
                                          className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                                        >
                                          <span className="flex items-center gap-2">
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() =>
                                                handleToggleFinishing(item.id, fin.id)
                                              }
                                              className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span>{fin.name}</span>
                                          </span>
                                          <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                            {formatIdr(fin.priceIdr)}/
                                            {fin.unit === 'per_sheet' ? 'lbr' : 'dok'}
                                          </span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                                  </div>
                                )}

                                {/* Cutting & Edit per File */}
                                {uiVisibility.calc_file_cutting_edit && (
                                  <div className="space-y-3">
                                <div className="space-y-1.5">
                                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                    <Scissors className="h-3.5 w-3.5 text-zinc-500" />
                                    <span>Jasa Potong Kertas</span>
                                  </span>
                                  <div className="space-y-1.5">
                                    {activeProfile.cuttingOptions.map((cut) => {
                                      const sel = item.cuttingSelections.find(
                                        (s) => s.optionId === cut.id
                                      );
                                      return (
                                        <div
                                          key={cut.id}
                                          className="flex items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                                        >
                                          <label className="flex cursor-pointer items-center gap-2">
                                            <input
                                              type="checkbox"
                                              checked={Boolean(sel)}
                                              onChange={() =>
                                                handleToggleServiceSelection(
                                                  item.id,
                                                  'cuttingSelections',
                                                  cut.id
                                                )
                                              }
                                              className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span>{cut.name}</span>
                                          </label>
                                          <div className="flex items-center gap-1.5">
                                            {sel && (
                                              <input
                                                type="number"
                                                min={1}
                                                max={999}
                                                value={sel.quantity}
                                                onChange={(e) =>
                                                  handleServiceQtyChange(
                                                    item.id,
                                                    'cuttingSelections',
                                                    cut.id,
                                                    Number(e.target.value)
                                                  )
                                                }
                                                className="h-6 w-12 rounded border border-zinc-200 bg-white px-1 text-center font-mono text-[11px] tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                                              />
                                            )}
                                            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                              {formatIdr(cut.priceIdr)}/
                                              {cut.unit === 'per_sheet'
                                                ? 'lbr'
                                                : cut.unit === 'per_order'
                                                  ? 'pkt'
                                                  : 'dok'}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                <div className="space-y-1.5 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                    <Wrench className="h-3.5 w-3.5 text-zinc-500" />
                                    <span>Jasa Edit / Rapikan File</span>
                                  </span>
                                  <div className="space-y-1.5">
                                    {activeProfile.editServiceOptions.map((ed) => {
                                      const sel = item.editSelections.find(
                                        (s) => s.optionId === ed.id
                                      );
                                      return (
                                        <div
                                          key={ed.id}
                                          className="flex items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                                        >
                                          <label className="flex cursor-pointer items-center gap-2">
                                            <input
                                              type="checkbox"
                                              checked={Boolean(sel)}
                                              onChange={() =>
                                                handleToggleServiceSelection(
                                                  item.id,
                                                  'editSelections',
                                                  ed.id
                                                )
                                              }
                                              className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span>{ed.name}</span>
                                          </label>
                                          <div className="flex items-center gap-1.5">
                                            {sel && (
                                              <input
                                                type="number"
                                                min={1}
                                                max={999}
                                                value={sel.quantity}
                                                onChange={(e) =>
                                                  handleServiceQtyChange(
                                                    item.id,
                                                    'editSelections',
                                                    ed.id,
                                                    Number(e.target.value)
                                                  )
                                                }
                                                className="h-6 w-12 rounded border border-zinc-200 bg-white px-1 text-center font-mono text-[11px] tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                                              />
                                            )}
                                            <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                              {formatIdr(ed.priceIdr)}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* File Subtotal Footer */}
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800">
                          <div className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                            <span>{res.selectedPagesCount} hal. dipilih</span>
                            <span className="mx-1.5">·</span>
                            <span>{res.printSidesPerCopy} sisi/rangkap</span>
                            <span className="mx-1.5">·</span>
                            <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                              {res.totalPhysicalSheets} lembar fisik
                            </strong>
                            {res.qualitySurchargePerCopyIdr > 0 && (
                              <>
                                <span className="mx-1.5">·</span>
                                <span>
                                  Kualitas +{formatIdr(res.qualitySurchargePerCopyIdr * res.copies)}
                                </span>
                              </>
                            )}
                            {res.nupExtraFeePerCopyIdr > 0 && (
                              <>
                                <span className="mx-1.5">·</span>
                                <span>
                                  N-up +{formatIdr(res.nupExtraFeePerCopyIdr * res.copies)}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              Subtotal File:
                            </span>
                            <span className="font-mono text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                              {formatIdr(res.fileTotalIdr)}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Sticky Cashier & Order Summary Panel */}
            <aside className="space-y-4 lg:sticky lg:top-20 lg:col-span-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                {/* Active Profile Switcher */}
                {uiVisibility.calc_profile_switcher && (
                  <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-3.5 dark:border-zinc-800">
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="active-price-profile"
                        className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400"
                      >
                        Profil Daftar Harga Aktif
                      </label>
                      <select
                        id="active-price-profile"
                        value={activeProfile?.id ?? ''}
                        onChange={(e) => setActiveProfileId(e.target.value)}
                        className="mt-1 h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 text-xs font-semibold text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                      >
                        {profiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.isDefault ? ' (Default)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    {uiVisibility.tab_pricing && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('pricing')}
                        title="Atur daftar harga"
                        className="mt-5 inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Customer Info with Live Directory Autocomplete */}
                {uiVisibility.checkout_customer_fields && (
                  <div className={`${uiVisibility.calc_profile_switcher ? 'mt-4' : ''} space-y-2.5`}>
                  <div className="relative">
                    <input
                      type="text"
                      maxLength={120}
                      value={customerName}
                      onFocus={() => setCustomerDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setCustomerDropdownOpen(false), 160)}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        setSelectedCustomerId('');
                        setCustomerDropdownOpen(true);
                      }}
                      placeholder="Nama Pelanggan / Cari di Daftar Pelanggan..."
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    {customerDropdownOpen && customerSuggestions.length > 0 && (
                      <div className="absolute right-0 left-0 z-20 mt-1 max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                        {customerSuggestions.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectCustomerForCheckout(c);
                            }}
                            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-indigo-50 dark:hover:bg-zinc-800"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                                {c.name}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400">
                                {CUSTOMER_TYPE_META[c.customerType]}
                                {c.phone ? ` · ${c.phone}` : ''}
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[10.5px] text-indigo-600 dark:text-indigo-400">
                              {c.totalOrders}×
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      maxLength={40}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="No. WA (0812...)"
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    />
                    <select
                      aria-label="Kategori pelanggan"
                      value={customerType}
                      onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                      className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    >
                      <option value="umum">Umum</option>
                      <option value="mahasiswa">Mahasiswa</option>
                      <option value="reseller">Reseller</option>
                      <option value="instansi">Instansi</option>
                    </select>
                  </div>

                  <input
                    type="text"
                    maxLength={400}
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Catatan order / instruksi operator (opsional)"
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                  </div>
                )}

                {/* Order-Level Extra Services (Cutting / Edit / Custom) */}
                {uiVisibility.calc_order_extras && activeProfile && (
                  <div className="mt-4 space-y-2 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
                    <span className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                      Jasa Tambahan Order (Potong / Edit Gabungan)
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            handleAddOrderExtraFromOption('cutting', e.target.value);
                            e.target.value = '';
                          }
                        }}
                        className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                      >
                        <option value="">+ Jasa Potong...</option>
                        {activeProfile.cuttingOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({formatIdr(c.priceIdr)})
                          </option>
                        ))}
                      </select>
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            handleAddOrderExtraFromOption('edit', e.target.value);
                            e.target.value = '';
                          }
                        }}
                        className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                      >
                        <option value="">+ Jasa Edit...</option>
                        {activeProfile.editServiceOptions.map((ed) => (
                          <option key={ed.id} value={ed.id}>
                            {ed.name} ({formatIdr(ed.priceIdr)})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Inline custom edit/service fee */}
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={customExtraLabel}
                        onChange={(e) => setCustomExtraLabel(e.target.value)}
                        placeholder="Jasa kustom (mis. Ketik ulang)"
                        className="h-8 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={customExtraPrice}
                        onChange={(e) => setCustomExtraPrice(e.target.value)}
                        placeholder="Rp"
                        className="h-8 w-20 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-[11px] tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomOrderExtra}
                        title="Tambah jasa kustom"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {orderExtras.length > 0 && (
                      <div className="space-y-1 pt-1">
                        {orderExtras.map((ex) => (
                          <div
                            key={ex.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5 text-[11px] dark:bg-zinc-950"
                          >
                            <span className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                              {ex.label}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={999}
                                value={ex.quantity}
                                onChange={(e) => {
                                  const qty = Math.max(1, Math.floor(Number(e.target.value) || 1));
                                  setOrderExtras((prev) =>
                                    prev.map((item) =>
                                      item.id === ex.id ? { ...item, quantity: qty } : item
                                    )
                                  );
                                }}
                                className="h-6 w-11 rounded border border-zinc-200 bg-white px-1 text-center font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                              />
                              <span className="font-mono font-semibold tabular-nums">
                                {formatIdr(ex.unitPriceIdr * ex.quantity)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setOrderExtras((prev) =>
                                    prev.filter((item) => item.id !== ex.id)
                                  )
                                }
                                className="text-zinc-400 hover:text-rose-500"
                                aria-label="Hapus layanan tambahan"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Order Modifiers: Express, Manual Cashier Discount, PPN */}
                {(uiVisibility.checkout_express ||
                  uiVisibility.checkout_ppn ||
                  uiVisibility.checkout_manual_discount) && (
                  <div className="mt-4 space-y-2.5 border-t border-zinc-200 pt-3.5 text-xs dark:border-zinc-800">
                    {(uiVisibility.checkout_express || uiVisibility.checkout_ppn) && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {uiVisibility.checkout_express && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                            <input
                              type="checkbox"
                              checked={expressEnabled}
                              onChange={(e) => {
                                if (!entitlements.canUseExpressFee) {
                                  openUpgradeModal('express_fee');
                                  return;
                                }
                                setExpressEnabled(e.target.checked);
                              }}
                              className="h-3.5 w-3.5 rounded border-zinc-300 text-amber-600 focus:ring-amber-500"
                            />
                            <Zap className="h-3.5 w-3.5 text-amber-500" />
                            <span>
                              Express (
                              {orderModifiers.expressFeeType === 'percent'
                                ? `+${orderModifiers.expressFeeValue}%`
                                : `+${formatIdr(orderModifiers.expressFeeValue)}`}
                              )
                            </span>
                            {!entitlements.canUseExpressFee && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                <Lock className="h-2.5 w-2.5" />
                                Pro
                              </span>
                            )}
                          </label>
                        )}

                        {uiVisibility.checkout_ppn && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                            <input
                              type="checkbox"
                              checked={ppnEnabled}
                              onChange={(e) => {
                                if (!entitlements.canUsePpnTax) {
                                  openUpgradeModal('ppn_tax');
                                  return;
                                }
                                setPpnEnabled(e.target.checked);
                              }}
                              className="h-3.5 w-3.5 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>PPN {orderModifiers.ppnRatePct}%</span>
                            {!entitlements.canUsePpnTax && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                                <Lock className="h-2.5 w-2.5" />
                                Instansi
                              </span>
                            )}
                          </label>
                        )}
                      </div>
                    )}

                    {/* Manual Cashier Discount */}
                    {uiVisibility.checkout_manual_discount && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label="Tipe diskon kasir"
                            value={manualDiscountType}
                            onChange={(e) => {
                              const next = e.target.value as ManualDiscountType;
                              setManualDiscountType(next);
                              if (next === 'none') {
                                setManualDiscountValue('');
                                setManualDiscountNote('');
                              }
                            }}
                            className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                          >
                            <option value="none">Tanpa Diskon Kasir</option>
                            <option value="fixed">Diskon Kasir (Rp)</option>
                            <option value="percent">Diskon Kasir (%)</option>
                          </select>
                          {manualDiscountType !== 'none' && (
                            <input
                              type="number"
                              min={0}
                              max={manualDiscountType === 'percent' ? 100 : undefined}
                              step={manualDiscountType === 'percent' ? 1 : 500}
                              value={manualDiscountValue}
                              onChange={(e) => setManualDiscountValue(e.target.value)}
                              placeholder={manualDiscountType === 'percent' ? '%' : 'Rp'}
                              className="h-8 w-24 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-[11px] tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                            />
                          )}
                        </div>
                        {manualDiscountType !== 'none' && (
                          <input
                            type="text"
                            maxLength={120}
                            value={manualDiscountNote}
                            onChange={(e) => setManualDiscountNote(e.target.value)}
                            placeholder="Alasan diskon (mis. langganan, promo kampus)"
                            className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Payment Tracking & Estimated Finish */}
                {uiVisibility.checkout_payment_tracking && (
                  <div className="mt-4 space-y-2.5 border-t border-zinc-200 pt-3.5 text-xs dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                      Pembayaran &amp; Estimasi Selesai
                    </span>
                    {!entitlements.canTrackPayment && (
                      <button
                        type="button"
                        onClick={() => openUpgradeModal('payment_tracking')}
                        className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <Lock className="h-2.5 w-2.5" />
                        <span>Pro</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-950">
                    {(
                      [
                        ['unpaid', 'Belum'],
                        ['dp', 'DP'],
                        ['paid', 'Lunas'],
                      ] as Array<[PaymentStatus, string]>
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          if (!entitlements.canTrackPayment && st !== 'unpaid') {
                            openUpgradeModal('payment_tracking');
                            return;
                          }
                          setPaymentStatus(st);
                        }}
                        className={`h-7 rounded-md text-[11px] font-semibold transition-colors ${
                          paymentStatus === st
                            ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {entitlements.canTrackPayment ? (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Metode pembayaran"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="h-8 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                      >
                        <option value="cash">Tunai</option>
                        <option value="qris">QRIS</option>
                        <option value="transfer">Transfer Bank</option>
                      </select>
                      <input
                        type="datetime-local"
                        aria-label="Estimasi selesai"
                        value={estimatedFinishInput}
                        onChange={(e) => setEstimatedFinishInput(e.target.value)}
                        title="Estimasi waktu selesai order"
                        className="h-8 rounded-lg border border-zinc-200 bg-white px-2 font-mono text-[10.5px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openUpgradeModal('payment_tracking')}
                      className="flex w-full items-center justify-between rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2.5 py-2 text-[11px] text-zinc-600 transition-colors hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400"
                    >
                      <span>Lacak DP, Metode Bayar &amp; Estimasi Selesai</span>
                      <Lock className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    </button>
                  )}

                  {paymentStatus === 'dp' && calc && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-zinc-600 dark:text-zinc-400">Nominal DP (Rp)</span>
                        <button
                          type="button"
                          onClick={() =>
                            setDpAmountInput(String(Math.round(calc.grandTotalIdr * 0.5)))
                          }
                          className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          50%
                        </button>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={calc.grandTotalIdr}
                        step={500}
                        value={dpAmountInput}
                        onChange={(e) => setDpAmountInput(e.target.value)}
                        placeholder="Masukkan nominal DP"
                        className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-500 dark:text-zinc-400">Sisa Tagihan</span>
                        <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {formatIdr(
                            Math.max(
                              0,
                              calc.grandTotalIdr - Math.max(0, Math.round(Number(dpAmountInput) || 0))
                            )
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                  </div>
                )}

                {/* Financial Summary Ledger */}
                {calc && (
                  <div className="mt-4 space-y-2 border-t border-zinc-200 pt-4 text-xs dark:border-zinc-800">
                    <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                      <span>Volume Cetak</span>
                      <span className="font-mono font-medium text-zinc-900 tabular-nums dark:text-zinc-100">
                        {calc.totalFiles} file · {calc.totalPhysicalSheets} lembar
                      </span>
                    </div>
                    <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                      <span>Subtotal Cetak</span>
                      <span className="font-mono tabular-nums">
                        {formatIdr(calc.printSubtotalIdr)}
                      </span>
                    </div>
                    {calc.servicesSubtotalIdr > 0 && (
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>Cover, Jilid, Potong &amp; Edit File</span>
                        <span className="font-mono tabular-nums">
                          {formatIdr(calc.servicesSubtotalIdr)}
                        </span>
                      </div>
                    )}
                    {calc.orderExtrasSubtotalIdr > 0 && (
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>Jasa Tambahan Order</span>
                        <span className="font-mono tabular-nums">
                          {formatIdr(calc.orderExtrasSubtotalIdr)}
                        </span>
                      </div>
                    )}
                    {calc.wholesaleDiscountIdr > 0 && (
                      <div className="flex justify-between font-medium text-emerald-700 dark:text-emerald-400">
                        <span>Diskon Grosir ({calc.wholesaleDiscountPct}%)</span>
                        <span className="font-mono tabular-nums">
                          -{formatIdr(calc.wholesaleDiscountIdr)}
                        </span>
                      </div>
                    )}
                    {nextWholesaleHint && calc.totalPhysicalSheets > 0 && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Tambah{' '}
                        <strong className="font-mono tabular-nums">
                          {nextWholesaleHint.remainingSheets}
                        </strong>{' '}
                        lembar lagi untuk diskon grosir {nextWholesaleHint.discountPct}%.
                      </p>
                    )}
                    {calc.expressFeeIdr > 0 && (
                      <div className="flex justify-between font-medium text-amber-700 dark:text-amber-400">
                        <span>{calc.expressLabel}</span>
                        <span className="font-mono tabular-nums">
                          +{formatIdr(calc.expressFeeIdr)}
                        </span>
                      </div>
                    )}
                    {calc.manualDiscountIdr > 0 && (
                      <div className="flex justify-between font-medium text-emerald-700 dark:text-emerald-400">
                        <span>
                          Diskon Kasir
                          {calc.manualDiscountNote ? ` (${calc.manualDiscountNote})` : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          -{formatIdr(calc.manualDiscountIdr)}
                        </span>
                      </div>
                    )}
                    {calc.minOrderAdjustmentIdr > 0 && (
                      <div className="flex justify-between font-medium text-indigo-700 dark:text-indigo-400">
                        <span>Minimal Order ({formatIdr(calc.minOrderIdr)})</span>
                        <span className="font-mono tabular-nums">
                          +{formatIdr(calc.minOrderAdjustmentIdr)}
                        </span>
                      </div>
                    )}
                    {calc.ppnAmountIdr > 0 && (
                      <div className="flex justify-between text-zinc-700 dark:text-zinc-300">
                        <span>PPN ({calc.ppnRatePct}%)</span>
                        <span className="font-mono tabular-nums">
                          +{formatIdr(calc.ppnAmountIdr)}
                        </span>
                      </div>
                    )}
                    {calc.roundingAdjustmentIdr !== 0 && (
                      <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                        <span>
                          Pembulatan (Rp{calc.roundingStepIdr}{' '}
                          {calc.roundingMode === 'ceil' ? 'ke atas' : 'terdekat'})
                        </span>
                        <span className="font-mono tabular-nums">
                          {calc.roundingAdjustmentIdr > 0 ? '+' : '-'}
                          {formatIdr(Math.abs(calc.roundingAdjustmentIdr))}
                        </span>
                      </div>
                    )}

                    <div className="flex items-baseline justify-between border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        Total Bayar
                      </span>
                      <span className="font-mono text-xl font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
                        {formatIdr(calc.grandTotalIdr)}
                      </span>
                    </div>

                    {/* Subtle Owner-Only Margin Preview */}
                    {ownerUnlocked && calc.grandTotalIdr > 0 && (
                      <div className="flex items-center justify-between border-t border-dashed border-zinc-200 pt-2 text-[11px] dark:border-zinc-800">
                        <span className="text-zinc-500 dark:text-zinc-400">
                          Est. HPP{' '}
                          <strong className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                            {formatIdr(calc.estimatedCogsIdr)}
                          </strong>
                        </span>
                        <span className="font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                          Laba {formatIdr(calc.estimatedProfitIdr)} ({calc.estimatedMarginPct}%)
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Output & Cashier Buttons */}
                <div className="mt-4 space-y-2">
                  {uiVisibility.checkout_save_quote && (
                    <button
                      type="button"
                      disabled={
                        savingQuote || (cartFiles.length === 0 && orderExtras.length === 0)
                      }
                      onClick={() => void handleSaveToHistory()}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {savingQuote ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      <span>Simpan Transaksi ke Cloud</span>
                    </button>
                  )}

                  {(uiVisibility.checkout_thermal_receipt ||
                    uiVisibility.checkout_nota_pdf ||
                    uiVisibility.checkout_spk_operator ||
                    uiVisibility.checkout_whatsapp) && (
                    <div className="grid grid-cols-2 gap-2">
                      {uiVisibility.checkout_thermal_receipt && (
                        <button
                          type="button"
                          disabled={
                            entitlements.canUseThermalReceipt &&
                            cartFiles.length === 0 &&
                            orderExtras.length === 0
                          }
                          onClick={handleOpenCurrentThermal}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                        >
                          {entitlements.canUseThermalReceipt ? (
                            <Printer className="h-3.5 w-3.5" />
                          ) : (
                            <Lock className="h-3 w-3" />
                          )}
                          <span>Struk Thermal</span>
                        </button>
                      )}

                      {uiVisibility.checkout_nota_pdf && (
                        <button
                          type="button"
                          disabled={
                            exportingPdf || (cartFiles.length === 0 && orderExtras.length === 0)
                          }
                          onClick={() => void handleDownloadCurrentPdf()}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          {exportingPdf ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileDown className="h-3.5 w-3.5" />
                          )}
                          <span>Nota A4 PDF</span>
                        </button>
                      )}

                      {uiVisibility.checkout_spk_operator && (
                        <button
                          type="button"
                          disabled={
                            entitlements.canExportSpk &&
                            (exportingSpk || (cartFiles.length === 0 && orderExtras.length === 0))
                          }
                          onClick={() => void handleDownloadCurrentSpk()}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          {exportingSpk ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : entitlements.canExportSpk ? (
                            <ClipboardList className="h-3.5 w-3.5" />
                          ) : (
                            <Lock className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                          )}
                          <span>SPK Operator</span>
                        </button>
                      )}

                      {uiVisibility.checkout_whatsapp && (
                        <button
                          type="button"
                          disabled={cartFiles.length === 0 && orderExtras.length === 0}
                          onClick={() => void handleCopyCurrentWa()}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Salin WA</span>
                        </button>
                      )}
                    </div>
                  )}

                  {uiVisibility.checkout_whatsapp &&
                  (cartFiles.length > 0 || orderExtras.length > 0) ? (
                    <a
                      href={currentWaDirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Kirim Nota via WhatsApp</span>
                    </a>
                  ) : null}

                  {(cartFiles.length > 0 || orderExtras.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCartFiles([]);
                        setOrderExtras([]);
                        setSelectedCustomerId('');
                        setCustomerName('');
                        setCustomerPhone('');
                        setCustomerType('umum');
                        setOrderNotes('');
                        setExpressEnabled(false);
                        setManualDiscountType('none');
                        setManualDiscountValue('');
                        setManualDiscountNote('');
                        setPpnEnabled(false);
                        setPaymentStatus('unpaid');
                        setDpAmountInput('');
                        setEstimatedFinishInput('');
                        toast('Keranjang transaksi dikosongkan.', 'info');
                      }}
                      className="w-full py-1.5 text-center text-[11px] font-medium text-zinc-500 transition-colors hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400"
                    >
                      Kosongkan Keranjang &amp; Mulai Order Baru
                    </button>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Page Inspector Modal */}
      {activeProfile && (
        <PageInspectorModal
          open={Boolean(inspectedFile)}
          file={inspectedFile}
          colorSettings={activeProfile.colorSettings}
          fullMixedPaperPreflight={entitlements.fullMixedPaperPreflight}
          onRequestUpgrade={openUpgradeModal}
          onClose={() => setInspectFileId(null)}
          onUpdatePageTier={handleUpdatePageTier}
          onTogglePageIncluded={handleTogglePageIncluded}
          onResetAllOverrides={handleResetAllOverrides}
        />
      )}

      {/* Thermal Receipt 58mm / 80mm Modal */}
      <ThermalReceiptModal
        open={Boolean(thermalModalQuote)}
        onClose={() => setThermalModalQuote(null)}
        quote={thermalModalQuote}
        shopConfig={effectiveShopConfig}
      />

      {/* Owner PIN Modal */}
      <OwnerPinModal
        open={pinModalOpen}
        mode={pinModalMode}
        storedPinHash={effectiveShopConfig?.ownerPinHash ?? ''}
        storedPinSalt={effectiveShopConfig?.ownerPinSalt ?? ''}
        onClose={() => {
          setPinModalOpen(false);
          pendingUiModeActionRef.current = null;
        }}
        onUnlocked={() => {
          setOwnerUnlocked(true);
          const pending = pendingUiModeActionRef.current;
          pendingUiModeActionRef.current = null;
          if (pending) {
            toast('PIN terverifikasi. Melanjutkan pengaturan Mode Tampilan...', 'success');
            pending();
          } else {
            toast('Mode Pemilik aktif untuk sesi ini.', 'success');
          }
        }}
        onSavePin={handleSaveOwnerPin}
      />

      {/* Custom UI Visibility Configuration Modal (Instansi / Percetakan) */}
      <PrintUiModeCustomModal
        open={customUiModalOpen}
        onClose={() => setCustomUiModalOpen(false)}
        initialVisibility={
          effectiveShopConfig?.uiModeConfig?.customVisibility ?? FULL_UI_VISIBILITY
        }
        initialLockWithPin={Boolean(effectiveShopConfig?.uiModeConfig?.lockUiModeWithPin)}
        hasPinConfigured={Boolean(effectiveShopConfig?.ownerPinHash)}
        saving={savingUiMode}
        onSaveCustomConfig={async (nextConfig) => {
          await handleSaveUiModeConfig(
            nextConfig,
            'Tampilan Mode Kustom berhasil disimpan & disinkronkan ke Cloud.'
          );
          setCustomUiModalOpen(false);
        }}
        onRequestSetupPin={() => {
          setCustomUiModalOpen(false);
          pendingUiModeActionRef.current = () => setCustomUiModalOpen(true);
          handleOpenOwnerPinModal('setup');
        }}
      />

      {/* Contextual Feature Upgrade Preview Modal */}
      <PrintFeatureUpgradeModal
        featureKey={upgradeFeatureKey}
        entitlements={entitlements}
        quotaStatus={officeQuota}
        contextDetail={upgradeContextDetail}
        onClose={() => {
          setUpgradeFeatureKey(null);
          setUpgradeContextDetail(null);
        }}
        onNavigatePricing={() => onNavigate('/paket')}
      />

      {/* AI Quota Exhausted Modal for Active Pro / Instansi Users */}
      <Modal
        open={aiQuotaExhaustedModalOpen}
        onClose={() => setAiQuotaExhaustedModalOpen(false)}
        title="Kuota Analisis Dokumen AI Habis"
        subtitle="Kuota bawaan paket Anda hari ini/bulan ini telah terpakai habis dan saldo Add-On kosong."
        maxWidthClass="max-w-md"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAiQuotaExhaustedModalOpen(false)}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => {
                setAiQuotaExhaustedModalOpen(false);
                onNavigate('/paket');
              }}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Beli Add-On Kuota AI</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-300">
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-center tabular-nums dark:border-zinc-800 dark:bg-zinc-950">
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Harian (WIB)</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {aiQuota.dailyRemaining}/{aiQuota.dailyLimit}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Bulanan</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                {aiQuota.monthlyRemaining}/{aiQuota.monthlyLimit}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Add-On</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-indigo-700 dark:text-indigo-400">
                {aiQuota.addonBalance}/{aiQuota.addonMaxCap}
              </div>
            </div>
          </div>
          <p className="leading-relaxed">
            Tambahkan <strong>Add-On Kuota Analisis AI Permanen</strong> (tidak hangus, otomatis
            terpakai saat kuota bawaan habis). Pelanggan aktif{' '}
            <strong>Pro mendapat diskon {pricing.aiPrintAddonProDiscountPct ?? 5}%</strong> dan{' '}
            <strong>Instansi mendapat diskon {pricing.aiPrintAddonInstDiscountPct ?? 10}%</strong>{' '}
            untuk paket hemat maupun pembelian satuan.
          </p>
        </div>
      </Modal>

      {/* Explicit Confirmation Modal for Cleaning Temporary Google Drive Files */}
      <Modal
        open={cleanupModalOpen}
        onClose={() => {
          if (!cleaningDriveFiles) setCleanupModalOpen(false);
        }}
        title="Hapus File Sementara di Google Drive?"
        subtitle="Konfirmasi penghapusan salinan sementara Google Docs yang dibuat selama konversi DOCX ke PDF."
        maxWidthClass="max-w-lg"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              disabled={cleaningDriveFiles}
              onClick={() => setCleanupModalOpen(false)}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={cleaningDriveFiles || sessionTempDriveFiles.length === 0}
              onClick={() => void handleConfirmCleanupDriveFiles()}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
            >
              {cleaningDriveFiles ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>
                {cleaningDriveFiles
                  ? 'Menghapus...'
                  : `Hapus ${sessionTempDriveFiles.length} File dari Drive`}
              </span>
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-300">
          <p className="leading-relaxed">
            Tindakan ini akan menghapus{' '}
            <strong className="font-mono text-zinc-900 tabular-nums dark:text-zinc-100">
              {sessionTempDriveFiles.length}
            </strong>{' '}
            file sementara di folder <strong>Konversi DOCX — myCertiCraft</strong> pada Google
            Drive Anda secara permanen. Dokumen dan hasil perhitungan di keranjang kalkulator saat
            ini tetap aman dan masih bisa diunduh sebagai PDF.
          </p>
          <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-[11px] text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
            {sessionTempDriveFiles.slice(0, 12).map((f) => (
              <li key={f.id} className="truncate">
                • {f.name}
              </li>
            ))}
            {sessionTempDriveFiles.length > 12 && (
              <li className="text-zinc-500">
                …dan {sessionTempDriveFiles.length - 12} file sementara lainnya
              </li>
            )}
          </ul>
        </div>
      </Modal>
    </div>
  );
}
