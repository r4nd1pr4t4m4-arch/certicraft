import type { ParsedWorkbookInfo } from '@/src/lib/excel/parser';
import {
  clearWorkspaceAccessToken,
  WorkspaceAuthError,
} from '@/src/lib/workspace/google-workspace-auth';

async function assertGoogleApiOk(res: Response, contextLabel: string): Promise<void> {
  if (res.ok) return;

  let detail = '';
  try {
    const body = (await res.json()) as {
      error?: { message?: string; status?: string };
    };
    detail = body.error?.message || '';
  } catch {
    // ignore non-json error body
  }

  if (res.status === 401) {
    clearWorkspaceAccessToken();
    throw new WorkspaceAuthError(
      `Sesi akses Google Workspace telah berakhir (${contextLabel}). Silakan hubungkan kembali akun Google Anda.`,
      401
    );
  }

  if (res.status === 403) {
    const lower = detail.toLowerCase();
    if (
      lower.includes('insufficient') ||
      lower.includes('scope') ||
      lower.includes('permission')
    ) {
      throw new WorkspaceAuthError(
        `Izin Google Workspace belum lengkap untuk ${contextLabel}. Hubungkan ulang akun Google dan centang seluruh izin yang diminta.`,
        403
      );
    }
    throw new Error(
      detail
        ? `Akses ditolak (${contextLabel}): ${detail}`
        : `Akses ditolak (${contextLabel}). Pastikan akun Google Anda memiliki izin ke file tersebut.`
    );
  }

  if (res.status === 404) {
    throw new Error(
      `Data tidak ditemukan (${contextLabel}). Periksa kembali tautan atau ID yang dimasukkan.`
    );
  }

  throw new Error(detail || `Gagal menghubungi ${contextLabel} (HTTP ${res.status}).`);
}

// ============================================================================
// 1. GOOGLE SHEETS API (Read-Only Direct Import)
// ============================================================================

export function parseSpreadsheetId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Match full Google Sheets URL: https://docs.google.com/spreadsheets/d/<ID>/...
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,})/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  // Match raw spreadsheet ID directly
  if (/^[a-zA-Z0-9-_]{15,120}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export interface GoogleSpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
}

export async function fetchGoogleSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<GoogleSpreadsheetMeta> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets.properties.title`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  await assertGoogleApiOk(res, 'Google Sheets');

  const data = (await res.json()) as {
    spreadsheetId?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const sheetNames = (data.sheets ?? [])
    .map((s) => s.properties?.title?.trim() || '')
    .filter(Boolean);

  if (sheetNames.length === 0) {
    throw new Error('Spreadsheet ini tidak memiliki tab sheet yang dapat dibaca.');
  }

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Google Spreadsheet',
    sheetNames,
  };
}

function escapeA1SheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export async function fetchGoogleSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const range = encodeURIComponent(escapeA1SheetTitle(sheetTitle));
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}?valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  await assertGoogleApiOk(res, `Google Sheets (${sheetTitle})`);

  const data = (await res.json()) as {
    values?: unknown[][];
  };

  return (data.values ?? []).map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell).trim())) : []
  );
}

/**
 * Memuat tab terpilih dari Google Sheets ke format ParsedWorkbookInfo agar langsung
 * kompatibel dengan Sheet Picker, Header Row Picker, dan Column Mapper bawaan.
 */
export async function loadGoogleSheetTabAsWorkbook(
  accessToken: string,
  meta: GoogleSpreadsheetMeta,
  selectedTab: string
): Promise<ParsedWorkbookInfo> {
  const matrix = await fetchGoogleSheetValues(accessToken, meta.spreadsheetId, selectedTab);
  if (matrix.length === 0) {
    throw new Error(`Tab "${selectedTab}" kosong dan belum memiliki baris data.`);
  }
  return {
    fileName: `${meta.title} — ${selectedTab}`,
    sheetNames: [selectedTab],
    sheets: {
      [selectedTab]: matrix,
    },
  };
}

// ============================================================================
// 2. GOOGLE DRIVE API (Archive Folder + Upload PDF + Shareable WhatsApp Links)
// ============================================================================

export interface DriveFolderResult {
  id: string;
  name: string;
  webViewLink: string;
}

export interface DriveUploadedFileResult {
  id: string;
  name: string;
  webViewLink: string;
  webContentLink?: string;
  shareable: boolean;
}

export async function createDriveFolder(
  accessToken: string,
  folderName: string
): Promise<DriveFolderResult> {
  const safeName = folderName.trim().slice(0, 120) || 'Arsip Sertifikat myCertiCraft';
  const res = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  await assertGoogleApiOk(res, 'Google Drive (Buat Folder)');
  const data = (await res.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };
  const fallbackLink = `https://drive.google.com/drive/folders/${encodeURIComponent(data.id)}`;
  const safeLink =
    typeof data.webViewLink === 'string' && /^https:\/\//i.test(data.webViewLink)
      ? data.webViewLink
      : fallbackLink;
  return {
    id: data.id,
    name: data.name,
    webViewLink: safeLink,
  };
}

