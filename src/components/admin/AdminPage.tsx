import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Shield,
  CreditCard,
  Ticket,
  Sliders,
  Scale,
  Gift,
  Users,
  Check,
  X,
  Plus,
  Trash2,
  RefreshCw,
  Loader2,
  Copy,
  Globe,
  EyeOff,
  Banknote,
  Eye,
  QrCode,
  Upload,
  Building2,
  Lock,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { Modal } from '@/src/components/ui/Modal';
import { PaymentProofLightboxModal } from '@/src/components/billing/ManualPaymentPanel';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import type {
  AccountDeletionRequestRecord,
  CouponRecord,
  CreatorPayoutRecord,
  CreatorPayoutStatus,
  LegalConfig,
  ManualBankAccountConfig,
  PaymentRequestRecord,
  PricingConfig,
  PublicTemplateRecord,
  PublicTemplateStatus,
  ReferralRecord,
  TransactionFeeType,
  VoucherRecord,
} from '@/src/types/cloud';
import {
  formatFeeRuleBadge,
  formatIdr,
  formatMb,
  getEffectiveCloudQuotaMb,
  getEffectiveManualBanks,
  MAX_MANUAL_BANKS,
} from '@/src/lib/cloud/pricing-engine';
import { compressPaymentImageFile } from '@/src/lib/cloud/payment-image-utils';
import { formatBytes } from '@/src/lib/storage';
import {
  adminAdjustCustomerWallet,
  adminApprovePaymentRequest,
  adminCompleteDeletionRequest,
  adminCreateVouchers,
  adminDeleteCoupon,
  adminListCoupons,
  adminListCustomers,
  adminListDeletionRequests,
  adminListPaymentRequests,
  adminListReferrals,
  adminListVouchers,
  adminRejectPaymentRequest,
  adminSaveCoupon,
  adminToggleVoucherStatus,
  adminUpdateCustomerSubscription,
  saveLegalConfig,
  savePricingConfig,
  type AdminCustomerSummary,
} from '@/src/lib/cloud/cloud-service';
import {
  PUBLIC_TEMPLATE_CATEGORIES,
  adminDeletePublicTemplate,
  adminListAllPublicTemplates,
  adminModeratePublicTemplate,
} from '@/src/lib/cloud/public-gallery-service';
import { evaluateCreatorPayoutEligibility } from '@/src/lib/cloud/payout-eligibility';
import {
  adminListCreatorPayouts,
  adminProcessCreatorPayout,
  syncMidtransStatusToOrder,
} from '@/src/lib/cloud/v3-service';
import {
  buildAdminRoute,
  type AdminTab,
  type AppNavigate,
} from '@/src/lib/routing/app-routes';

interface AdminPageProps {
  routeTab?: AdminTab;
  onNavigate: AppNavigate;
}

