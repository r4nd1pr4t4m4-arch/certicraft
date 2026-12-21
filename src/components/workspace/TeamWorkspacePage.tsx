import { useCallback, useEffect, useState } from 'react';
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
} from 'lucide-react';
import { AppHeader } from '@/src/components/layout/AppHeader';
import { AppFooter } from '@/src/components/layout/AppFooter';
import { WhatsappGatewaySettings } from '@/src/components/integrations/WhatsappGatewaySettings';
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
  verifyCustomDomainDns,
} from '@/src/lib/cloud/v3-service';
import type {
  BatchApprovalRequestRecord,
  CustomDomainRecord,
  WorkspaceMemberRecord,
  WorkspaceRecord,
  WorkspaceRole,
} from '@/src/types/cloud';

interface TeamWorkspacePageProps {
  onNavigate: (path: string) => void;
}

type WorkspaceTab = 'members' | 'approvals' | 'domains' | 'whatsapp';

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Pemilik (Owner)',
  admin: 'Admin Tim',
  designer: 'Desainer Template',
  operator: 'Operator Data',
  approver: 'Penyetuju (Approver)',
};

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

  const loadAll = useCallback(async () => {
    if (!user || !isInstansi) return;
    setLoading(true);
    try {
      const [wsList, aprList, domList] = await Promise.all([
        listMyWorkspaces(user.uid, user.email),
        listWorkspaceApprovals(user.uid),
        listMyCustomDomains(user.uid),
      ]);
      setWorkspaces(wsList);
      setApprovals(aprList);
      setDomains(domList);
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

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isInstansi]);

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
      const res = await verifyCustomDomainDns(domain);
      setDomains((prev) => prev.map((d) => (d.id === res.domain.id ? res.domain : d)));
      toast(res.message, res.verified ? 'success' : 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memeriksa DNS.', 'error');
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

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F6F4] text-zinc-900 dark:bg-[#0D1015] dark:text-zinc-100">
      <AppHeader currentPath="/tim" onNavigate={onNavigate} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Ruang Kerja Tim Instansi &amp; Domain Verifikasi
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Kelola kolaborasi multi-operator, alur persetujuan (approval) sebelum terbit, serta
            domain verifikasi kustom milik instansi Anda.
          </p>
        </div>

        {!user ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
            <Users className="h-9 w-9 text-indigo-600" />
            <h2 className="mt-3 text-base font-semibold">Masuk untuk Mengakses Ruang Kerja Tim</h2>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <LogIn className="h-4 w-4" />
              <span>Masuk dengan Google</span>
            </button>
          </div>
        ) : !isInstansi ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-indigo-200 bg-white px-6 py-14 text-center dark:border-indigo-900/60 dark:bg-zinc-900">
            <Crown className="h-9 w-9 text-indigo-600 dark:text-indigo-400" />
            <h2 className="mt-3 text-lg font-bold">
              Ruang Kerja Tim &amp; Custom Domain Khusus Paket Instansi
            </h2>
            <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Upgrade ke paket Instansi / Percetakan untuk mengundang Desainer, Operator Data, dan
              Approver serta menggunakan subdomain verifikasi resmi instansi Anda sendiri.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/paket')}
              className="mt-5 h-10 rounded-lg bg-indigo-600 px-5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Upgrade ke Paket Instansi
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {/* Clean 3-Tab Switcher */}
            <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
              {(
                [
                  ['members', 'Anggota & Peran', Users],
                  [
                    'approvals',
                    `Persetujuan Batch${pendingApprovalsCount > 0 ? ` (${pendingApprovalsCount})` : ''}`,
                    CheckSquare,
                  ],
                  ['domains', `Domain Verifikasi (${domains.length})`, Globe],
                  ['whatsapp', 'Gateway WhatsApp', MessageSquare],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                    tab === key
                      ? 'bg-indigo-600 text-white'
                      : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex justify-center py-14">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
              </div>
            ) : tab === 'members' ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-5">
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                    <h2 className="text-sm font-semibold">Buat Ruang Kerja Baru</h2>
                    <div className="mt-3 space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={newWsName}
                        onChange={(e) => setNewWsName(e.target.value)}
                        placeholder="Nama divisi / lembaga (mis. Panitia Wisuda 2026)"
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <input
                        type="text"
                        value={newWsDesc}
                        onChange={(e) => setNewWsDesc(e.target.value)}
                        placeholder="Deskripsi singkat (opsional)"
                        className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        disabled={creatingWs || !newWsName.trim()}
                        onClick={() => void handleCreateWorkspace()}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{creatingWs ? 'Membuat...' : 'Buat Ruang Kerja'}</span>
                      </button>
                    </div>
                  </div>

                  {workspaces.length > 0 && (
                    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                      <div className="text-xs font-semibold text-zinc-500">Ruang Kerja Anda</div>
                      <div className="mt-2 space-y-1.5">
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
                  <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                    {!activeWs ? (
                      <div className="py-12 text-center text-xs text-zinc-500">
                        Buat ruang kerja pertama Anda di panel kiri untuk mulai mengundang tim.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="border-b border-zinc-200 pb-3 dark:border-zinc-800">
                          <h2 className="text-sm font-bold">{activeWs.name}</h2>
                          {activeWs.description && (
                            <p className="mt-0.5 text-xs text-zinc-500">{activeWs.description}</p>
                          )}
                        </div>

                        {activeWs.ownerUid === user.uid && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              type="email"
                              value={inviteEmail}
                              onChange={(e) => setInviteEmail(e.target.value)}
                              placeholder="Email anggota Google"
                              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs sm:col-span-4 dark:border-zinc-700 dark:bg-zinc-950"
                            />
                            <input
                              type="text"
                              value={inviteName}
                              onChange={(e) => setInviteName(e.target.value)}
                              placeholder="Nama (opsional)"
                              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950"
                            />
                            <select
                              value={inviteRole}
                              onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                              className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs sm:col-span-3 dark:border-zinc-700 dark:bg-zinc-950"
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
                              className="h-9 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:col-span-2"
                            >
                              {inviting ? '...' : 'Undang'}
                            </button>
                          </div>
                        )}

                        <div className="divide-y divide-zinc-200 text-xs dark:divide-zinc-800">
                          {members.map((m) => (
                            <div
                              key={m.id}
                              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                            >
                              <div>
                                <div className="font-semibold">
                                  {m.displayName || m.email}
                                </div>
                                <div className="font-mono text-[11px] text-zinc-500">
                                  {m.email} · {m.status === 'active' ? 'Aktif' : 'Diundang'}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {m.role === 'owner' ? (
                                  <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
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
                                      className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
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
                                      className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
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
              <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="text-sm font-semibold">Antrean Persetujuan Batch Sertifikat</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Operator dapat mengajukan pratinjau batch dari Editor → Tab 3 (Ekspor) → Terbitkan
                  ke Cloud → Ajukan Persetujuan Tim.
                </p>

                {approvals.length === 0 ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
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
                  <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                    Buat ruang kerja terlebih dahulu di tab Anggota &amp; Peran untuk mengatur
                    gateway WhatsApp tim.
                  </div>
                ) : (
                  <WhatsappGatewaySettings
                    scope="workspace"
                    scopeId={activeWs.id}
                    ownerUid={activeWs.ownerUid}
                    heading={`Gateway WhatsApp · ${activeWs.name}`}
                    description="Pemilik ruang kerja mengatur token sekali saja. Seluruh operator tim dapat mengirim sertifikat massal memakai gateway ini tanpa pernah melihat token asli."
                    canEdit={activeWs.ownerUid === user.uid}
                  />
                )}
              </div>
            ) : (
              <div className="space-y-5">
                <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                  <h2 className="text-sm font-semibold">Tambahkan Domain Verifikasi Kustom</h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Gunakan subdomain resmi seperti{' '}
                    <code className="font-mono">sertifikat.instansi.ac.id</code> pada kode QR &amp;
                    tautan Portal Klaim Anda.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={newHostname}
                      onChange={(e) => setNewHostname(e.target.value)}
                      placeholder="sertifikat.instansi.ac.id"
                      className="h-10 flex-1 rounded-lg border border-zinc-200 bg-white px-3 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <button
                      type="button"
                      disabled={addingDomain || !newHostname.trim()}
                      onClick={() => void handleAddDomain()}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{addingDomain ? 'Menambahkan...' : 'Tambah Domain'}</span>
                    </button>
                  </div>
                </div>

                {domains.length > 0 && (
                  <div className="space-y-4">
                    {domains.map((dom) => (
                      <div
                        key={dom.id}
                        className="rounded-xl border border-zinc-200 bg-white p-5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
                          <div className="flex items-center gap-2">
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
                              <span>Cek Verifikasi DNS</span>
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
                              Host: <span className="text-zinc-900 dark:text-zinc-100">{dom.hostname}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between font-mono text-[11px] text-zinc-500">
                              <span>
                                Target:{' '}
                                <span className="text-zinc-900 dark:text-zinc-100">
                                  cname.vercel-dns.com
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText('cname.vercel-dns.com');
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
                    ))}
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