export async function uploadPdfToDriveFolder(params: {
  accessToken: string;
  folderId: string;
  filename: string;
  pdfBlob: Blob;
  makeAnyoneReader: boolean;
}): Promise<DriveUploadedFileResult> {
  const { accessToken, folderId, filename, pdfBlob, makeAnyoneReader } = params;

  const boundary = `mycerticraft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name: filename,
    mimeType: 'application/pdf',
    parents: [folderId],
  };

  const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
  const headerPart = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`
  );
  const footerPart = new TextEncoder().encode(`\r\n--${boundary}--`);

  const multipartBody = new Uint8Array(headerPart.length + pdfBytes.length + footerPart.length);
  multipartBody.set(headerPart, 0);
  multipartBody.set(pdfBytes, headerPart.length);
  multipartBody.set(footerPart, headerPart.length + pdfBytes.length);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,webContentLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  await assertGoogleApiOk(uploadRes, `Google Drive (Unggah ${filename})`);

  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
    webContentLink?: string;
  };

  let shareable = false;
  if (makeAnyoneReader) {
    const permRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          role: 'reader',
          type: 'anyone',
        }),
      }
    );
    if (permRes.ok) {
      shareable = true;
    } else if (permRes.status === 401) {
      await assertGoogleApiOk(permRes, 'Google Drive (Izin Tautan)');
    }
  }

  const fallbackFileLink = `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`;
  const safeFileLink =
    typeof uploaded.webViewLink === 'string' && /^https:\/\//i.test(uploaded.webViewLink)
      ? uploaded.webViewLink
      : fallbackFileLink;

  return {
    id: uploaded.id,
    name: uploaded.name,
    webViewLink: safeFileLink,
    webContentLink: uploaded.webContentLink,
    shareable,
  };
}

export interface DriveDocxConversionResult {
  pdfBlob: Blob;
  pdfFileName: string;
  driveTempFileId: string;
  driveTempFileName: string;
}

const DOCX_TEMP_FOLDER_NAME = 'Konversi DOCX — myCertiCraft';
let cachedDocxFolderId: string | null = null;

async function getOrCreateDocxConversionFolder(
  accessToken: string,
  signal?: AbortSignal
): Promise<string> {
  if (cachedDocxFolderId) {
    // Verify cached folder still exists and is not trashed
    const checkRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        cachedDocxFolderId
      )}?fields=id,trashed`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      }
    );
    if (checkRes.ok) {
      const info = (await checkRes.json()) as { id?: string; trashed?: boolean };
      if (info.id && !info.trashed) {
        return info.id;
      }
    } else if (checkRes.status === 401) {
      await assertGoogleApiOk(checkRes, 'Google Drive (Cek Folder Konversi)');
    }
    cachedDocxFolderId = null;
  }

  const query = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${DOCX_TEMP_FOLDER_NAME.replace(
      /'/g,
      "\\'"
    )}' and trashed=false`
  );
  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    }
  );
  await assertGoogleApiOk(listRes, 'Google Drive (Cari Folder Konversi)');
  const listData = (await listRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };

  if (listData.files?.[0]?.id) {
    cachedDocxFolderId = listData.files[0].id;
    return cachedDocxFolderId;
  }

  const created = await createDriveFolder(accessToken, DOCX_TEMP_FOLDER_NAME);
  cachedDocxFolderId = created.id;
  return created.id;
}

