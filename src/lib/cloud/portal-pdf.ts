import type { IssuedCertificateRecord, PublicPortalRecord } from '@/src/types/cloud';
import type { TemplateRecord } from '@/src/types/template';
import { renderRecipientsBatch } from '@/src/lib/export/render-pipeline';
import { buildDuplexPdfBlob } from '@/src/lib/export/pdf-builder';
import { sanitizeFilename, triggerBlobDownload } from '@/src/lib/export/filename';

export async function downloadPublishedCertificatePdf(
  cert: IssuedCertificateRecord,
  portal: PublicPortalRecord | null
): Promise<void> {
  if (!portal?.templateSnapshot) {
    throw new Error('Snapshot desain tidak tersedia untuk unduhan PDF pada batch ini.');
  }

  const raw = portal.templateSnapshot as {
    template?: TemplateRecord;
    inlineAssets?: Record<string, { dataUrl?: string }>;
  };

  if (!raw.template) {
    throw new Error('Data desain sertifikat tidak lengkap.');
  }

  const extraAssetUrls: Record<string, string> = {};
  if (raw.inlineAssets) {
    for (const [assetId, info] of Object.entries(raw.inlineAssets)) {
      if (info?.dataUrl) {
        extraAssetUrls[assetId] = info.dataUrl;
      }
    }
  }

  const rendered = await renderRecipientsBatch(
    raw.template,
    [
      {
        rowIndex: 0,
        values: {
          ...(cert.publicValues ?? {}),
          kode_verifikasi: cert.code,
        },
      },
    ],
    300,
    undefined,
    extraAssetUrls
  );

  if (rendered.length === 0) {
    throw new Error('Gagal merender halaman sertifikat.');
  }

  const blob = await buildDuplexPdfBlob(raw.template.paper, rendered);
  const safeName = sanitizeFilename(`Sertifikat_${cert.recipientName}_${cert.code}`);
  triggerBlobDownload(blob, `${safeName}.pdf`);
}
