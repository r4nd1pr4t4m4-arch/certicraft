import { GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import { auth } from '@/src/firebase';

/**
 * Daftar izin (scopes) minimal Google Workspace Fase 3:
 * - spreadsheets.readonly : Membaca data sheet peserta dari Google Sheets (hanya-baca)
 * - drive.file            : Membuat folder & mengunggah PDF sertifikat yang dibuat aplikasi ke Google Drive
 * - gmail.send            : Mengirim email sertifikat berlampiran PDF atas izin pengguna (tanpa baca kotak masuk)
 */
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export type WorkspaceScope = (typeof WORKSPACE_SCOPES)[number];

export class WorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'WorkspaceAuthError';
    this.status = status;
  }
}

interface WorkspaceAuthSnapshot {
  accessToken: string | null;
  connectedEmail: string | null;
  connectedAt: number | null;
}

// Token hanya disimpan di memori sesi (RAM) — tidak pernah ditulis ke localStorage/sessionStorage.
let snapshot: WorkspaceAuthSnapshot = {
  accessToken: null,
  connectedEmail: null,
  connectedAt: null,
};

const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeWorkspaceAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWorkspaceAuthSnapshot(): WorkspaceAuthSnapshot {
  return snapshot;
}

export function getWorkspaceAccessToken(): string | null {
  return snapshot.accessToken;
}

export function hasWorkspaceAccessToken(): boolean {
  return Boolean(snapshot.accessToken);
}

export function clearWorkspaceAccessToken(): void {
  if (!snapshot.accessToken && !snapshot.connectedEmail) return;
  snapshot = {
    accessToken: null,
    connectedEmail: null,
    connectedAt: null,
  };
  notify();
}

function createWorkspaceProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'consent select_account',
  });
  return provider;
}

/**
 * Meminta persetujuan Google Workspace (Sheets, Drive, Gmail) via popup Firebase Auth
 * dan menyimpan access token sementara di memori sesi.
 */
export async function connectGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string;
}> {
  const provider = createWorkspaceProvider();
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;

  if (!accessToken) {
    throw new WorkspaceAuthError(
      'Token akses Google Workspace tidak diterima. Pastikan pop-up diizinkan dan coba lagi.',
      401
    );
  }

  snapshot = {
    accessToken,
    connectedEmail: result.user.email || null,
    connectedAt: Date.now(),
  };
  notify();

  return {
    user: result.user,
    accessToken,
  };
}