/**
 * Mengonversi file .DOCX atau .PPTX ke .PDF secara otomatis melalui Google Drive API (izin minimal drive.file):
 * 1. Mengunggah DOCX -> Google Docs atau PPTX -> Google Slides di folder aplikasi
 * 2. Mengekspor dokumen tersebut menjadi PDF presisi siap pindai & siap cetak
 * File sementara dicatat ID-nya agar dapat dibersihkan pengguna dengan konfirmasi eksplisit.
 */
export async function convertOfficeFileToPdfViaGoogleDrive(params: {
  accessToken: string;
  file: File;
  kind: 'docx' | 'pptx';
  signal?: AbortSignal;
  onStage?: (stage: string) => void;
}): Promise<DriveDocxConversionResult> {
  const { accessToken, file, kind, signal, onStage } = params;
  const labelUpper = kind.toUpperCase();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      `Perangkat sedang offline. Konversi ${labelUpper} ke PDF memerlukan koneksi internet ke Google Drive. Silakan unggah file dalam format .PDF.`
    );
  }

  onStage?.('Menyiapkan folder konversi Google Drive...');
  const folderId = await getOrCreateDocxConversionFolder(accessToken, signal);

  const extRegex = kind === 'pptx' ? /\.pptx$/i : /\.docx$/i;
  const baseName = file.name.replace(extRegex, '').trim() || 'Dokumen';
  const tempDocName = `[Temp] ${baseName}`.slice(0, 140);
  const pdfFileName = `${baseName}.pdf`;

  const targetGoogleMime =
    kind === 'pptx'
      ? 'application/vnd.google-apps.presentation'
      : 'application/vnd.google-apps.document';
  const sourceUploadMime =
    kind === 'pptx'
      ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  onStage?.(`Mengunggah "${file.name}" (${labelUpper}) ke Google Drive untuk konversi...`);

  const boundary = `mc_${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name: tempDocName,
    mimeType: targetGoogleMime,
    parents: [folderId],
  };

  const fileBytes = new Uint8Array(await file.arrayBuffer());
  const headerPart = new TextEncoder().encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: ${sourceUploadMime}\r\n\r\n`
  );
  const footerPart = new TextEncoder().encode(`\r\n--${boundary}--`);

  const multipartBody = new Uint8Array(
    headerPart.length + fileBytes.length + footerPart.length
  );
  multipartBody.set(headerPart, 0);
  multipartBody.set(fileBytes, headerPart.length);
  multipartBody.set(footerPart, headerPart.length + fileBytes.length);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
      signal,
    }
  );
  await assertGoogleApiOk(uploadRes, `Google Drive (Konversi ${file.name})`);

  const uploaded = (await uploadRes.json()) as { id: string; name?: string };
  if (!uploaded?.id) {
    throw new Error('Google Drive tidak mengembalikan ID file hasil konversi.');
  }

  onStage?.(`Mengekspor "${pdfFileName}" dari Google Drive...`);
  const exportRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      uploaded.id
    )}/export?mimeType=application/pdf`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal,
    }
  );
  await assertGoogleApiOk(exportRes, `Google Drive (Ekspor PDF ${file.name})`);

  const pdfBlob = await exportRes.blob();
  if (!pdfBlob || pdfBlob.size === 0) {
    throw new Error(
      `Hasil ekspor PDF untuk "${file.name}" kosong. Pastikan dokumen ${labelUpper} valid lalu coba lagi atau unggah file .PDF.`
    );
  }

  return {
    pdfBlob,
    pdfFileName,
    driveTempFileId: uploaded.id,
    driveTempFileName: uploaded.name || tempDocName,
  };
}

/**
 * Menghapus file sementara hasil konversi DOCX dari Google Drive.
 * WAJIB hanya dipanggil setelah pengguna menyetujui dialog konfirmasi eksplisit di UI.
 */
export async function deleteDriveTempFiles(
  accessToken: string,
  fileIds: string[]
): Promise<{ deletedIds: string[]; failedIds: string[] }> {
  const deletedIds: string[] = [];
  const failedIds: string[] = [];

  for (const id of fileIds) {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (res.ok || res.status === 404) {
      deletedIds.push(id);
    } else if (res.status === 401) {
      await assertGoogleApiOk(res, 'Google Drive (Hapus File Sementara)');
    } else {
      failedIds.push(id);
    }
  }

  return { deletedIds, failedIds };
}

export function normalizeIndonesianWhatsAppNumber(rawPhone?: string): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`;
  }
  return digits.length >= 9 && digits.length <= 15 ? digits : '';
}

