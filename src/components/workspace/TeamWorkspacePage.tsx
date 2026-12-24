import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  CheckSquare,
  Globe,
  Plus,
  Trash2,
  Loader2,
  Crown,
  LogIn,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Copy,
  ShieldCheck,
  MessageSquare,
  Mail,
  ClipboardList,
  Search,
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { WhatsappGatewaySettings } from '@/src/components/integrations/WhatsappGatewaySettings';
import { EmailGatewaySettings } from '@/src/components/integrations/EmailGatewaySettings';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  createCustomDomain,
  createWorkspace,
  deleteCustomDomain,
  inviteWorkspaceMember,
  listMyCustomDomains,
  listMyWorkspaces,
  listWorkspaceApprovals,
  listWorkspaceMembers,
  removeWorkspaceMember,
  reviewBatchApproval,
  updateWorkspaceMemberRole,
} from '@/src/lib/cloud/v3-service';
import {
  fetchCustomDomainConfig,
  listWorkspaceAuditLogs,
  logWorkspaceAuditEvent,
  verifyCustomDomainDnsAndHttps,
  type CustomDomainConfigInfo,
} from '@/src/lib/cloud/v4-service';
import type {
  BatchApprovalRequestRecord,
  CustomDomainRecord,
  WorkspaceAuditAction,
  WorkspaceAuditLogRecord,
  WorkspaceMemberRecord,
  WorkspaceRecord,
  WorkspaceRole,
} from '@/src/types/cloud';

interface TeamWorkspacePageProps {
  onNavigate: (path: string) => void;
}

type WorkspaceTab = 'members' | 'approvals' | 'domains' | 'whatsapp' | 'audit';
type GatewaySubTab = 'whatsapp' | 'email';

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Pemilik (Owner)',
  admin: 'Admin Tim',
  designer: 'Desainer Template',
  operator: 'Operator Data',
  approver: 'Penyetuju (Approver)',
};

const AUDIT_ACTION_LABELS: Record<WorkspaceAuditAction, string> = {
  gateway_updated: 'Gateway Diperbarui',
  gateway_deleted: 'Gateway Dihapus',
  batch_approved: 'Batch Disetujui',
  batch_revision: 'Revisi Batch Diminta',
  cert_revoked: 'Sertifikat Dicabut',
  cert_restored: 'Sertifikat Dipulihkan',
  cert_revised: 'Data Sertifikat Direvisi',
  bulk_email_sent: 'Kirim Email Massal',
  bulk_whatsapp_sent: 'Kirim WhatsApp Massal',
  domain_verified: 'Domain Diverifikasi',
};