export function AdminPage({ routeTab = 'payments', onNavigate }: AdminPageProps) {
  const { user, isAdmin, pricing, legal, refreshConfig } = useAccountStore();
  const { toast } = useUiStore();

  const activeTab: AdminTab = routeTab;
  const handleSelectTab = (tab: AdminTab) => {
    if (tab === activeTab) return;
    onNavigate(buildAdminRoute(tab), { preserveScroll: true });
  };
  const [loading, setLoading] = useState(false);

  // Data states
  const [payments, setPayments] = useState<PaymentRequestRecord[]>([]);
  const [payouts, setPayouts] = useState<CreatorPayoutRecord[]>([]);
  const [payoutNoteDraft, setPayoutNoteDraft] = useState<Record<string, string>>({});
  const [syncingMidtransAll, setSyncingMidtransAll] = useState(false);
  const [publicTemplates, setPublicTemplates] = useState<PublicTemplateRecord[]>([]);
  const [galleryFilter, setGalleryFilter] = useState<'all' | PublicTemplateStatus>('pending_review');
  const [rejectGalleryTarget, setRejectGalleryTarget] = useState<PublicTemplateRecord | null>(null);
  const [rejectGalleryReason, setRejectGalleryReason] = useState('');
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [deletions, setDeletions] = useState<AccountDeletionRequestRecord[]>([]);
  const [customers, setCustomers] = useState<AdminCustomerSummary[]>([]);

  // Config drafts
  const [pricingDraft, setPricingDraft] = useState<PricingConfig>(() => ({
    ...pricing,
    manualBanks: getEffectiveManualBanks(pricing),
  }));
  const [legalDraft, setLegalDraft] = useState<LegalConfig>(legal);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingQris, setUploadingQris] = useState(false);
  const [proofLightboxOrder, setProofLightboxOrder] = useState<PaymentRequestRecord | null>(null);
  const qrisFileInputRef = useRef<HTMLInputElement | null>(null);

  // Voucher creation form
  const [vPrefix, setVPrefix] = useState('PRO');
  const [vTier, setVTier] = useState<'pro' | 'institution'>('pro');
  const [vCycle, setVCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [vDays, setVDays] = useState(30);
  const [vCount, setVCount] = useState(5);
  const [vNote, setVNote] = useState('');

  // Coupon creation form
  const [cCode, setCCode] = useState('');
  const [cType, setCType] = useState<'percent' | 'fixed'>('percent');
  const [cVal, setCVal] = useState(15);
  const [cTier, setCTier] = useState<'all' | 'pro' | 'institution'>('all');
  const [cMax, setCMax] = useState(100);
  const [cExp, setCExp] = useState('');

  // Customer edit modal
  const [editCust, setEditCust] = useState<AdminCustomerSummary | null>(null);
  const [custTier, setCustTier] = useState<'free' | 'pro' | 'institution'>('free');
  const [custCycle, setCustCycle] = useState<'none' | 'monthly' | 'yearly'>('monthly');
  const [custStatus, setCustStatus] = useState<'active' | 'expired'>('active');
  const [custExpDate, setCustExpDate] = useState('');
  const [custAddonMb, setCustAddonMb] = useState(0);
  const [custBonusMb, setCustBonusMb] = useState(0);
  const [custBgAddon, setCustBgAddon] = useState(0);
  const [custAiPrintAddon, setCustAiPrintAddon] = useState(0);
  const [walletDelta, setWalletDelta] = useState(0);
  const [walletNote, setWalletNote] = useState('');
  const [custSearch, setCustSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setPricingDraft({
      ...pricing,
      manualBanks: getEffectiveManualBanks(pricing),
    });
  }, [pricing]);

  useEffect(() => {
    setLegalDraft(legal);
  }, [legal]);

  const draftManualBanks: ManualBankAccountConfig[] = pricingDraft.manualBanks ?? [];

  const handleAddManualBank = () => {
    if (draftManualBanks.length >= MAX_MANUAL_BANKS) {
      toast(`Maksimal ${MAX_MANUAL_BANKS} rekening bank manual.`, 'error');
      return;
    }
    const nextBank: ManualBankAccountConfig = {
      id: `bank_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      bankName: '',
      accountNumber: '',
      accountHolder: '',
      enabled: true,
      feeType: 'fixed',
      feeFixedIdr: 0,
      feePercent: 0,
    };
    setPricingDraft({
      ...pricingDraft,
      manualBanks: [...draftManualBanks, nextBank],
    });
  };

  const handleUpdateManualBank = (
    bankId: string,
    patch: Partial<ManualBankAccountConfig>
  ) => {
    setPricingDraft({
      ...pricingDraft,
      manualBanks: draftManualBanks.map((b) => (b.id === bankId ? { ...b, ...patch } : b)),
    });
  };

  const handleDeleteManualBank = (bankId: string) => {
    setPricingDraft({
      ...pricingDraft,
      manualBanks: draftManualBanks.filter((b) => b.id !== bankId),
    });
  };

  const handleUploadAdminQris = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingQris(true);
    try {
      const compressed = await compressPaymentImageFile(file, {
        maxDimension: 1000,
        maxDataUrlChars: 380000,
        whiteBackground: true,
      });
      setPricingDraft((prev) => ({
        ...prev,
        manualQrisImageDataUrl: compressed.dataUrl,
        manualQrisEnabled: true,
      }));
      toast('Gambar QRIS berhasil diunggah & dioptimalkan. Klik "Simpan Semua Konfigurasi" untuk menyimpan.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses gambar QRIS.', 'error');
    } finally {
      setUploadingQris(false);
    }
  };

  const loadAllAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [p, py, g, v, c, r, d, u] = await Promise.all([
        adminListPaymentRequests(),
        adminListCreatorPayouts(),
        adminListAllPublicTemplates(),
        adminListVouchers(),
        adminListCoupons(),
        adminListReferrals(),
        adminListDeletionRequests(),
        adminListCustomers(),
      ]);
      setPayments(p);
      setPayouts(py);
      setPublicTemplates(g);
      setVouchers(v);
      setCoupons(c);
      setReferrals(r);
      setDeletions(d);
      setCustomers(u);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat data Admin.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  if (!user || !isAdmin) {
    return (
      <div className="min-h-screen bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
        <AppHeader currentPath={buildAdminRoute(activeTab)} onNavigate={onNavigate} />
        <main className="mx-auto max-w-2xl px-4 py-20 text-center">
          <Shield className="mx-auto h-10 w-10 text-zinc-400" />
          <h1 className="mt-4 text-lg font-bold">Akses Terbatas — Khusus Admin</h1>
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Halaman ini hanya dapat diakses oleh akun Administrator resmi myCertiCraft.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/studio')}
            className="mt-6 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Kembali ke Studio
          </button>
        </main>
        <AppFooter onNavigate={onNavigate} />
      </div>
    );
  }

  const pendingPaymentsCount = payments.filter((p) => p.status === 'pending').length;
  const pendingPayoutsCount = payouts.filter((p) => p.status === 'pending' || p.status === 'processing').length;
  const pendingGalleryCount = publicTemplates.filter((t) => t.status === 'pending_review').length;
  const pendingDeletionsCount = deletions.filter((d) => d.status === 'pending').length;

  const handleModerateGallery = async (
    tpl: PublicTemplateRecord,
    status: PublicTemplateStatus,
    reason?: string
  ) => {
    setBusyId(tpl.id);
    try {
      await adminModeratePublicTemplate(tpl.id, status, reason);
      toast(
        status === 'approved'
          ? `Template "${tpl.title}" disetujui dan tayang di Galeri Publik.`
          : status === 'rejected'
            ? `Template "${tpl.title}" ditolak.`
            : `Template "${tpl.title}" disembunyikan dari Galeri Publik.`,
        status === 'approved' ? 'success' : 'info'
      );
      setRejectGalleryTarget(null);
      setRejectGalleryReason('');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui status template.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGalleryTemplate = async (tpl: PublicTemplateRecord) => {
    setBusyId(tpl.id);
    try {
      await adminDeletePublicTemplate(tpl.id);
      toast(`Template "${tpl.title}" dihapus dari Galeri Publik.`, 'info');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus template publik.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveOrder = async (req: PaymentRequestRecord) => {
    setBusyId(req.id);
    try {
      await adminApprovePaymentRequest(req, pricing);
      toast(`Pesanan ${req.id} disetujui & diterapkan.`, 'success');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyetujui pesanan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectOrder = async (req: PaymentRequestRecord) => {
    setBusyId(req.id);
    try {
      await adminRejectPaymentRequest(req, 'Ditolak oleh Admin');
      toast(`Pesanan ${req.id} ditolak.`, 'info');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menolak pesanan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckMidtransOrder = async (req: PaymentRequestRecord) => {
    setBusyId(req.id);
    try {
      const res = await syncMidtransStatusToOrder(req.id);
      if (!res.configured) {
        toast('MIDTRANS_SERVER_KEY belum dikonfigurasi di server.', 'error');
      } else if (!res.found) {
        toast(`Transaksi ${req.id} belum ditemukan di Midtrans.`, 'info');
      } else if (res.settled) {
        toast(
          `Midtrans mengonfirmasi LUNAS (${res.transactionStatus}). Anda dapat klik Setujui untuk mengaktifkan.`,
          'success'
        );
      } else {
        toast(
          `Status Midtrans ${req.id}: ${res.transactionStatus}.`,
          'info'
        );
      }
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa status Midtrans.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncAllMidtrans = async () => {
    const targets = payments.filter((p) => p.status === 'pending' && p.method === 'midtrans');
    if (targets.length === 0) {
      toast('Tidak ada pesanan Midtrans pending untuk disinkronkan.', 'info');
      return;
    }
    setSyncingMidtransAll(true);
    let settledCount = 0;
    try {
      for (const req of targets) {
        try {
          const res = await syncMidtransStatusToOrder(req.id);
          if (res.settled) settledCount++;
        } catch {
          // Continue syncing remaining orders
        }
      }
      await loadAllAdminData();
      toast(
        `Sinkronisasi selesai untuk ${targets.length} pesanan Midtrans (${settledCount} terkonfirmasi lunas).`,
        settledCount > 0 ? 'success' : 'info'
      );
    } finally {
      setSyncingMidtransAll(false);
    }
  };

  const handleProcessPayout = async (
    payout: CreatorPayoutRecord,
    nextStatus: CreatorPayoutStatus
  ) => {
    setBusyId(payout.id);
    try {
      await adminProcessCreatorPayout({
        payout,
        nextStatus,
        adminNote: payoutNoteDraft[payout.id]?.trim() || undefined,
      });
      toast(
        nextStatus === 'rejected'
          ? `Pencairan ${payout.id} ditolak & saldo otomatis dikembalikan ke kreator.`
          : nextStatus === 'completed'
            ? `Pencairan ${payout.id} ditandai selesai ditransfer.`
            : `Pencairan ${payout.id} ditandai sedang diproses.`,
        nextStatus === 'rejected' ? 'info' : 'success'
      );
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses pencairan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateVouchers = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create-vouchers');
    try {
      const list = await adminCreateVouchers({
        adminUid: user.uid,
        prefix: vPrefix,
        tier: vTier,
        billingCycle: vCycle,
        durationDays: vDays,
        count: vCount,
        note: vNote,
      });
      toast(`${list.length} voucher aktivasi berhasil dibuat.`, 'success');
      setVNote('');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat voucher.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create-coupon');
    try {
      await adminSaveCoupon({
        code: cCode,
        discountType: cType,
        discountValue: cVal,
        applicableTier: cTier,
        maxUses: cMax,
        expiresAt: cExp ? new Date(cExp).toISOString() : undefined,
        active: true,
      });
      toast(`Kupon promo ${cCode.toUpperCase()} disimpan.`, 'success');
      setCCode('');
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan kupon.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await savePricingConfig(pricingDraft);
      await refreshConfig();
      toast('Pengaturan harga, kuota Cloud, diskon, & referral berhasil diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan harga.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveLegal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await saveLegalConfig(legalDraft);
      await refreshConfig();
      toast('Identitas pengelola & kontak resmi halaman legal diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menyimpan identitas legal.', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const openCustomerModal = (cust: AdminCustomerSummary) => {
    setEditCust(cust);
    setCustTier(cust.subscription?.tier ?? 'free');
    setCustCycle(cust.subscription?.billingCycle ?? 'monthly');
    setCustStatus(cust.subscription?.status ?? 'active');
    setCustExpDate(cust.subscription?.expiresAt ? cust.subscription.expiresAt.slice(0, 10) : '');
    setCustAddonMb(cust.subscription?.permanentAddonMb ?? 0);
    setCustBonusMb(cust.subscription?.adminBonusMb ?? 0);
    setCustBgAddon(cust.subscription?.bgAddonQuotaRemaining ?? 0);
    setCustAiPrintAddon(cust.subscription?.aiPrintAddonQuotaRemaining ?? 0);
    setWalletDelta(0);
    setWalletNote('');
  };

  const handleSaveCustomer = async () => {
    if (!editCust) return;
    setBusyId(editCust.profile.uid);
    try {
      await adminUpdateCustomerSubscription({
        uid: editCust.profile.uid,
        current: editCust.subscription,
        tier: custTier,
        billingCycle: custCycle,
        status: custStatus,
        expiresAt: custExpDate ? new Date(`${custExpDate}T23:59:59Z`).toISOString() : undefined,
        permanentAddonMb: custAddonMb,
        adminBonusMb: custBonusMb,
        bgAddonQuotaRemaining: custBgAddon,
        aiPrintAddonQuotaRemaining: custAiPrintAddon,
      });
      if (walletDelta !== 0) {
        await adminAdjustCustomerWallet({
          uid: editCust.profile.uid,
          current: editCust.wallet,
          deltaIdr: walletDelta,
          note: walletNote,
        });
      }
      toast(`Data pelanggan ${editCust.profile.displayName} diperbarui.`, 'success');
      setEditCust(null);
      await loadAllAdminData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui pelanggan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'payments', label: 'Pembayaran & Top-Up', icon: CreditCard, badge: pendingPaymentsCount },
    { id: 'payouts', label: 'Pencairan Kreator', icon: Banknote, badge: pendingPayoutsCount },
    { id: 'gallery', label: 'Kurasi Galeri', icon: Globe, badge: pendingGalleryCount },
    { id: 'vouchers', label: 'Voucher & Kupon', icon: Ticket },
    { id: 'pricing', label: 'Harga & Kuota Cloud', icon: Sliders },
    { id: 'legal', label: 'Legal & Hapus Akun', icon: Scale, badge: pendingDeletionsCount },
    { id: 'referrals', label: 'Referral', icon: Gift },
    { id: 'customers', label: 'Pelanggan & Bonus', icon: Users },
  ];

  const filteredGallery = publicTemplates.filter((t) =>
    galleryFilter === 'all' ? true : t.status === galleryFilter
  );

  const filteredCustomers = customers.filter((c) => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.profile.displayName.toLowerCase().includes(q) ||
      c.profile.email.toLowerCase().includes(q) ||
      c.profile.referralCode.toLowerCase().includes(q)
    );
  });

  return (
    <div className="studio-page min-h-screen">
      <AppHeader currentPath={buildAdminRoute(activeTab)} onNavigate={onNavigate} />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200/85 pb-8 dark:border-zinc-800/80">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] dark:text-zinc-50">
              Panel Admin myCertiCraft
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              Kelola pembayaran, voucher, kupon promo, tarif paket, kuota Cloud, identitas legal,
              penghapusan akun UU PDP, dan bonus pelanggan.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAllAdminData()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-800 shadow-xs transition-colors hover:bg-zinc-50 dark:border-zinc-700/80 dark:bg-[#131720] dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        {/* Tab Bar */}
        <div className="mt-7 flex gap-2 overflow-x-auto border-b border-zinc-200/85 pb-4 dark:border-zinc-800/80">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTab(t.id)}
                className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
                {t.badge && t.badge > 0 ? (
                  <span
                    className={`ml-0.5 font-mono text-xs font-bold tabular-nums ${
                      active ? 'text-indigo-100' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    ({t.badge})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* TAB 1: PAYMENTS */}
        {activeTab === 'payments' && (
          <section className="studio-surface mt-8 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                Antrean Pesanan Langganan, Add-On &amp; Top-Up ({payments.length})
              </h2>
              <button
                type="button"
                disabled={syncingMidtransAll}
                onClick={() => void handleSyncAllMidtrans()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-indigo-200/90 bg-indigo-50 px-3.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingMidtransAll ? 'animate-spin' : ''}`} />
                <span>{syncingMidtransAll ? 'Menyinkronkan...' : 'Sinkronkan Semua Midtrans'}</span>
              </button>
            </div>
            {payments.length === 0 ? (
              <p className="mt-5 text-[13px] text-zinc-500">Belum ada transaksi tercatat.</p>
            ) : (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-200/85 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                      <th className="pb-3 font-semibold">ID &amp; Waktu</th>
                      <th className="pb-3 font-semibold">Pelanggan</th>
                      <th className="pb-3 font-semibold">Jenis Pesanan</th>
                      <th className="pb-3 font-semibold">Nominal</th>
                      <th className="pb-3 font-semibold">Metode &amp; Ref</th>
                      <th className="pb-3 font-semibold">Status</th>
                      <th className="pb-3 text-right font-semibold">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                    {payments.map((p) => {
                      const mtStatus = (p.midtransTransactionStatus || '').toLowerCase();
                      const isMidtransSettled = mtStatus === 'settlement' || mtStatus === 'capture';
                      const missingProofLock =
                        p.method === 'manual_transfer' &&
                        p.status === 'pending' &&
                        !p.paymentProofDataUrl;
                      return (
                        <tr
                          key={p.id}
                          className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                        >
                          <td className="py-3.5 pr-3 font-mono text-[11.5px]">
                            <div>{p.id}</div>
                            <div className="text-zinc-500">
                              {new Date(p.createdAt).toLocaleString('id-ID')}
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <div className="font-medium">{p.userName || '—'}</div>
                            <div className="text-[11px] text-zinc-500">{p.userEmail}</div>
                          </td>
                          <td className="py-3 pr-3">
                            {p.kind === 'wallet_topup'
                              ? 'Top-Up Saldo'
                              : p.kind === 'storage_addon'
                                ? `Add-On +${p.addonMb} MB`
                                : p.kind === 'bg_quota_addon'
                                  ? `Add-On Hapus BG (+${p.addonBgQuota ?? 0} Kuota)`
                                  : p.kind === 'ai_print_quota_addon'
                                    ? `Add-On Analisis AI (+${p.addonAiPrintQuota ?? 0} Analisis)`
                                    : p.kind === 'template_purchase'
                                      ? `Beli Template: ${p.publicTemplateTitle || p.publicTemplateId || 'Galeri'}`
                                      : `${p.targetTier === 'institution' ? 'Instansi' : 'Pro'} (${p.billingCycle === 'yearly' ? 'Thn' : 'Bln'})`}
                            {p.couponCode && (
                              <div className="font-mono text-[10px] text-emerald-600">
                                Kupon: {p.couponCode}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-mono tabular-nums">
                            <div className="font-semibold">{formatIdr(p.finalPayableIdr)}</div>
                            {(p.transactionFeeIdr ?? 0) > 0 && (
                              <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                                Biaya tx: {formatIdr(p.transactionFeeIdr ?? 0)}
                              </div>
                            )}
                            {(p.uniqueCodeIdr ?? 0) > 0 && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-400">
                                Kode unik: {formatIdr(p.uniqueCodeIdr ?? 0)}
                              </div>
                            )}
                            {p.walletUsedIdr > 0 && (
                              <div className="text-[10px] text-indigo-600 dark:text-indigo-400">
                                Saldo: {formatIdr(p.walletUsedIdr)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-[11px]">
                            <div className="font-medium">{p.method}</div>
                            {p.manualBankLabel && (
                              <div
                                title={p.manualBankLabel}
                                className="max-w-[180px] truncate text-indigo-600 dark:text-indigo-400"
                              >
                                {p.manualBankLabel}
                              </div>
                            )}
                            {p.paymentReference && (
                              <div className="max-w-[160px] truncate text-zinc-500">
                                {p.paymentReference}
                              </div>
                            )}
                            {p.midtransTransactionStatus && (
                              <div
                                className={`font-mono font-semibold ${
                                  isMidtransSettled
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                MT: {p.midtransTransactionStatus}
                                {p.midtransPaymentType ? ` (${p.midtransPaymentType})` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 font-semibold">
                            <span
                              className={
                                p.status === 'approved'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : p.status === 'rejected'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {p.status}
                            </span>
                            {missingProofLock && (
                              <div className="mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                                Belum Unggah Bukti
                              </div>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {p.paymentProofDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => setProofLightboxOrder(p)}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Lihat Bukti</span>
                                </button>
                              )}
                              {p.status === 'pending' && (
                                <>
                                  {p.method === 'midtrans' && (
                                    <button
                                      type="button"
                                      disabled={busyId === p.id}
                                      onClick={() => handleCheckMidtransOrder(p)}
                                      title="Cek status pembayaran langsung ke Midtrans Core API"
                                      className="inline-flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                                    >
                                      <RefreshCw
                                        className={`h-3 w-3 ${busyId === p.id ? 'animate-spin' : ''}`}
                                      />
                                      <span>Cek Status</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyId === p.id || missingProofLock}
                                    onClick={() => handleApproveOrder(p)}
                                    title={
                                      missingProofLock
                                        ? 'Terkunci: Menunggu pengguna mengunggah bukti transfer terlebih dahulu'
                                        : 'Setujui dan aktifkan pesanan ini'
                                    }
                                    className={`inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                      missingProofLock
                                        ? 'bg-zinc-400 dark:bg-zinc-700'
                                        : 'bg-emerald-600 hover:bg-emerald-700'
                                    }`}
                                  >
                                    {missingProofLock ? (
                                      <Lock className="h-3 w-3" />
                                    ) : (
                                      <Check className="h-3 w-3" />
                                    )}
                                    <span>
                                      {missingProofLock
                                        ? 'Setujui'
                                        : isMidtransSettled
                                          ? 'Aktifkan (Lunas)'
                                          : 'Setujui'}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === p.id}
                                    onClick={() => handleRejectOrder(p)}
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 px-2.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50"
                                  >
                                    <X className="h-3 w-3" />
                                    <span>Tolak</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 1A: CREATOR PAYOUTS */}
        {activeTab === 'payouts' && (
          <section className="studio-surface mt-8 rounded-2xl p-6">
            <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
              Antrean Pencairan Komisi Kreator ({payouts.length})
            </h2>
            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
              Jika tiket ditolak, sistem secara atomik mengembalikan saldo utuh ke Dompet kreator.
            </p>
            {payouts.length === 0 ? (
              <p className="mt-5 text-[13px] text-zinc-500">Belum ada pengajuan pencairan komisi.</p>
            ) : (
              <div className="mt-5 divide-y divide-zinc-200/80 text-xs dark:divide-zinc-800/80">
                {payouts.map((py) => {
                  const elig = evaluateCreatorPayoutEligibility({
                    templates: publicTemplates,
                    referrals,
                    creatorUid: py.creatorUid,
                  });
                  return (
                  <div
                    key={py.id}
                    className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold tabular-nums">
                          {formatIdr(py.amountIdr)}
                        </span>
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {py.creatorName}
                        </span>
                        <span className="text-zinc-500">({py.creatorEmail})</span>
                      </div>
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        {py.channel === 'bank' ? 'Bank' : 'E-Wallet'}: <strong>{py.providerName}</strong>{' '}
                        · <span className="font-mono">{py.accountNumber}</span> · a.n.{' '}
                        <strong>{py.accountHolder}</strong>
                      </div>
                      <div className="text-[11px] tabular-nums">
                        <span
                          className={`font-semibold ${
                            elig.eligible
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          Syarat: {elig.eligible ? 'Terpenuhi' : `Belum Lengkap (${elig.metCount}/3)`}
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {' '}
                          · Template {elig.publishedTemplatesCount}/5 · Undangan{' '}
                          {elig.invitedUsersCount}/5 · Pro/Instansi {elig.subscribedReferralsCount}/3
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 tabular-nums">
                        {new Date(py.createdAt).toLocaleString('id-ID')} · Status:{' '}
                        <strong
                          className={
                            py.status === 'completed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : py.status === 'rejected'
                                ? 'text-red-600 dark:text-red-400'
                                : py.status === 'processing'
                                  ? 'text-indigo-600 dark:text-indigo-400'
                                  : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {py.status}
                        </strong>
                        {py.adminNote ? ` · Catatan: ${py.adminNote}` : ''}
                      </div>
                    </div>

                    {(py.status === 'pending' || py.status === 'processing') && (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={payoutNoteDraft[py.id] ?? ''}
                          onChange={(e) =>
                            setPayoutNoteDraft((prev) => ({ ...prev, [py.id]: e.target.value }))
                          }
                          placeholder="Catatan / ref transfer (opsional)"
                          className="h-8 w-full rounded-md border border-zinc-200 bg-white px-2.5 text-[11px] sm:w-52 dark:border-zinc-700 dark:bg-zinc-950"
                        />
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {py.status === 'pending' && (
                            <button
                              type="button"
                              disabled={busyId === py.id}
                              onClick={() => handleProcessPayout(py, 'processing')}
                              className="h-8 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                            >
                              Proses
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === py.id}
                            onClick={() => handleProcessPayout(py, 'completed')}
                            className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            <span>Selesai Transfer</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === py.id}
                            onClick={() => handleProcessPayout(py, 'rejected')}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 px-2.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50"
                          >
                            <X className="h-3 w-3" />
                            <span>Tolak &amp; Refund</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 1B: GALLERY MODERATION */}
        {activeTab === 'gallery' && (
          <section className="studio-surface mt-8 rounded-2xl p-6">
            <div className="flex flex-col gap-4 border-b border-zinc-200/85 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800/80">
              <div>
                <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                  Kurasi &amp; Moderasi Galeri Template Publik ({publicTemplates.length})
                </h2>
                <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                  Tinjau kualitas desain, kelayakan harga, dan orisinalitas template sebelum tayang ke
                  seluruh pengguna.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {(
                  [
                    ['pending_review', 'Menunggu Review'],
                    ['approved', 'Tayang'],
                    ['rejected', 'Ditolak'],
                    ['hidden', 'Disembunyikan'],
                    ['all', 'Semua'],
                  ] as const
                ).map(([st, lbl]) => {
                  const cnt =
                    st === 'all'
                      ? publicTemplates.length
                      : publicTemplates.filter((x) => x.status === st).length;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setGalleryFilter(st)}
                      className={`h-9 rounded-xl px-3 text-xs font-semibold transition-colors ${
                        galleryFilter === st
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'border border-zinc-200/90 bg-zinc-50/70 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700/80 dark:bg-zinc-800/70 dark:text-zinc-300'
                      }`}
                    >
                      {lbl} ({cnt})
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredGallery.length === 0 ? (
              <p className="py-12 text-center text-[13px] text-zinc-500">
                Tidak ada template publik pada filter ini.
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
                {filteredGallery.map((tpl) => {
                  const catLabel =
                    PUBLIC_TEMPLATE_CATEGORIES.find((c) => c.id === tpl.category)?.label ??
                    tpl.category;
                  return (
                    <div
                      key={tpl.id}
                      className="flex flex-col gap-3 rounded-2xl border border-zinc-200/90 bg-zinc-50/40 p-5 dark:border-zinc-800/80 dark:bg-[#0C0F14]/50"
                    >
                      <div className="flex gap-3">
                        <div className="h-24 w-32 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950">
                          {tpl.thumbnailDataUrl ? (
                            <img
                              src={tpl.thumbnailDataUrl}
                              alt={tpl.title}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[10px] text-zinc-400">
                              Pratinjau
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="truncate font-bold text-zinc-900 dark:text-zinc-100">
                              {tpl.title}
                            </h3>
                            <span
                              className={`shrink-0 font-mono text-[11px] font-bold ${
                                tpl.status === 'approved'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : tpl.status === 'rejected'
                                    ? 'text-red-600 dark:text-red-400'
                                    : tpl.status === 'hidden'
                                      ? 'text-zinc-500'
                                      : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {tpl.status === 'pending_review'
                                ? 'Review'
                                : tpl.status === 'approved'
                                  ? 'Tayang'
                                  : tpl.status === 'rejected'
                                    ? 'Ditolak'
                                    : 'Hidden'}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            Kreator: <strong className="text-zinc-700 dark:text-zinc-300">{tpl.creatorName}</strong> · {catLabel}
                          </div>
                          <div className="mt-1 font-mono text-[11px] tabular-nums text-zinc-600 dark:text-zinc-400">
                            {tpl.accessType === 'paid'
                              ? `Berbayar ${formatIdr(tpl.priceIdr)}`
                              : 'Gratis (Insentif Platform)'}{' '}
                            · {tpl.paperLabel} · {tpl.pageCount} hal.
                          </div>
                          <div className="mt-1 font-mono text-[11px] tabular-nums text-zinc-500">
                            Dipakai {tpl.usageCount}× · Terjual {tpl.purchaseCount}× · Komisi{' '}
                            {formatIdr(tpl.totalEarnedIdr)}
                          </div>
                          {tpl.description && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                              {tpl.description}
                            </p>
                          )}
                          {tpl.rejectionReason && tpl.status === 'rejected' && (
                            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                              Alasan tolak: {tpl.rejectionReason}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
                        {tpl.status !== 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === tpl.id}
                            onClick={() => handleModerateGallery(tpl, 'approved')}
                            className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            <span>Setujui &amp; Tayangkan</span>
                          </button>
                        )}
                        {tpl.status !== 'rejected' && (
                          <button
                            type="button"
                            disabled={busyId === tpl.id}
                            onClick={() => {
                              setRejectGalleryTarget(tpl);
                              setRejectGalleryReason(tpl.rejectionReason || '');
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-300 px-2.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/30"
                          >
                            <X className="h-3 w-3" />
                            <span>Tolak</span>
                          </button>
                        )}
                        {tpl.status === 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === tpl.id}
                            onClick={() => handleModerateGallery(tpl, 'hidden')}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                          >
                            <EyeOff className="h-3 w-3" />
                            <span>Sembunyikan</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === tpl.id}
                          onClick={() => handleDeleteGalleryTemplate(tpl)}
                          title="Hapus permanen"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: VOUCHERS & COUPONS */}
        {activeTab === 'vouchers' && (
          <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Vouchers */}
            <div className="space-y-6 lg:col-span-6">
              <form
                onSubmit={handleCreateVouchers}
                className="studio-surface rounded-2xl p-6"
              >
                <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                  Buat Batch Voucher Aktivasi
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3.5 text-xs">
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Prefix</span>
                    <input
                      type="text"
                      value={vPrefix}
                      onChange={(e) => setVPrefix(e.target.value.toUpperCase())}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 font-mono uppercase dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Paket</span>
                    <select
                      value={vTier}
                      onChange={(e) => setVTier(e.target.value as 'pro' | 'institution')}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    >
                      <option value="pro">Pro (Individu)</option>
                      <option value="institution">Instansi / Percetakan</option>
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Siklus</span>
                    <select
                      value={vCycle}
                      onChange={(e) => {
                        const c = e.target.value as 'monthly' | 'yearly';
                        setVCycle(c);
                        setVDays(c === 'yearly' ? 365 : 30);
                      }}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    >
                      <option value="monthly">Bulanan</option>
                      <option value="yearly">Tahunan</option>
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1.5">
                      <span className="font-medium text-zinc-500 dark:text-zinc-400">Hari</span>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={vDays}
                        onChange={(e) => setVDays(Number(e.target.value) || 30)}
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-2.5 font-mono dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="font-medium text-zinc-500 dark:text-zinc-400">Jumlah</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={vCount}
                        onChange={(e) => setVCount(Number(e.target.value) || 1)}
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-2.5 font-mono dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                      />
                    </label>
                  </div>
                </div>
                <input
                  type="text"
                  value={vNote}
                  onChange={(e) => setVNote(e.target.value)}
                  placeholder="Catatan internal (opsional)"
                  className="mt-3.5 h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                />
                <button
                  type="submit"
                  disabled={busyId === 'create-vouchers'}
                  className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>Generate {vCount} Voucher</span>
                </button>
              </form>

              <div className="studio-surface rounded-2xl p-6">
                <h3 className="text-[14px] font-bold text-zinc-900 dark:text-zinc-50">
                  Daftar Voucher ({vouchers.length})
                </h3>
                <div className="mt-3 max-h-96 divide-y divide-zinc-200/80 overflow-y-auto text-xs dark:divide-zinc-800/80">
                  {vouchers.map((v) => (
                    <div key={v.code} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold">{v.code}</span>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(v.code);
                              toast(`Kode ${v.code} disalin.`, 'success');
                            }}
                            className="text-zinc-400 hover:text-zinc-700"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {v.tier} · {v.durationDays} hari · {v.status}
                        </div>
                      </div>
                      {v.status !== 'redeemed' && (
                        <button
                          type="button"
                          onClick={() =>
                            adminToggleVoucherStatus(
                              v,
                              v.status === 'active' ? 'disabled' : 'active'
                            ).then(loadAllAdminData)
                          }
                          className="h-7 rounded border border-zinc-200 px-2 text-[11px] font-medium hover:bg-zinc-50 dark:border-zinc-700"
                        >
                          {v.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Promo Coupons */}
            <div className="space-y-6 lg:col-span-6">
              <form
                onSubmit={handleSaveCoupon}
                className="studio-surface rounded-2xl p-6"
              >
                <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                  Buat Kupon Diskon Promo
                </h2>
                <div className="mt-4 grid grid-cols-2 gap-3.5 text-xs">
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Kode Kupon</span>
                    <input
                      type="text"
                      required
                      value={cCode}
                      onChange={(e) => setCCode(e.target.value.toUpperCase())}
                      placeholder="PROMO20"
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 font-mono uppercase dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Tipe Diskon</span>
                    <select
                      value={cType}
                      onChange={(e) => setCType(e.target.value as 'percent' | 'fixed')}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    >
                      <option value="percent">Persen (%)</option>
                      <option value="fixed">Nominal Tetap (Rp)</option>
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Nilai Diskon</span>
                    <input
                      type="number"
                      min={1}
                      value={cVal}
                      onChange={(e) => setCVal(Number(e.target.value) || 1)}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 font-mono dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Berlaku Untuk</span>
                    <select
                      value={cTier}
                      onChange={(e) => setCTier(e.target.value as 'all' | 'pro' | 'institution')}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    >
                      <option value="all">Semua Paket</option>
                      <option value="pro">Khusus Pro</option>
                      <option value="institution">Khusus Instansi</option>
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Maks. Pemakaian</span>
                    <input
                      type="number"
                      min={1}
                      value={cMax}
                      onChange={(e) => setCMax(Number(e.target.value) || 1)}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 font-mono dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Kedaluwarsa (Opsional)</span>
                    <input
                      type="date"
                      value={cExp}
                      onChange={(e) => setCExp(e.target.value)}
                      className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={busyId === 'create-coupon' || !cCode.trim()}
                  className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  <span>Simpan Kupon Promo</span>
                </button>
              </form>

              <div className="studio-surface rounded-2xl p-6">
                <h3 className="text-[14px] font-bold text-zinc-900 dark:text-zinc-50">
                  Daftar Kupon Promo ({coupons.length})
                </h3>
                <div className="mt-3 max-h-96 divide-y divide-zinc-200/80 overflow-y-auto text-xs dark:divide-zinc-800/80">
                  {coupons.map((c) => (
                    <div key={c.code} className="flex items-center justify-between gap-2 py-2.5">
                      <div>
                        <div className="font-mono font-bold">
                          {c.code}{' '}
                          <span className="font-sans text-[11px] font-medium text-emerald-600">
                            {c.discountType === 'percent'
                              ? `${c.discountValue}%`
                              : formatIdr(c.discountValue)}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Terpakai {c.usedCount}/{c.maxUses} · Paket: {c.applicableTier} ·{' '}
                          {c.active ? 'Aktif' : 'Nonaktif'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            adminSaveCoupon({ ...c, active: !c.active }).then(loadAllAdminData)
                          }
                          className="h-7 rounded border border-zinc-200 px-2 text-[11px] dark:border-zinc-700"
                        >
                          {c.active ? 'Matikan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => adminDeleteCoupon(c.code).then(loadAllAdminData)}
                          className="flex h-7 w-7 items-center justify-center rounded border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: DYNAMIC PRICING, CLOUD QUOTAS, ADD-ON & REFERRAL */}
        {activeTab === 'pricing' && (
          <form
            onSubmit={handleSavePricing}
            className="studio-surface mt-8 space-y-8 rounded-2xl p-6 sm:p-7"
          >
            <div className="grid grid-cols-1 gap-7 lg:grid-cols-3">
              {/* Tarif Paket */}
              <div className="space-y-3 text-xs">
                <div>
                  <h2 className="text-sm font-bold">Tarif Paket Langganan (Rp)</h2>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Isi Harga Coret lebih besar dari harga aktif untuk menampilkan promo tercoret
                    (isi 0 untuk menyembunyikan).
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <NumInput
                    label="Pro Bulanan (Aktif)"
                    value={pricingDraft.proMonthlyIdr}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, proMonthlyIdr: v })}
                  />
                  <NumInput
                    label="Pro Bulanan (Coret)"
                    value={pricingDraft.proMonthlyOriginalIdr}
                    onChange={(v) =>
                      setPricingDraft({ ...pricingDraft, proMonthlyOriginalIdr: v })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <NumInput
                    label="Pro Tahunan (Aktif)"
                    value={pricingDraft.proYearlyIdr}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, proYearlyIdr: v })}
                  />
                  <NumInput
                    label="Pro Tahunan (Coret)"
                    value={pricingDraft.proYearlyOriginalIdr}
                    onChange={(v) =>
                      setPricingDraft({ ...pricingDraft, proYearlyOriginalIdr: v })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <NumInput
                    label="Instansi Bulanan (Aktif)"
                    value={pricingDraft.instMonthlyIdr}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, instMonthlyIdr: v })}
                  />
                  <NumInput
                    label="Instansi Bulanan (Coret)"
                    value={pricingDraft.instMonthlyOriginalIdr}
                    onChange={(v) =>
                      setPricingDraft({ ...pricingDraft, instMonthlyOriginalIdr: v })
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <NumInput
                    label="Instansi Tahunan (Aktif)"
                    value={pricingDraft.instYearlyIdr}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, instYearlyIdr: v })}
                  />
                  <NumInput
                    label="Instansi Tahunan (Coret)"
                    value={pricingDraft.instYearlyOriginalIdr}
                    onChange={(v) =>
                      setPricingDraft({ ...pricingDraft, instYearlyOriginalIdr: v })
                    }
                  />
                </div>
              </div>

              {/* Kuota Cloud & QR */}
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold">Kuota Cloud (MB) &amp; QR Sertifikat</h2>
                <NumInput
                  label="Cloud Gratis (MB)"
                  value={pricingDraft.freeCloudStorageMb}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, freeCloudStorageMb: v })}
                />
                <NumInput
                  label="Cloud Pro (MB)"
                  value={pricingDraft.proCloudStorageMb}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proCloudStorageMb: v })}
                />
                <NumInput
                  label="Cloud Instansi (MB, 1024 = 1 GB)"
                  value={pricingDraft.instCloudStorageMb}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instCloudStorageMb: v })}
                />
                <NumInput
                  label="Kuota QR Pro / Bulan"
                  value={pricingDraft.proMonthlyCertQuota}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proMonthlyCertQuota: v })}
                />
                <NumInput
                  label="Kuota QR Instansi / Bulan"
                  value={pricingDraft.instMonthlyCertQuota}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instMonthlyCertQuota: v })}
                />
              </div>

              {/* Harga Add-On Permanen */}
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold">Harga Add-On Cloud Permanen (Rp)</h2>
                <NumInput
                  label="Tarif Bebas per 1 MB"
                  value={pricingDraft.addonPricePerMbIdr}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, addonPricePerMbIdr: v })}
                />
                <NumInput
                  label="Blok Cepat +100 MB"
                  value={pricingDraft.addonBlock100MbIdr}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, addonBlock100MbIdr: v })}
                />
                <NumInput
                  label="Blok Cepat +500 MB"
                  value={pricingDraft.addonBlock500MbIdr}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, addonBlock500MbIdr: v })}
                />
                <NumInput
                  label="Blok Cepat +1 GB (1024 MB)"
                  value={pricingDraft.addonBlock1024MbIdr}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, addonBlock1024MbIdr: v })}
                />
              </div>
            </div>

            {/* Kuota & Add-On Hapus Background Pas Foto */}
            <div className="space-y-3 border-t border-zinc-200 pt-6 text-xs dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-bold">
                  Kuota &amp; Harga Add-On Hapus Background Pas Foto
                </h2>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Kuota harian/bulanan direset otomatis mengikuti tanggal WIB (UTC+7). Add-On berlaku
                  permanen (tidak hangus ganti bulan), bebas batas harian, dan maksimal 150 kuota
                  per transaksi maupun total saldo akun.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <NumInput
                  label="Kuota Hapus BG Pro / Hari"
                  value={pricingDraft.proDailyBgQuota ?? 5}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proDailyBgQuota: v })}
                />
                <NumInput
                  label="Kuota Hapus BG Pro / Bulan"
                  value={pricingDraft.proMonthlyBgQuota ?? 100}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proMonthlyBgQuota: v })}
                />
                <NumInput
                  label="Kuota Hapus BG Instansi / Hari"
                  value={pricingDraft.instDailyBgQuota ?? 12}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instDailyBgQuota: v })}
                />
                <NumInput
                  label="Kuota Hapus BG Instansi / Bulan"
                  value={pricingDraft.instMonthlyBgQuota ?? 250}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instMonthlyBgQuota: v })}
                />
                <NumInput
                  label="Harga Add-On Satuan / Kuota (Rp)"
                  value={pricingDraft.bgAddonPricePerQuotaIdr ?? 1000}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, bgAddonPricePerQuotaIdr: v })}
                />
                <NumInput
                  label="Blok Hemat +10 Kuota (Rp)"
                  value={pricingDraft.bgAddonBlock10Idr ?? 7500}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, bgAddonBlock10Idr: v })}
                />
                <NumInput
                  label="Blok Hemat +50 Kuota (Rp)"
                  value={pricingDraft.bgAddonBlock50Idr ?? 40000}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, bgAddonBlock50Idr: v })}
                />
                <NumInput
                  label="Blok Hemat +100 Kuota (Rp)"
                  value={pricingDraft.bgAddonBlock100Idr ?? 85000}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, bgAddonBlock100Idr: v })}
                />
                <NumInput
                  label="Maks. Pembelian & Saldo Add-On (Maks. 150)"
                  value={pricingDraft.bgAddonMaxPurchaseQuota ?? 150}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      bgAddonMaxPurchaseQuota: Math.max(1, Math.min(150, v)),
                    })
                  }
                />
              </div>
            </div>

            {/* Kuota & Add-On Analisis Dokumen AI (Kalkulator Cetak) */}
            <div className="space-y-3 border-t border-zinc-200 pt-6 text-xs dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-bold">
                  Analisis Dokumen AI — Kalkulator Cetak (Kuota, Add-On &amp; Diskon Member)
                </h2>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Khusus pelanggan aktif Pro &amp; Instansi (reset otomatis harian/bulanan WIB). Add-On berlaku
                  permanen (maks. 300 kuota) dengan diskon member aktif Pro &amp; Instansi untuk paket hemat maupun satuan.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <NumInput
                  label="Kuota Analisis AI Pro / Hari"
                  value={pricingDraft.proDailyAiPrintQuota ?? 10}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proDailyAiPrintQuota: v })}
                />
                <NumInput
                  label="Kuota Analisis AI Pro / Bulan"
                  value={pricingDraft.proMonthlyAiPrintQuota ?? 150}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, proMonthlyAiPrintQuota: v })}
                />
                <NumInput
                  label="Kuota Analisis AI Instansi / Hari"
                  value={pricingDraft.instDailyAiPrintQuota ?? 30}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instDailyAiPrintQuota: v })}
                />
                <NumInput
                  label="Kuota Analisis AI Instansi / Bulan"
                  value={pricingDraft.instMonthlyAiPrintQuota ?? 500}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, instMonthlyAiPrintQuota: v })}
                />
                <NumInput
                  label="Harga Add-On Satuan / Analisis (Rp)"
                  value={pricingDraft.aiPrintAddonPricePerQuotaIdr ?? 1045}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, aiPrintAddonPricePerQuotaIdr: v })
                  }
                />
                <NumInput
                  label="Paket Hemat +20 Analisis (Rp)"
                  value={pricingDraft.aiPrintAddonBlock20Idr ?? 16500}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, aiPrintAddonBlock20Idr: v })}
                />
                <NumInput
                  label="Paket Hemat +50 Analisis (Rp)"
                  value={pricingDraft.aiPrintAddonBlock50Idr ?? 34375}
                  onChange={(v) => setPricingDraft({ ...pricingDraft, aiPrintAddonBlock50Idr: v })}
                />
                <NumInput
                  label="Paket Hemat +150 Analisis (Rp)"
                  value={pricingDraft.aiPrintAddonBlock150Idr ?? 82500}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, aiPrintAddonBlock150Idr: v })
                  }
                />
                <NumInput
                  label="Maks. Saldo Add-On AI (Maks. 300)"
                  value={pricingDraft.aiPrintAddonMaxPurchaseQuota ?? 300}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      aiPrintAddonMaxPurchaseQuota: Math.max(1, Math.min(300, v)),
                    })
                  }
                />
                <NumInput
                  label="Diskon Add-On Member Pro Aktif (%)"
                  value={pricingDraft.aiPrintAddonProDiscountPct ?? 5}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      aiPrintAddonProDiscountPct: Math.max(0, Math.min(80, v)),
                    })
                  }
                />
                <NumInput
                  label="Diskon Add-On Member Instansi Aktif (%)"
                  value={pricingDraft.aiPrintAddonInstDiscountPct ?? 10}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      aiPrintAddonInstDiscountPct: Math.max(0, Math.min(80, v)),
                    })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 border-t border-zinc-200 pt-6 lg:grid-cols-2 dark:border-zinc-800">
              {/* Diskon Perpanjangan & Referral */}
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold">Diskon Perpanjangan, Batas Gabung &amp; Referral (%)</h2>
                <div className="grid grid-cols-2 gap-3">
                  <NumInput
                    label="Perpanjangan Pro Bulanan (%)"
                    value={pricingDraft.proRenewalMonthlyPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, proRenewalMonthlyPct: v })}
                  />
                  <NumInput
                    label="Perpanjangan Pro Tahunan (%)"
                    value={pricingDraft.proRenewalYearlyPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, proRenewalYearlyPct: v })}
                  />
                  <NumInput
                    label="Perpanjangan Instansi Bulanan (%)"
                    value={pricingDraft.instRenewalMonthlyPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, instRenewalMonthlyPct: v })}
                  />
                  <NumInput
                    label="Perpanjangan Instansi Tahunan (%)"
                    value={pricingDraft.instRenewalYearlyPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, instRenewalYearlyPct: v })}
                  />
                  <NumInput
                    label="Batas Maks. Gabungan Diskon (%)"
                    value={pricingDraft.maxCombinedDiscountPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, maxCombinedDiscountPct: v })}
                  />
                  <NumInput
                    label="Diskon Referral User Baru (%)"
                    value={pricingDraft.referralNewUserDiscountPct}
                    onChange={(v) =>
                      setPricingDraft({ ...pricingDraft, referralNewUserDiscountPct: v })
                    }
                  />
                  <NumInput
                    label="Komisi Referral Pengundang (%)"
                    value={pricingDraft.referralCommissionPct}
                    onChange={(v) => setPricingDraft({ ...pricingDraft, referralCommissionPct: v })}
                  />
                </div>
              </div>

              {/* Info Payment Gateway Midtrans & Biaya Transaksi */}
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold">Payment Gateway Midtrans &amp; Catatan Manual</h2>
                <label className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
                  <span className="font-medium">Aktifkan opsi Midtrans di Checkout</span>
                  <input
                    type="checkbox"
                    checked={pricingDraft.midtransEnabled}
                    onChange={(e) =>
                      setPricingDraft({ ...pricingDraft, midtransEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>

                <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                      Biaya Transaksi Midtrans
                    </span>
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                      {formatFeeRuleBadge(
                        pricingDraft.midtransFeeType ?? 'fixed',
                        pricingDraft.midtransFeeFixedIdr ?? 0,
                        pricingDraft.midtransFeePercent ?? 0
                      )}
                    </span>
                  </div>
                  <FeeRuleEditor
                    feeType={pricingDraft.midtransFeeType ?? 'fixed'}
                    feeFixedIdr={pricingDraft.midtransFeeFixedIdr ?? 0}
                    feePercent={pricingDraft.midtransFeePercent ?? 0}
                    onChange={(patch) =>
                      setPricingDraft({
                        ...pricingDraft,
                        midtransFeeType: patch.feeType ?? pricingDraft.midtransFeeType ?? 'fixed',
                        midtransFeeFixedIdr:
                          patch.feeFixedIdr ?? pricingDraft.midtransFeeFixedIdr ?? 0,
                        midtransFeePercent:
                          patch.feePercent ?? pricingDraft.midtransFeePercent ?? 0,
                      })
                    }
                  />
                  <p className="text-[10px] text-zinc-500">
                    Persentase dihitung dari harga dasar sebelum diskon &amp; potongan saldo.
                  </p>
                </div>

                <label className="block space-y-1">
                  <span className="text-zinc-500">Catatan Umum Transfer Manual / QRIS</span>
                  <input
                    type="text"
                    value={pricingDraft.manualQrisNote}
                    onChange={(e) =>
                      setPricingDraft({ ...pricingDraft, manualQrisNote: e.target.value })
                    }
                    placeholder="Contoh: Sertakan nama/kode pesanan pada berita transfer..."
                    className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </label>
              </div>
            </div>

            {/* Multi-Bank Transfer Manual & QRIS Transfer Manual */}
            <div className="grid grid-cols-1 gap-6 border-t border-zinc-200 pt-6 text-xs lg:grid-cols-12 dark:border-zinc-800">
              {/* Daftar Bank Transfer Manual */}
              <div className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-bold">
                      <Building2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>
                        Daftar Bank Transfer Manual ({draftManualBanks.length}/{MAX_MANUAL_BANKS})
                      </span>
                    </h2>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Tambahkan beberapa rekening bank dan atur biaya transaksi (tetap, persen, atau
                      gabungan) per bank.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddManualBank}
                    disabled={draftManualBanks.length >= MAX_MANUAL_BANKS}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Bank</span>
                  </button>
                </div>

                {draftManualBanks.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-300 p-5 text-center text-zinc-500 dark:border-zinc-700">
                    Belum ada rekening bank manual. Klik <strong>Tambah Bank</strong> di atas.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {draftManualBanks.map((bank, idx) => (
                      <div
                        key={bank.id}
                        className={`space-y-3 rounded-xl border p-3.5 ${
                          bank.enabled
                            ? 'border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950/60'
                            : 'border-zinc-200/70 bg-zinc-100/60 opacity-70 dark:border-zinc-800/70 dark:bg-zinc-900/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-zinc-800 dark:text-zinc-100">
                              Bank #{idx + 1}
                            </span>
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                              Biaya: {formatFeeRuleBadge(bank.feeType, bank.feeFixedIdr, bank.feePercent)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium">
                              <input
                                type="checkbox"
                                checked={bank.enabled}
                                onChange={(e) =>
                                  handleUpdateManualBank(bank.id, { enabled: e.target.checked })
                                }
                                className="h-3.5 w-3.5 accent-indigo-600"
                              />
                              <span>Aktif</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => handleDeleteManualBank(bank.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 px-2 text-[11px] font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-zinc-500">Nama Bank</span>
                            <input
                              type="text"
                              value={bank.bankName}
                              onChange={(e) =>
                                handleUpdateManualBank(bank.id, { bankName: e.target.value })
                              }
                              placeholder="Bank BCA / Mandiri / BRI"
                              className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-zinc-500">Nomor Rekening</span>
                            <input
                              type="text"
                              value={bank.accountNumber}
                              onChange={(e) =>
                                handleUpdateManualBank(bank.id, { accountNumber: e.target.value })
                              }
                              placeholder="1234567890"
                              className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-zinc-500">Atas Nama</span>
                            <input
                              type="text"
                              value={bank.accountHolder}
                              onChange={(e) =>
                                handleUpdateManualBank(bank.id, { accountHolder: e.target.value })
                              }
                              placeholder="Nama pemilik rekening"
                              className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                            />
                          </label>
                        </div>

                        <FeeRuleEditor
                          feeType={bank.feeType}
                          feeFixedIdr={bank.feeFixedIdr}
                          feePercent={bank.feePercent}
                          onChange={(patch) => handleUpdateManualBank(bank.id, patch)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* QRIS Transfer Manual */}
              <div className="space-y-3 lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-bold">
                      <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>QRIS Transfer Manual</span>
                    </h2>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      Pengguna dapat langsung scan gambar QRIS ini saat checkout Transfer Manual.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                  <label className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900">
                    <span className="font-semibold">Aktifkan opsi QRIS Transfer Manual</span>
                    <input
                      type="checkbox"
                      checked={Boolean(pricingDraft.manualQrisEnabled)}
                      onChange={(e) =>
                        setPricingDraft({ ...pricingDraft, manualQrisEnabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-indigo-600"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] text-zinc-500">Label / Nama Merchant QRIS</span>
                    <input
                      type="text"
                      value={pricingDraft.manualQrisLabel ?? ''}
                      onChange={(e) =>
                        setPricingDraft({ ...pricingDraft, manualQrisLabel: e.target.value })
                      }
                      placeholder="QRIS Resmi myCertiCraft"
                      className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </label>

                  <input
                    ref={qrisFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadAdminQris}
                    className="hidden"
                  />

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                        Gambar QRIS Admin
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingQris}
                          onClick={() => qrisFileInputRef.current?.click()}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                        >
                          {uploadingQris ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Upload className="h-3 w-3" />
                          )}
                          <span>
                            {pricingDraft.manualQrisImageDataUrl ? 'Ganti QRIS' : 'Unggah QRIS'}
                          </span>
                        </button>
                        {pricingDraft.manualQrisImageDataUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPricingDraft({ ...pricingDraft, manualQrisImageDataUrl: '' })
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 px-2 text-[11px] font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {pricingDraft.manualQrisImageDataUrl ? (
                      <div className="flex justify-center rounded-xl border border-zinc-200 bg-white p-3">
                        <img
                          src={pricingDraft.manualQrisImageDataUrl}
                          alt="Preview QRIS Admin"
                          className="max-h-48 object-contain"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => qrisFileInputRef.current?.click()}
                        className="flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-zinc-300 bg-white p-5 text-center text-zinc-500 hover:border-indigo-400 dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <QrCode className="h-6 w-6 text-indigo-500" />
                        <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                          Klik untuk unggah gambar QRIS (PNG / JPG / WebP)
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        Biaya Transaksi QRIS
                      </span>
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                        {formatFeeRuleBadge(
                          pricingDraft.manualQrisFeeType ?? 'fixed',
                          pricingDraft.manualQrisFeeFixedIdr ?? 0,
                          pricingDraft.manualQrisFeePercent ?? 0
                        )}
                      </span>
                    </div>
                    <FeeRuleEditor
                      feeType={pricingDraft.manualQrisFeeType ?? 'fixed'}
                      feeFixedIdr={pricingDraft.manualQrisFeeFixedIdr ?? 0}
                      feePercent={pricingDraft.manualQrisFeePercent ?? 0}
                      onChange={(patch) =>
                        setPricingDraft({
                          ...pricingDraft,
                          manualQrisFeeType:
                            patch.feeType ?? pricingDraft.manualQrisFeeType ?? 'fixed',
                          manualQrisFeeFixedIdr:
                            patch.feeFixedIdr ?? pricingDraft.manualQrisFeeFixedIdr ?? 0,
                          manualQrisFeePercent:
                            patch.feePercent ?? pricingDraft.manualQrisFeePercent ?? 0,
                        })
                      }
                    />
                    <p className="rounded-lg bg-amber-50 p-2 text-[10px] leading-relaxed text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                      <strong>Aturan Ambang QRIS:</strong> Biaya transaksi QRIS otomatis{' '}
                      <strong>hanya diterapkan</strong> apabila total akhir pembayaran{' '}
                      <strong>setelah biaya transaksi QRIS</strong> lebih dari{' '}
                      <strong>Rp 499.999</strong> (mulai Rp 500.000). Jika ≤ Rp 499.999, biaya
                      QRIS otomatis Rp 0.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Galeri Publik & Komisi Kreator (Fase 2) */}
            <div className="space-y-3 border-t border-zinc-200 pt-6 text-xs dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-bold">Galeri Template Publik &amp; Komisi Kreator</h2>
                <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Mengatur insentif template publik Gratis (khusus ekspor dari akun Pro/Instansi +
                  IP Lock permanen) dan bagi hasil template publik Berbayar.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <NumInput
                  label="Insentif Gratis / Pemakai Pro (Rp)"
                  value={pricingDraft.freeTemplateCommissionIdr}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, freeTemplateCommissionIdr: v })
                  }
                />
                <NumInput
                  label="Plafon Insentif / Template / Bln (Rp)"
                  value={pricingDraft.freeTemplateMonthlyCapIdr}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, freeTemplateMonthlyCapIdr: v })
                  }
                />
                <NumInput
                  label="Bagi Hasil Kreator Berbayar (%)"
                  value={pricingDraft.paidTemplateCreatorSharePct}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      paidTemplateCreatorSharePct: Math.min(95, Math.max(10, v)),
                    })
                  }
                />
                <NumInput
                  label="Harga Minimum Template (Rp)"
                  value={pricingDraft.paidTemplateMinPriceIdr}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, paidTemplateMinPriceIdr: v })
                  }
                />
                <NumInput
                  label="Harga Maksimum Template (Rp)"
                  value={pricingDraft.paidTemplateMaxPriceIdr}
                  onChange={(v) =>
                    setPricingDraft({ ...pricingDraft, paidTemplateMaxPriceIdr: v })
                  }
                />
                <NumInput
                  label="Minimum Pencairan Kreator (Rp)"
                  value={pricingDraft.minCreatorPayoutIdr ?? 50000}
                  onChange={(v) =>
                    setPricingDraft({
                      ...pricingDraft,
                      minCreatorPayoutIdr: Math.min(5000000, Math.max(10000, v)),
                    })
                  }
                />
              </div>
            </div>

            <div className="flex justify-end border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <button
                type="submit"
                disabled={savingConfig}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingConfig && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Simpan Semua Pengaturan Harga &amp; Kuota</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 4: LEGAL IDENTITY & UU PDP DELETION QUEUE */}
        {activeTab === 'legal' && (
          <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveLegal}
              className="studio-surface space-y-4 rounded-2xl p-6 text-xs lg:col-span-6"
            >
              <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                Identitas Pengelola &amp; Kontak Resmi Halaman Legal
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Perubahan otomatis tampil di halaman Syarat &amp; Ketentuan, Kebijakan Privasi, dan
                Keamanan Data.
              </p>
              <TextInput
                label="Nama Brand"
                value={legalDraft.brandName}
                onChange={(v) => setLegalDraft({ ...legalDraft, brandName: v })}
              />
              <TextInput
                label="Nama Pengelola / Badan Usaha"
                value={legalDraft.operatorName}
                onChange={(v) => setLegalDraft({ ...legalDraft, operatorName: v })}
              />
              <TextInput
                label="Email Bantuan Resmi"
                value={legalDraft.supportEmail}
                onChange={(v) => setLegalDraft({ ...legalDraft, supportEmail: v })}
              />
              <TextInput
                label="Email Privasi / Petugas Pelindungan Data (DPO)"
                value={legalDraft.privacyEmail}
                onChange={(v) => setLegalDraft({ ...legalDraft, privacyEmail: v })}
              />
              <TextInput
                label="WhatsApp Layanan Pelanggan"
                value={legalDraft.whatsappSupport}
                onChange={(v) => setLegalDraft({ ...legalDraft, whatsappSupport: v })}
              />
              <TextInput
                label="Alamat Operasional"
                value={legalDraft.businessAddress}
                onChange={(v) => setLegalDraft({ ...legalDraft, businessAddress: v })}
              />
              <TextInput
                label="Tanggal Berlaku Dokumen"
                value={legalDraft.effectiveDate}
                onChange={(v) => setLegalDraft({ ...legalDraft, effectiveDate: v })}
              />
              <button
                type="submit"
                disabled={savingConfig}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingConfig && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan Identitas Legal</span>
              </button>
            </form>

            <div className="studio-surface rounded-2xl p-6 lg:col-span-6">
              <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                Antrean Pengajuan Hapus Akun — UU PDP (SLA 1×24 Jam)
              </h2>
              {deletions.length === 0 ? (
                <p className="mt-5 text-[13px] text-zinc-500">
                  Belum ada permohonan penghapusan akun.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-zinc-200/80 text-xs dark:divide-zinc-800/80">
                  {deletions.map((d) => (
                    <div key={d.id} className="py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">
                            {d.userName || 'Pengguna'} · {d.userEmail}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500">
                            {new Date(d.createdAt).toLocaleString('id-ID')} · Status:{' '}
                            <strong
                              className={
                                d.status === 'pending'
                                  ? 'text-amber-600'
                                  : d.status === 'completed'
                                    ? 'text-emerald-600'
                                    : 'text-zinc-500'
                              }
                            >
                              {d.status}
                            </strong>
                          </div>
                          {d.reason && (
                            <p className="mt-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                              Alasan: &ldquo;{d.reason}&rdquo;
                            </p>
                          )}
                        </div>
                        {d.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={async () => {
                              setBusyId(d.id);
                              try {
                                await adminCompleteDeletionRequest(d);
                                toast(`Data Cloud akun ${d.userEmail} telah dihapus permanen.`, 'success');
                                await loadAllAdminData();
                              } catch (err) {
                                toast(
                                  err instanceof Error ? err.message : 'Gagal memproses penghapusan.',
                                  'error'
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="h-8 shrink-0 rounded-lg bg-red-600 px-3 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            Proses &amp; Hapus Data
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 5: REFERRALS */}
        {activeTab === 'referrals' && (
          <section className="studio-surface mt-8 rounded-2xl p-6">
            <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
              Monitor Program Referral ({referrals.length})
            </h2>
            {referrals.length === 0 ? (
              <p className="mt-5 text-[13px] text-zinc-500">
                Belum ada pendaftaran melalui kode referral.
              </p>
            ) : (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-zinc-200/85 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                      <th className="pb-3 font-semibold">Kode Referral</th>
                      <th className="pb-3 font-semibold">Pengguna Diundang</th>
                      <th className="pb-3 font-semibold">Status</th>
                      <th className="pb-3 font-semibold">Komisi Masuk Saldo</th>
                      <th className="pb-3 font-semibold">Tanggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                    {referrals.map((r) => (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="py-3.5 font-mono font-semibold">{r.referralCode}</td>
                        <td className="py-3.5">{r.referredName || r.referredUid}</td>
                        <td className="py-3.5">
                          <span
                            className={
                              r.status === 'converted'
                                ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                : 'text-zinc-500'
                            }
                          >
                            {r.status === 'converted' ? 'Berlangganan (Cair)' : 'Terdaftar'}
                          </span>
                        </td>
                        <td className="py-3.5 font-mono font-semibold tabular-nums">
                          {formatIdr(r.commissionIdr)}
                        </td>
                        <td className="py-3.5 text-zinc-500">
                          {new Date(r.createdAt).toLocaleDateString('id-ID')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 6: CUSTOMERS, SUBSCRIPTIONS, WALLET & CLOUD BONUS */}
        {activeTab === 'customers' && (
          <section className="studio-surface mt-8 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                Daftar Pelanggan, Saldo &amp; Bonus Kuota Cloud ({customers.length})
              </h2>
              <input
                type="search"
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                placeholder="Cari nama, email, atau kode ref..."
                className="h-10 w-64 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
              />
            </div>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-zinc-200/85 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                    <th className="pb-3 font-semibold">Pelanggan</th>
                    <th className="pb-3 font-semibold">Paket &amp; Masa Aktif</th>
                    <th className="pb-3 font-semibold">Cloud (Terpakai / Kuota)</th>
                    <th className="pb-3 font-semibold">Saldo Akun</th>
                    <th className="pb-3 text-right font-semibold">Kelola</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                  {filteredCustomers.map((c) => {
                    const quotaMb = getEffectiveCloudQuotaMb(c.subscription, pricing);
                    return (
                      <tr
                        key={c.profile.uid}
                        className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30"
                      >
                        <td className="py-3.5 pr-3">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {c.profile.displayName}
                          </div>
                          <div className="text-xs text-zinc-500">{c.profile.email}</div>
                        </td>
                        <td className="py-3.5 pr-3">
                          <div className="font-semibold capitalize">
                            {c.subscription?.tier ?? 'free'} ({c.subscription?.status ?? 'active'})
                          </div>
                          {c.subscription?.expiresAt && (
                            <div className="text-xs text-zinc-500">
                              s.d. {new Date(c.subscription.expiresAt).toLocaleDateString('id-ID')}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 pr-3 font-mono tabular-nums">
                          <div>
                            {formatBytes(c.cloudUsage?.totalBytes ?? 0)} / {formatMb(quotaMb)}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            Add-On +{c.subscription?.permanentAddonMb ?? 0} MB · Bonus +
                            {c.subscription?.adminBonusMb ?? 0} MB
                          </div>
                          <div className="text-[11px] text-indigo-600 dark:text-indigo-400">
                            Hapus BG Add-On: {c.subscription?.bgAddonQuotaRemaining ?? 0}/150 · AI Cetak:{' '}
                            {c.subscription?.aiPrintAddonQuotaRemaining ?? 0}/300
                          </div>
                        </td>
                        <td className="py-3.5 pr-3 font-mono font-semibold tabular-nums">
                          {formatIdr(c.wallet?.balanceIdr ?? 0)}
                        </td>
                        <td className="py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => openCustomerModal(c)}
                            className="h-9 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700/80 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            Ubah Paket / Kuota
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />

      {/* Modal Kelola Pelanggan */}
      <Modal
        open={Boolean(editCust)}
        onClose={() => setEditCust(null)}
        title={`Kelola Pelanggan — ${editCust?.profile.displayName}`}
        subtitle={editCust?.profile.email}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditCust(null)}
              className="h-10 rounded-xl border border-zinc-200/90 px-4 text-[13px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={handleSaveCustomer}
              className="h-10 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              Simpan Perubahan
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-zinc-500">Tier Paket</span>
              <select
                value={custTier}
                onChange={(e) => setCustTier(e.target.value as 'free' | 'pro' | 'institution')}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="free">Gratis</option>
                <option value="pro">Pro (Individu)</option>
                <option value="institution">Instansi / Percetakan</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500">Siklus</span>
              <select
                value={custCycle}
                onChange={(e) => setCustCycle(e.target.value as 'none' | 'monthly' | 'yearly')}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="none">Tidak Ada</option>
                <option value="monthly">Bulanan</option>
                <option value="yearly">Tahunan</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500">Status</span>
              <select
                value={custStatus}
                onChange={(e) => setCustStatus(e.target.value as 'active' | 'expired')}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
              >
                <option value="active">Aktif</option>
                <option value="expired">Kedaluwarsa (Graceful Read-Only)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-zinc-500">Aktif Hingga</span>
              <input
                type="date"
                value={custExpDate}
                onChange={(e) => setCustExpDate(e.target.value)}
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <NumInput
              label="Add-On Permanen (MB)"
              value={custAddonMb}
              onChange={setCustAddonMb}
            />
            <NumInput
              label="Bonus Kuota Khusus Admin (MB)"
              value={custBonusMb}
              onChange={setCustBonusMb}
            />
            <NumInput
              label="Add-On Hapus BG (0 – 150)"
              value={custBgAddon}
              onChange={(v) => setCustBgAddon(Math.max(0, Math.min(150, v)))}
            />
            <NumInput
              label="Add-On Analisis AI Cetak (0 – 300)"
              value={custAiPrintAddon}
              onChange={(v) => setCustAiPrintAddon(Math.max(0, Math.min(300, v)))}
            />
          </div>

          <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <div className="font-semibold">Penyesuaian Saldo Akun (Opsional)</div>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-zinc-500">Tambah / Kurang (+/- Rp)</span>
                <input
                  type="number"
                  value={walletDelta}
                  onChange={(e) => setWalletDelta(Number(e.target.value) || 0)}
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>
              <label className="space-y-1">
                <span className="text-zinc-500">Catatan Mutasi</span>
                <input
                  type="text"
                  value={walletNote}
                  onChange={(e) => setWalletNote(e.target.value)}
                  placeholder="Contoh: Bonus kompensasi"
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-950"
                />
              </label>
            </div>
          </div>
        </div>
      </Modal>

      {/* Modal Alasan Penolakan Template Galeri */}
      <Modal
        open={Boolean(rejectGalleryTarget)}
        onClose={() => setRejectGalleryTarget(null)}
        title={`Tolak Template — ${rejectGalleryTarget?.title}`}
        subtitle="Berikan alasan singkat agar kreator dapat memperbaiki dan mengajukan ulang."
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRejectGalleryTarget(null)}
              className="h-9 rounded-lg border border-zinc-200 px-3.5 text-xs font-medium dark:border-zinc-700"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(busyId) || !rejectGalleryTarget}
              onClick={() =>
                rejectGalleryTarget &&
                handleModerateGallery(
                  rejectGalleryTarget,
                  'rejected',
                  rejectGalleryReason.trim() || 'Desain belum memenuhi standar kurasi Galeri Publik.'
                )
              }
              className="h-9 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Konfirmasi Tolak
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <label className="block font-medium text-zinc-700 dark:text-zinc-300">
            Alasan Penolakan
          </label>
          <textarea
            rows={3}
            value={rejectGalleryReason}
            onChange={(e) => setRejectGalleryReason(e.target.value)}
            placeholder="Contoh: Layout teks bertumpuk atau belum menggunakan variabel dinamis..."
            className="w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>
      </Modal>

      <PaymentProofLightboxModal
        order={proofLightboxOrder}
        onClose={() => setProofLightboxOrder(null)}
        busy={Boolean(busyId)}
        onApprove={async (order) => {
          await handleApproveOrder(order);
          setProofLightboxOrder(null);
        }}
        onReject={async (order) => {
          await handleRejectOrder(order);
          setProofLightboxOrder(null);
        }}
      />
    </div>
  );
}

function FeeRuleEditor({
  feeType,
  feeFixedIdr,
  feePercent,
  onChange,
}: {
  feeType: TransactionFeeType;
  feeFixedIdr: number;
  feePercent: number;
  onChange: (patch: {
    feeType?: TransactionFeeType;
    feeFixedIdr?: number;
    feePercent?: number;
  }) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <label className="block space-y-1">
        <span className="text-[11px] text-zinc-500">Tipe Biaya Transaksi</span>
        <select
          value={feeType}
          onChange={(e) => onChange({ feeType: e.target.value as TransactionFeeType })}
          className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
        >
          <option value="fixed">Nominal Tetap (Rp)</option>
          <option value="percent">Persentase (%)</option>
          <option value="combined">Gabungan (% + Rp)</option>
        </select>
      </label>

      {(feeType === 'fixed' || feeType === 'combined') && (
        <label className="block space-y-1">
          <span className="text-[11px] text-zinc-500">Biaya Tetap (Rp)</span>
          <input
            type="number"
            min={0}
            step={500}
            value={feeFixedIdr}
            onChange={(e) => onChange({ feeFixedIdr: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
          />
        </label>
      )}

      {(feeType === 'percent' || feeType === 'combined') && (
        <label className="block space-y-1">
          <span className="text-[11px] text-zinc-500">Persentase (%)</span>
          <input
            type="number"
            min={0}
            max={50}
            step={0.1}
            value={feePercent}
            onChange={(e) =>
              onChange({
                feePercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
              })
            }
            className="h-8 w-full rounded-lg border border-zinc-200 bg-white px-2.5 font-mono text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
          />
        </label>
      )}
    </div>
  );
}

function NumInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="font-medium text-zinc-600 dark:text-zinc-400">{label}</span>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 font-mono text-[13px] tabular-nums focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
      />
    </label>
  );
}

function TextInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="font-medium text-zinc-600 dark:text-zinc-400">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
      />
    </label>
  );
}