export function buildWhatsAppShareHref(message: string, rawPhone?: string): string {
  const encodedText = encodeURIComponent(message);
  const phone = normalizeIndonesianWhatsAppNumber(rawPhone);
  return phone
    ? `https://wa.me/${phone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export function buildDriveLinksCsv(
  rows: Array<{
    index: number;
    recipientName: string;
    filename: string;
    phone?: string;
    driveLink: string;
    whatsappMessage: string;
  }>
): string {
  const esc = (val: string) => {
    const safeVal = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
    return `"${safeVal.replace(/"/g, '""')}"`;
  };
  const header = ['No', 'Nama Peserta', 'File PDF', 'No WhatsApp', 'Tautan Google Drive', 'Pesan Siap WhatsApp'];
  const lines = [header.map(esc).join(',')];
  for (const r of rows) {
    lines.push(
      [
        String(r.index),
        r.recipientName,
        r.filename,
        r.phone || '',
        r.driveLink,
        r.whatsappMessage,
      ]
        .map(esc)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

// ============================================================================
// 3. GMAIL API (Bulk Send PDF Certificate Attachments — Instansi Only)
// ============================================================================

export function isValidEmailAddress(email: string): boolean {
  const clean = email.trim();
  if (!clean || clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function utf8ToBase64(str: string): string {
  return uint8ToBase64(new TextEncoder().encode(str));
}

function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function wrapBase64Lines(b64: string, width = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) {
    lines.push(b64.slice(i, i + width));
  }
  return lines.join('\r\n');
}

function sanitizeHeaderValue(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function buildRawMimeEmailWithPdf(params: {
  to: string;
  subject: string;
  bodyText: string;
  pdfFilename: string;
  pdfBytes: Uint8Array;
}): string {
  const boundary = `mc_mime_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanTo = sanitizeHeaderValue(params.to);
  const cleanSubject = sanitizeHeaderValue(params.subject);
  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(cleanSubject)}?=`;
  const safeFilename = sanitizeHeaderValue(params.pdfFilename).replace(/"/g, '');
  const encodedBody = wrapBase64Lines(utf8ToBase64(params.bodyText));
  const encodedPdf = wrapBase64Lines(uint8ToBase64(params.pdfBytes));

  const mime = [
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodedBody,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    '',
    encodedPdf,
    '',
    `--${boundary}--`,
  ].join('\r\n');

  return toBase64Url(utf8ToBase64(mime));
}

export async function sendGmailWithPdfAttachment(params: {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  pdfFilename: string;
  pdfBlob: Blob;
}): Promise<{ id: string; threadId?: string }> {
  const pdfBytes = new Uint8Array(await params.pdfBlob.arrayBuffer());
  const raw = buildRawMimeEmailWithPdf({
    to: params.to,
    subject: params.subject,
    bodyText: params.bodyText,
    pdfFilename: params.pdfFilename,
    pdfBytes,
  });

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  await assertGoogleApiOk(res, `Gmail (${params.to})`);
  const data = (await res.json()) as { id: string; threadId?: string };
  return data;
}