function formatAuditTimestamp(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TeamWorkspacePage({ onNavigate }: TeamWorkspacePageProps) {
  const { user, profile, signInWithGoogle, getEffectiveTier } = useAccountStore();
  const { toast } = useUiStore();

  const isInstansi = getEffectiveTier() === 'institution';
  const [tab, setTab] = useState<WorkspaceTab>('members');
  const [loading, setLoading] = useState(false);

  // Workspaces & Members
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [activeWs, setActiveWs] = useState<WorkspaceRecord | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('operator');
  const [inviting, setInviting] = useState(false);

  // Batch Approvals
  const [approvals, setApprovals] = useState<BatchApprovalRequestRecord[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Custom Domains
  const [domains, setDomains] = useState<CustomDomainRecord[]>([]);
  const [newHostname, setNewHostname] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);
  const [domainConfig, setDomainConfig] = useState<CustomDomainConfigInfo>({
    expectedCname: 'cname.vercel-dns.com',
    isCustomConfigured: false,
    optionalNote:
      'Fitur custom domain bersifat opsional. Peserta tetap dapat menggunakan tautan verifikasi default.',
  });
  const [httpsStatusMap, setHttpsStatusMap] = useState<
    Record<string, { reachable: boolean; status: number | null }>
  >({});

  // Gateway Sub-Tab
  const [gatewaySubTab, setGatewaySubTab] = useState<GatewaySubTab>('whatsapp');

  // Workspace Audit Log
  const [auditLogs, setAuditLogs] = useState<WorkspaceAuditLogRecord[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const loadAll = useCallback(async () => {
    if (!user || !isInstansi) return;
    setLoading(true);
    try {
      const [wsList, aprList, domList, domCfg] = await Promise.all([
        listMyWorkspaces(user.uid, user.email),
        listWorkspaceApprovals(user.uid),
        listMyCustomDomains(user.uid),
        fetchCustomDomainConfig(),
      ]);
      setWorkspaces(wsList);
      setApprovals(aprList);
      setDomains(domList);
      setDomainConfig(domCfg);
      const current = activeWs ? wsList.find((w) => w.id === activeWs.id) ?? wsList[0] ?? null : wsList[0] ?? null;
      setActiveWs(current);
      if (current && current.ownerUid === user.uid) {
        const mems = await listWorkspaceMembers(current.id, current.ownerUid);
        setMembers(mems);
      } else {
        setMembers([]);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat Ruang Kerja Tim.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, isInstansi, activeWs, toast]);

  const loadAuditLogs = useCallback(async () => {
    if (!user || !isInstansi) return;
    if (activeWs && activeWs.ownerUid !== user.uid) {
      setAuditLogs([]);
      return;
    }
    setLoadingAudit(true);
    try {
      const logs = await listWorkspaceAuditLogs(user.uid, activeWs?.id, 120);
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  }, [user, isInstansi, activeWs]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isInstansi]);

  useEffect(() => {
    if (tab === 'audit') {
      void loadAuditLogs();
    }
  }, [tab, activeWs?.id, loadAuditLogs]);

  const handleCreateWorkspace = async () => {
    if (!user || !newWsName.trim()) return;
    setCreatingWs(true);
    try {
      const ws = await createWorkspace({
        ownerUid: user.uid,
        ownerEmail: user.email || '',
        ownerName: profile?.displayName || user.displayName || 'Pemilik',
        name: newWsName,
        description: newWsDesc,
      });
      setNewWsName('');
      setNewWsDesc('');
      setActiveWs(ws);
      await loadAll();
      toast(`Ruang kerja "${ws.name}" berhasil dibuat.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat ruang kerja.', 'error');
    } finally {
      setCreatingWs(false);
    }
  };

  const handleInviteMember = async () => {
    if (!user || !activeWs || !inviteEmail.trim()) return;
    setInviting(true);
    try {
      await inviteWorkspaceMember({
        workspace: activeWs,
        email: inviteEmail,
        displayName: inviteName,
        role: inviteRole,
        invitedBy: user.uid,
      });
      setInviteEmail('');
      setInviteName('');
      await loadAll();
      toast('Anggota tim berhasil ditambahkan ke ruang kerja.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menambahkan anggota tim.', 'error');
    } finally {
      setInviting(false);
    }
  };

  const handleChangeRole = async (member: WorkspaceMemberRecord, role: WorkspaceRole) => {
    setBusyId(member.id);
    try {
      const updated = await updateWorkspaceMemberRole(member, role);
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      toast('Peran anggota diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memperbarui peran.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveMember = async (member: WorkspaceMemberRecord) => {
    if (!activeWs) return;
    setBusyId(member.id);
    try {
      await removeWorkspaceMember(activeWs, member);
      await loadAll();
      toast(`Anggota ${member.email} dihapus dari ruang kerja.`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus anggota.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewApproval = async (
    approval: BatchApprovalRequestRecord,
    decision: 'approved' | 'revision_requested'
  ) => {
    if (!user) return;
    setBusyId(approval.id);
    try {
      const updated = await reviewBatchApproval({
        approval,
        reviewerUid: user.uid,
        reviewerName: profile?.displayName || user.displayName || 'Approver',
        decision,
        reviewNote: reviewNotes[approval.id],
      });
      setApprovals((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      void logWorkspaceAuditEvent({
        workspaceId: approval.workspaceId || activeWs?.id,
        ownerUid: approval.ownerUid || activeWs?.ownerUid,
        actorUid: user.uid,
        actorName: profile?.displayName || user.displayName || 'Approver',
        action: decision === 'approved' ? 'batch_approved' : 'batch_revision',
        targetLabel: approval.eventTitle,
        detail:
          reviewNotes[approval.id]?.trim() ||
          `${approval.recipientCount} peserta · ${decision === 'approved' ? 'Disetujui' : 'Perlu revisi'}`,
      });
      toast(
        decision === 'approved'
          ? 'Batch sertifikat disetujui untuk diterbitkan.'
          : 'Permintaan revisi telah dikirim ke operator.',
        decision === 'approved' ? 'success' : 'info'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses persetujuan.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddDomain = async () => {
    if (!user || !newHostname.trim()) return;
    setAddingDomain(true);
    try {
      const created = await createCustomDomain({
        ownerUid: user.uid,
        hostname: newHostname,
        workspaceId: activeWs?.id,
      });
      setDomains((prev) => [created, ...prev]);
      setNewHostname('');
      toast('Domain ditambahkan. Pasang record CNAME & TXT lalu klik Cek Verifikasi DNS.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menambahkan domain.', 'error');
    } finally {
      setAddingDomain(false);
    }
  };

  const handleVerifyDomain = async (domain: CustomDomainRecord) => {
    setBusyId(domain.id);
    try {
      const res = await verifyCustomDomainDnsAndHttps(domain);
      setDomains((prev) => prev.map((d) => (d.id === res.domain.id ? res.domain : d)));
      setHttpsStatusMap((prev) => ({
        ...prev,
        [domain.id]: { reachable: res.httpsReachable, status: res.httpsStatus },
      }));
      if (res.expectedCname) {
        setDomainConfig((prev) => ({ ...prev, expectedCname: res.expectedCname }));
      }
      if (res.verified && user) {
        void logWorkspaceAuditEvent({
          workspaceId: domain.workspaceId || activeWs?.id,
          ownerUid: domain.ownerUid,
          actorUid: user.uid,
          actorName: profile?.displayName || user.displayName || 'Pemilik',
          action: 'domain_verified',
          targetLabel: domain.hostname,
          detail: res.httpsReachable
            ? `DNS & HTTPS aktif (${res.httpsStatus ?? 200})`
            : 'DNS terverifikasi · HTTPS belum merespons',
        });
      }
      toast(res.message, res.verified ? 'success' : 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa DNS & HTTPS.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDomain = async (domainId: string) => {
    setBusyId(domainId);
    try {
      await deleteCustomDomain(domainId);
      setDomains((prev) => prev.filter((d) => d.id !== domainId));
      toast('Domain kustom dihapus.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus domain.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending_approval').length;

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== 'all' && entry.action !== auditActionFilter) return false;
      if (!q) return true;
      return (
        (entry.targetLabel || '').toLowerCase().includes(q) ||
        (entry.actorName || '').toLowerCase().includes(q) ||
        (entry.detail || '').toLowerCase().includes(q) ||
        AUDIT_ACTION_LABELS[entry.action].toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditActionFilter, auditSearch]);

  return (
    <div className="studio-page flex min-h-screen flex-col">
      <AppHeader currentPath="/tim" onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="border-b border-zinc-200/85 pb-8 dark:border-zinc-800/80">
          <h1 className="text-2xl font-bold tracking-[-0.025em] text-zinc-900 sm:text-[1.875rem] dark:text-zinc-50">
            Ruang Kerja Tim Instansi &amp; Domain Verifikasi
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
            Kelola kolaborasi multi-operator, alur persetujuan (approval) sebelum terbit, serta
            domain verifikasi kustom milik instansi Anda.
          </p>
        </div>

        {!user ? (
          <div className="studio-surface mt-10 flex flex-col items-center justify-center rounded-2xl border-dashed px-6 py-20 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400">
              <Users className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Masuk untuk Mengakses Ruang Kerja Tim
            </h2>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk dengan Google</span>
            </button>
          </div>
        ) : !isInstansi ? (
          <div className="studio-surface mt-10 flex flex-col items-center justify-center rounded-2xl border-indigo-200/80 px-6 py-16 text-center dark:border-indigo-900/50">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400">
              <Crown className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Ruang Kerja Tim &amp; Custom Domain Khusus Paket Instansi
            </h2>
            <p className="mt-2 max-w-lg text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              Upgrade ke paket Instansi / Percetakan untuk mengundang Desainer, Operator Data, dan
              Approver serta menggunakan subdomain verifikasi resmi instansi Anda sendiri.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/paket')}
              className="mt-6 h-10 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              Upgrade ke Paket Instansi
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-8">
            {/* Workspace Tab Switcher */}
            <div className="flex flex-wrap gap-2 border-b border-zinc-200/85 pb-4 dark:border-zinc-800/80">
              {(
                [
                  ['members', 'Anggota & Peran', Users],
                  [
                    'approvals',
                    `Persetujuan Batch${pendingApprovalsCount > 0 ? ` (${pendingApprovalsCount})` : ''}`,
                    CheckSquare,
                  ],
                  ['domains', `Domain Verifikasi (${domains.length})`, Globe],
                  ['whatsapp', 'Gateway WA & Email', MessageSquare],
                  ['audit', 'Audit Log', ClipboardList],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition-colors ${
                    tab === key
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#131720] dark:text-zinc-300 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              </div>
            ) : tab === 'members' ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-5 lg:col-span-5">
                  <div className="studio-surface rounded-2xl p-6">
                    <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-50">
                      Buat Ruang Kerja Baru
                    </h2>
                    <div className="mt-4 space-y-3 text-[13px]">
                      <input
                        type="text"
                        value={newWsName}
                        onChange={(e) => setNewWsName(e.target.value)}
                        placeholder="Nama divisi / lembaga (mis. Panitia Wisuda 2026)"
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                      />
                      <input
                        type="text"
                        value={newWsDesc}
                        onChange={(e) => setNewWsDesc(e.target.value)}
                        placeholder="Deskripsi singkat (opsional)"
                        className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                      />
                      <button
                        type="button"
                        disabled={creatingWs || !newWsName.trim()}
                        onClick={() => void handleCreateWorkspace()}
                        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{creatingWs ? 'Membuat...' : 'Buat Ruang Kerja'}</span>
                      </button>
                    </div>
                  </div>

                  {workspaces.length > 0 && (
                    <div className="studio-surface rounded-2xl p-5">
                      <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        Ruang Kerja Anda
                      </div>
                      <div className="mt-3 space-y-2">
                        {workspaces.map((ws) => (
                          <button
                            key={ws.id}
                            type="button"
                            onClick={async () => {
                              setActiveWs(ws);
                              if (ws.ownerUid === user.uid) {
                                const list = await listWorkspaceMembers(ws.id, ws.ownerUid);
                                setMembers(list);
                              }
                            }}
                            className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                              activeWs?.id === ws.id
                                ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/30'
                                : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800'
                            }`}
                          >
                            <div className="font-semibold">{ws.name}</div>
                            <div className="mt-0.5 text-[11px] text-zinc-500">
                              {ws.memberEmails.length} anggota
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-7">
                  <div className="studio-surface rounded-2xl p-6">
                    {!activeWs ? (
                      <div className="py-14 text-center text-[13px] text-zinc-500">
                        Buat ruang kerja pertama Anda di panel kiri untuk mulai mengundang tim.
                      </div>
                    ) : (
                      <div className="space-y-5">
                        <div className="border-b border-zinc-200/85 pb-4 dark:border-zinc-800/80">
                          <h2 className="text-[15px] font-bold text-zinc-900 dark:text-zinc-50">
                            {activeWs.name}
                          </h2>
                          {activeWs.description && (
                            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                              {activeWs.description}
                            </p>
                          )}
                        </div>

                        {activeWs.ownerUid === user.uid && (
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                            <input
                              type="email"
                              value={inviteEmail}
                              onChange={(e) => setInviteEmail(e.target.value)}
                              placeholder="Email anggota Google"
                              className="h-10 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] sm:col-span-4 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                            />
                            <input
                              type="text"
                              value={inviteName}
                              onChange={(e) => setInviteName(e.target.value)}
                              placeholder="Nama (opsional)"
                              className="h-10 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] sm:col-span-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                            />
                            <select
                              value={inviteRole}
                              onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                              className="h-10 rounded-xl border border-zinc-200/90 bg-white px-2.5 text-[13px] sm:col-span-3 dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                            >
                              <option value="admin">Admin Tim</option>
                              <option value="designer">Desainer</option>
                              <option value="operator">Operator</option>
                              <option value="approver">Approver</option>
                            </select>
                            <button
                              type="button"
                              disabled={inviting || !inviteEmail.trim()}
                              onClick={() => void handleInviteMember()}
                              className="h-10 rounded-xl bg-indigo-600 px-3 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50 sm:col-span-2"
                            >
                              {inviting ? '...' : 'Undang'}
                            </button>
                          </div>
                        )}

                        <div className="divide-y divide-zinc-200/80 text-[13px] dark:divide-zinc-800/80">
                          {members.map((m) => (
                            <div
                              key={m.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-3.5"
                            >
                              <div>
                                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                                  {m.displayName || m.email}
                                </div>
                                <div className="mt-0.5 font-mono text-[11.5px] text-zinc-500">
                                  {m.email} · {m.status === 'active' ? 'Aktif' : 'Diundang'}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {m.role === 'owner' ? (
                                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                                    {ROLE_LABELS.owner}
                                  </span>
                                ) : (
                                  <>
                                    <select
                                      value={m.role}
                                      disabled={busyId === m.id}
                                      onChange={(e) =>
                                        void handleChangeRole(m, e.target.value as WorkspaceRole)
                                      }
                                      className="h-8 rounded-lg border border-zinc-200/90 bg-white px-2 text-xs dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                                    >
                                      <option value="admin">Admin Tim</option>
                                      <option value="designer">Desainer</option>
                                      <option value="operator">Operator</option>
                                      <option value="approver">Approver</option>
                                    </select>
                                    <button
                                      type="button"
                                      disabled={busyId === m.id}
                                      onClick={() => void handleRemoveMember(m)}
                                      className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : tab === 'approvals' ? (
              <div className="studio-surface rounded-2xl p-6">
                <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-50">
                  Antrean Persetujuan Batch Sertifikat
                </h2>
                <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                  Operator dapat mengajukan pratinjau batch dari Editor → Tab 3 (Ekspor) → Terbitkan
                  ke Cloud → Ajukan Persetujuan Tim.
                </p>

                {approvals.length === 0 ? (
                  <div className="py-14 text-center text-[13px] text-zinc-500">
                    Belum ada pengajuan persetujuan batch.
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
                    {approvals.map((apr) => (
                      <div key={apr.id} className="space-y-2.5 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-zinc-900 dark:text-zinc-100">
                              {apr.eventTitle}
                            </div>
                            <div className="mt-0.5 text-zinc-500">
                              Template: {apr.templateName} · Penerbit: {apr.issuerName} ·{' '}
                              <span className="font-mono tabular-nums">
                                {apr.recipientCount} peserta
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-zinc-500">
                              Diajukan oleh {apr.requesterName} · {apr.createdAt.slice(0, 10)}
                            </div>
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              apr.status === 'approved'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : apr.status === 'revision_requested'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {apr.status === 'approved'
                              ? 'Disetujui'
                              : apr.status === 'revision_requested'
                              ? 'Perlu Revisi'
                              : 'Menunggu Persetujuan'}
                          </span>
                        </div>

                        {apr.reviewNote && (
                          <div className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600 dark:bg-zinc-950 dark:text-zinc-300">
                            Catatan Reviewer ({apr.reviewerName || 'Approver'}): {apr.reviewNote}
                          </div>
                        )}

                        {apr.status === 'pending_approval' && apr.ownerUid === user.uid && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={reviewNotes[apr.id] || ''}
                              onChange={(e) =>
                                setReviewNotes((prev) => ({ ...prev, [apr.id]: e.target.value }))
                              }
                              placeholder="Catatan persetujuan / revisi (opsional)"
                              className="h-8 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                            />
                            <button
                              type="button"
                              disabled={busyId === apr.id}
                              onClick={() => void handleReviewApproval(apr, 'approved')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Setujui</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === apr.id}
                              onClick={() => void handleReviewApproval(apr, 'revision_requested')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Minta Revisi</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : tab === 'whatsapp' ? (
              <div className="space-y-5">
                {workspaces.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-500">Pilih Ruang Kerja:</span>
                    {workspaces.map((ws) => (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => setActiveWs(ws)}
                        className={`h-8 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          activeWs?.id === ws.id
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/30 dark:text-indigo-300'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                        }`}
                      >
                        {ws.name}
                      </button>
                    ))}
                  </div>
                )}

                {!activeWs ? (
                  <div className="studio-surface rounded-2xl p-12 text-center text-[13px] text-zinc-500">
                    Buat ruang kerja terlebih dahulu di tab Anggota &amp; Peran untuk mengatur
                    gateway WhatsApp &amp; Email tim.
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="inline-flex rounded-xl bg-zinc-200/60 p-1 dark:bg-zinc-900/90">
                      <button
                        type="button"
                        onClick={() => setGatewaySubTab('whatsapp')}
                        className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors ${
                          gatewaySubTab === 'whatsapp'
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                        }`}
                      >
                        <MessageSquare className="h-4 w-4" />
                        <span>WhatsApp Gateway</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGatewaySubTab('email')}
                        className={`inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-colors ${
                          gatewaySubTab === 'email'
                            ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                        }`}
                      >
                        <Mail className="h-4 w-4" />
                        <span>Email Gateway</span>
                      </button>
                    </div>

                    {gatewaySubTab === 'whatsapp' ? (
                      <WhatsappGatewaySettings
                        scope="workspace"
                        scopeId={activeWs.id}
                        ownerUid={activeWs.ownerUid}
                        heading={`Gateway WhatsApp · ${activeWs.name}`}
                        description="Pemilik ruang kerja mengatur token sekali saja. Seluruh operator tim dapat mengirim sertifikat massal memakai gateway ini tanpa pernah melihat token asli."
                        canEdit={activeWs.ownerUid === user.uid}
                      />
                    ) : (
                      <EmailGatewaySettings
                        scope="workspace"
                        scopeId={activeWs.id}
                        ownerUid={activeWs.ownerUid}
                        heading={`Gateway Email · ${activeWs.name}`}
                        description="Konfigurasi SMTP, Resend, atau Brevo sekali untuk seluruh operator tim. Kredensial terenkripsi AES-256-GCM di server dan tidak pernah ditampilkan kembali."
                        canEdit={activeWs.ownerUid === user.uid}
                      />
                    )}
                  </div>
                )}
              </div>
            ) : tab === 'audit' ? (
              <div className="space-y-5">
                {workspaces.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-500">Pilih Ruang Kerja:</span>
                    {workspaces.map((ws) => (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => setActiveWs(ws)}
                        className={`h-8 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          activeWs?.id === ws.id
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/30 dark:text-indigo-300'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                        }`}
                      >
                        {ws.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="studio-surface rounded-2xl p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200/85 pb-5 dark:border-zinc-800/80">
                    <div>
                      <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-50">
                        Audit Log Aktivitas Ruang Kerja
                        {activeWs ? ` · ${activeWs.name}` : ''}
                      </h2>
                      <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                        Jejak kronologis permanen (append-only) untuk perubahan gateway,
                        persetujuan batch, revisi/pencabutan sertifikat, pengiriman massal, dan
                        verifikasi domain.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={loadingAudit}
                      onClick={() => void loadAuditLogs()}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200/90 bg-white px-4 text-[13px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700/80 dark:bg-[#131720] dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                      <span>Segarkan</span>
                    </button>
                  </div>

                  {activeWs && activeWs.ownerUid !== user.uid ? (
                    <div className="py-14 text-center text-[13px] text-zinc-500">
                      Audit log lengkap hanya dapat dilihat oleh pemilik ruang kerja (Owner).
                    </div>
                  ) : (
                    <>
                      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                        <div className="relative flex-1">
                          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                          <input
                            type="text"
                            value={auditSearch}
                            onChange={(e) => setAuditSearch(e.target.value)}
                            placeholder="Cari target, pelaku, atau detail aktivitas..."
                            className="h-10 w-full rounded-xl border border-zinc-200/90 bg-white pr-3.5 pl-10 text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                          />
                        </div>
                        <select
                          value={auditActionFilter}
                          onChange={(e) => setAuditActionFilter(e.target.value)}
                          className="h-10 rounded-xl border border-zinc-200/90 bg-white px-3.5 text-[13px] dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                        >
                          <option value="all">Semua Aktivitas</option>
                          <option value="gateway_updated">Gateway Diperbarui</option>
                          <option value="gateway_deleted">Gateway Dihapus</option>
                          <option value="batch_approved">Persetujuan Batch</option>
                          <option value="batch_revision">Revisi Batch</option>
                          <option value="cert_revised">Revisi Sertifikat</option>
                          <option value="cert_revoked">Pencabutan Sertifikat</option>
                          <option value="cert_restored">Pemulihan Sertifikat</option>
                          <option value="bulk_email_sent">Kirim Email Massal</option>
                          <option value="bulk_whatsapp_sent">Kirim WhatsApp Massal</option>
                          <option value="domain_verified">Verifikasi Domain</option>
                        </select>
                      </div>

                      {loadingAudit ? (
                        <div className="flex justify-center py-12">
                          <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                        </div>
                      ) : filteredAuditLogs.length === 0 ? (
                        <div className="py-12 text-center text-xs text-zinc-500">
                          {auditLogs.length === 0
                            ? 'Belum ada catatan aktivitas untuk ruang kerja ini.'
                            : 'Tidak ada catatan aktivitas yang sesuai dengan filter.'}
                        </div>
                      ) : (
                        <div className="mt-4 divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
                          {filteredAuditLogs.map((entry) => (
                            <div
                              key={entry.id}
                              className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                    {AUDIT_ACTION_LABELS[entry.action] || entry.action}
                                  </span>
                                  <span aria-hidden="true" className="text-zinc-400">
                                    ·
                                  </span>
                                  <span className="text-zinc-700 dark:text-zinc-300">
                                    {entry.targetLabel}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                  Oleh {entry.actorName}
                                  {entry.detail ? ` · ${entry.detail}` : ''}
                                </div>
                              </div>
                              <div className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                                {formatAuditTimestamp(entry.createdAt)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="studio-surface rounded-2xl p-6">
                  <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-50">
                    Tambahkan Domain Verifikasi Kustom
                  </h2>
                  <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                    Gunakan subdomain resmi seperti{' '}
                    <code className="font-mono text-zinc-800 dark:text-zinc-200">
                      sertifikat.instansi.ac.id
                    </code>{' '}
                    pada kode QR &amp; tautan Portal Klaim Anda.
                  </p>
                  <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                    {domainConfig.optionalNote} Target CNAME server saat ini:{' '}
                    <code className="font-mono text-zinc-800 dark:text-zinc-200">
                      {domainConfig.expectedCname}
                    </code>
                  </p>
                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={newHostname}
                      onChange={(e) => setNewHostname(e.target.value)}
                      placeholder="sertifikat.instansi.ac.id"
                      className="h-10 flex-1 rounded-xl border border-zinc-200/90 bg-white px-3.5 font-mono text-[13px] focus:border-indigo-500 focus:outline-none dark:border-zinc-700/80 dark:bg-[#0C0F14]"
                    />
                    <button
                      type="button"
                      disabled={addingDomain || !newHostname.trim()}
                      onClick={() => void handleAddDomain()}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{addingDomain ? 'Menambahkan...' : 'Tambah Domain'}</span>
                    </button>
                  </div>
                </div>

                {domains.length > 0 && (
                  <div className="space-y-5">
                    {domains.map((dom) => {
                      const httpsInfo = httpsStatusMap[dom.id];
                      return (
                        <div
                          key={dom.id}
                          className="studio-surface rounded-2xl p-6 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/85 pb-4 dark:border-zinc-800/80">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <ShieldCheck
                                className={`h-4 w-4 ${
                                  dom.dnsStatus === 'verified'
                                    ? 'text-emerald-600'
                                    : dom.dnsStatus === 'failed'
                                    ? 'text-red-500'
                                    : 'text-amber-500'
                                }`}
                              />
                              <span className="font-mono text-sm font-bold">{dom.hostname}</span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  dom.dnsStatus === 'verified'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : dom.dnsStatus === 'failed'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {dom.dnsStatus === 'verified'
                                  ? 'Terverifikasi'
                                  : dom.dnsStatus === 'failed'
                                  ? 'Belum Cocok'
                                  : 'Menunggu DNS'}
                              </span>
                              {httpsInfo && (
                                <span
                                  className={`text-[11px] ${
                                    httpsInfo.reachable
                                      ? 'font-medium text-emerald-600 dark:text-emerald-400'
                                      : 'text-zinc-500 dark:text-zinc-400'
                                  }`}
                                >
                                  ·{' '}
                                  {httpsInfo.reachable
                                    ? `HTTPS Aktif${httpsInfo.status ? ` (${httpsInfo.status})` : ''}`
                                    : 'HTTPS Belum Merespons'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busyId === dom.id}
                                onClick={() => void handleVerifyDomain(dom)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${busyId === dom.id ? 'animate-spin' : ''}`}
                                />
                                <span>Cek DNS &amp; HTTPS</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyId === dom.id}
                                onClick={() => void handleDeleteDomain(dom.id)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950">
                              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                                1. Record CNAME
                              </div>
                              <div className="mt-1 font-mono text-[11px] text-zinc-500">
                                Host:{' '}
                                <span className="text-zinc-900 dark:text-zinc-100">
                                  {dom.hostname}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] text-zinc-500">
                                <span>
                                  Target:{' '}
                                  <span className="text-zinc-900 dark:text-zinc-100">
                                    {domainConfig.expectedCname}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(domainConfig.expectedCname);
                                    toast('Target CNAME disalin.', 'success');
                                  }}
                                  className="text-indigo-600 hover:underline"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </div>

                            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950">
                              <div className="font-semibold text-zinc-700 dark:text-zinc-300">
                                2. Record TXT Verifikasi
                              </div>
                              <div className="mt-1 break-all font-mono text-[11px] text-zinc-500">
                                Host:{' '}
                                <span className="text-zinc-900 dark:text-zinc-100">
                                  _mycerticraft-verify.{dom.hostname}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-500">
                                <span className="break-all">
                                  Value:{' '}
                                  <span className="text-zinc-900 dark:text-zinc-100">
                                    {dom.txtToken}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard.writeText(dom.txtToken);
                                    toast('Token TXT disalin.', 'success');
                                  }}
                                  className="shrink-0 text-indigo-600 hover:underline"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {dom.lastCheckMessage && (
                            <p className="mt-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                              Status pengecekan terakhir: {dom.lastCheckMessage}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      <AppFooter onNavigate={onNavigate} />
    </div>
  );
}
