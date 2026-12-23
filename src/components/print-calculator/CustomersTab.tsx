'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Edit3,
  Lock,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import type {
  PrintCalculatorEntitlements,
  PrintFeatureKey,
} from '@/src/lib/print-calculator/entitlements';
import { formatDateTimeId } from '@/src/lib/print-calculator/quote-export';
import { createId } from '@/src/lib/utils/id';
import {
  CUSTOMER_TYPE_META,
  type CustomerType,
  type PrintCustomer,
  type PrintPriceProfile,
} from '@/src/lib/print-calculator/types';

interface CustomersTabProps {
  ownerId: string;
  customers: PrintCustomer[];
  profiles: PrintPriceProfile[];
  entitlements: PrintCalculatorEntitlements;
  onSaveCustomer: (customer: PrintCustomer) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
  onSelectForCheckout: (customer: PrintCustomer) => void;
  onRequestUpgrade: (featureKey: PrintFeatureKey, detail?: string) => void;
}

const CUSTOMER_TYPES: Array<{ id: 'all' | CustomerType; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'umum', label: 'Umum' },
  { id: 'mahasiswa', label: 'Mahasiswa' },
  { id: 'reseller', label: 'Reseller' },
  { id: 'instansi', label: 'Instansi' },
];

export function CustomersTab({
  ownerId,
  customers,
  profiles,
  entitlements,
  onSaveCustomer,
  onDeleteCustomer,
  onSelectForCheckout,
  onRequestUpgrade,
}: CustomersTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | CustomerType>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<PrintCustomer | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('umum');
  const [defaultProfileId, setDefaultProfileId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const profileMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of profiles) map.set(p.id, p.name);
    return map;
  }, [profiles]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (typeFilter !== 'all' && c.customerType !== typeFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q)
      );
    });
  }, [customers, searchQuery, typeFilter]);

  const summary = useMemo(() => {
    const totalCount = customers.length;
    const repeatCount = customers.filter((c) => c.totalOrders >= 2).length;
    const totalSpent = customers.reduce((acc, c) => acc + (c.totalSpentIdr || 0), 0);
    return { totalCount, repeatCount, totalSpent };
  }, [customers]);

  const customerCap = entitlements.maxCustomers;
  const atCustomerLimit =
    customerCap !== null && customerCap > 0 && customers.length >= customerCap;

  const openCreateModal = () => {
    if (customerCap !== null && customers.length >= customerCap) {
      onRequestUpgrade(
        'customer_limit',
        `Paket ${entitlements.tierLabel} mendukung hingga ${customerCap} pelanggan tersimpan. Saat ini tercatat ${customers.length} pelanggan.`
      );
      return;
    }
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setCustomerType('umum');
    setDefaultProfileId('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (c: PrintCustomer) => {
    setEditingCustomer(c);
    setName(c.name);
    setPhone(c.phone);
    setCustomerType(c.customerType);
    setDefaultProfileId(c.defaultProfileId || '');
    setNotes(c.notes || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Nama pelanggan wajib diisi.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const now = new Date().toISOString();
      const record: PrintCustomer = editingCustomer
        ? {
            ...editingCustomer,
            name: name.trim(),
            phone: phone.trim(),
            customerType,
            defaultProfileId,
            notes: notes.trim(),
            updatedAt: now,
          }
        : {
            id: `cust_${createId().replace(/[^a-zA-Z0-9_-]/g, '')}`,
            ownerId,
            name: name.trim(),
            phone: phone.trim(),
            customerType,
            defaultProfileId,
            notes: notes.trim(),
            totalOrders: 0,
            totalSpentIdr: 0,
            lastOrderAt: '',
            createdAt: now,
            updatedAt: now,
          };
      await onSaveCustomer(record);
      setModalOpen(false);
    } catch {
      setFormError('Gagal menyimpan data pelanggan ke cloud.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    try {
      await onDeleteCustomer(id);
    } finally {
      setDeletingId(null);
    }
  };

  if (entitlements.maxCustomers === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-400">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-zinc-100">
          Daftar Pelanggan (CRM) &amp; Autocomplete Kasir
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
          Simpan kontak WhatsApp pelanggan tetap, pantau riwayat repeat order, dan pilih nama pelanggan secara instan di Meja Kasir mulai paket Pro. Auto-switch profil harga khusus tersedia di paket Instansi / Percetakan.
        </p>
        {customers.length > 0 && (
          <p className="mx-auto mt-3 max-w-md rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            {customers.length} data pelanggan lama Anda tetap tersimpan aman di cloud dan akan aktif kembali otomatis saat paket Pro atau Instansi diaktifkan.
          </p>
        )}
        <div className="mt-6">
          <button
            type="button"
            onClick={() => onRequestUpgrade('customer_crm')}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
          >
            <span>Lihat Manfaat &amp; Upgrade Paket</span>
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            Total Pelanggan Tersimpan
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-zinc-100">
            {summary.totalCount}
            {customerCap !== null && (
              <span className="ml-1 text-sm font-medium text-slate-400 dark:text-zinc-500">
                / {customerCap}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            {customerCap !== null && customers.length > customerCap
              ? 'Melebihi kuota paket saat ini · Data lama tetap aman'
              : customerCap !== null
                ? `Kuota paket ${entitlements.tierLabel} · Upgrade Instansi untuk tanpa batas`
                : 'Tersinkronisasi otomatis di Cloud Firestore'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            Pelanggan Repeat Order (≥ 2×)
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {summary.repeatCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            {entitlements.canAutoSwitchCustomerProfile
              ? 'Otomatis terhubung ke profil harga khusus'
              : 'Auto-switch profil harga tersedia di paket Instansi'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            Akumulasi Belanja Pelanggan
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatIdr(summary.totalSpent)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
            Tercatat dari semua transaksi tersimpan
          </p>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, nomor WA, atau catatan..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-zinc-800 dark:bg-zinc-950">
              {CUSTOMER_TYPES.map((t) => {
                const active = typeFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTypeFilter(t.id)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              atCustomerLimit
                ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            {atCustomerLimit ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span>
              {atCustomerLimit ? 'Kuota Penuh · Upgrade' : 'Tambah Pelanggan'}
            </span>
          </button>
        </div>

        {/* Table */}
        <div className="mt-4 overflow-x-auto">
          {filteredCustomers.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 py-12 text-center dark:border-zinc-800">
              <Users className="h-8 w-8 text-slate-300 dark:text-zinc-600" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-zinc-300">
                {customers.length === 0
                  ? 'Belum ada data pelanggan tersimpan'
                  : 'Tidak ada pelanggan yang cocok dengan filter'}
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-zinc-400">
                Pelanggan baru juga akan otomatis masuk ke daftar ini setiap kali kasir menyimpan transaksi dengan nama pelanggan.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
                  <th className="py-2.5 pr-3">Pelanggan</th>
                  <th className="px-3 py-2.5">Kategori & Profil Harga</th>
                  <th className="px-3 py-2.5 text-right">Order</th>
                  <th className="px-3 py-2.5 text-right">Total Belanja</th>
                  <th className="px-3 py-2.5">Order Terakhir</th>
                  <th className="py-2.5 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {filteredCustomers.map((c) => {
                  const linkedProfileName = c.defaultProfileId
                    ? profileMap.get(c.defaultProfileId) || 'Profil terhapus'
                    : 'Ikuti profil aktif';
                  return (
                    <tr
                      key={c.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-zinc-800/40"
                    >
                      <td className="py-3 pr-3 align-top">
                        <div className="font-semibold text-slate-900 dark:text-zinc-100">
                          {c.name}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
                          <Phone className="h-3 w-3 shrink-0" />
                          <span className="font-mono">{c.phone || 'Belum ada no. WA'}</span>
                        </div>
                        {c.notes && (
                          <p className="mt-1 line-clamp-1 text-[11px] text-slate-500 dark:text-zinc-400">
                            {c.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <div className="font-medium text-slate-800 dark:text-zinc-200">
                          {CUSTOMER_TYPE_META[c.customerType]}
                        </div>
                        {entitlements.canAutoSwitchCustomerProfile ? (
                          <div className="mt-0.5 text-[11px] text-indigo-600 dark:text-indigo-400">
                            {linkedProfileName}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onRequestUpgrade('customer_auto_switch')}
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-600 dark:text-zinc-500 dark:hover:text-indigo-400"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            <span>
                              {c.defaultProfileId
                                ? `${linkedProfileName} (Instansi)`
                                : 'Auto-switch profil (Instansi)'}
                            </span>
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono font-semibold tabular-nums text-slate-800 dark:text-zinc-200">
                        {c.totalOrders}×
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                        {formatIdr(c.totalSpentIdr)}
                      </td>
                      <td className="px-3 py-3 align-top text-[11px] text-slate-500 dark:text-zinc-400">
                        {c.lastOrderAt ? formatDateTimeId(c.lastOrderAt) : 'Belum pernah order'}
                      </td>
                      <td className="py-3 pl-3 text-right align-top">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectForCheckout(c)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                          >
                            Pilih ke Kasir
                            <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            title="Edit pelanggan"
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {deletingId === c.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(c.id)}
                                className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingId(null)}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-300"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDeletingId(c.id)}
                              title="Hapus pelanggan"
                              className="rounded-md border border-slate-200 p-1.5 text-slate-500 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-rose-900/50 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {editingCustomer ? 'Edit Data Pelanggan' : 'Tambah Pelanggan Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5 px-5 py-4 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-zinc-300">
                  Nama Pelanggan / Instansi *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Budi Santoso / BEM Fakultas Teknik"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-zinc-300">
                    Nomor WhatsApp
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-zinc-300">
                    Kategori Pelanggan
                  </label>
                  <select
                    value={customerType}
                    onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    <option value="umum">Umum</option>
                    <option value="mahasiswa">Mahasiswa / Pelajar</option>
                    <option value="reseller">Reseller / Mitra</option>
                    <option value="instansi">Instansi / Kantor</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-zinc-300">
                  Profil Harga Default (Otomatis Aktif di Kasir)
                </label>
                {entitlements.canAutoSwitchCustomerProfile ? (
                  <select
                    value={defaultProfileId}
                    onChange={(e) => setDefaultProfileId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  >
                    <option value="">Ikuti profil aktif kasir</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRequestUpgrade('customer_auto_switch')}
                    className="flex w-full items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-left text-slate-600 transition-colors hover:border-indigo-400 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:border-indigo-600 dark:hover:text-indigo-300"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      <span>Auto-switch profil harga khusus (Paket Instansi)</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-zinc-300">
                  Catatan Preferensi (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Selalu cetak HVS 80gsm, minta faktur PPN..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-600 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Pelanggan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
