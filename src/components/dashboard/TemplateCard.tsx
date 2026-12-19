import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Trash2,
  ArrowUpRight,
  RotateCw,
  CloudUpload,
  Cloud,
  Loader2,
  Globe,
  Lock,
} from 'lucide-react';
import type { TemplateRecord } from '@/src/types/template';
import { renderTemplateThumbnailBlob } from '@/src/lib/export/render-pipeline';
import { frameSvgToDataUrl } from '@/src/lib/frames/built-in-frames';
import { getActiveVariableKeys } from '@/src/lib/variables/parser';

interface TemplateCardProps {
  template: TemplateRecord;
  onOpen: (id: string) => void;
  onDuplicate: (id: string) => void;
  onExportPack: (id: string) => void;
  onDelete: (tpl: TemplateRecord) => void;
  onSyncCloud?: (tpl: TemplateRecord) => void;
  onPublishPublic?: (tpl: TemplateRecord) => void;
  isSyncedToCloud?: boolean;
  syncing?: boolean;
}

export function TemplateCard({
  template,
  onOpen,
  onDuplicate,
  onExportPack,
  onDelete,
  onSyncCloud,
  onPublishPublic,
  isSyncedToCloud,
  syncing,
}: TemplateCardProps) {
  const [previewPageIdx, setPreviewPageIdx] = useState<number>(0);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const hasTwoPages = template.pages.length >= 2;

  const safePageIdx = hasTwoPages ? Math.min(previewPageIdx, template.pages.length - 1) : 0;

  useEffect(() => {
    if (!hasTwoPages && previewPageIdx !== 0) {
      setPreviewPageIdx(0);
    }
  }, [hasTwoPages, previewPageIdx]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    renderTemplateThumbnailBlob(template, safePageIdx).then((blob) => {
      if (!active || !blob) return;
      createdUrl = URL.createObjectURL(blob);
      setThumbUrl(createdUrl);
    });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [template, safePageIdx]);

  const activePage = template.pages[safePageIdx] ?? template.pages[0];
  const fallbackFrameUrl =
    activePage?.background.type === 'frame'
      ? frameSvgToDataUrl(
          activePage.background.frameId,
          template.paper.logicalWidth,
          template.paper.logicalHeight,
          activePage.background.accentColor,
          activePage.background.bgColor
        )
      : null;

  const varCount = getActiveVariableKeys(template).size;
  const parsedUpdated = new Date(template.updatedAt);
  const updatedLabel = Number.isNaN(parsedUpdated.getTime())
    ? 'Baru saja'
    : new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(parsedUpdated);

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700">
      <div className="studio-canvas-bg relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-zinc-200 p-4 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => onOpen(template.id)}
          className="flex h-full w-full items-center justify-center focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <div
            className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded border border-black/10 bg-white shadow-sm transition-transform duration-200 group-hover:scale-[1.02]"
            style={{
              aspectRatio: `${template.paper.widthMm} / ${template.paper.heightMm}`,
              height: template.paper.orientation === 'portrait' ? '100%' : 'auto',
              width: template.paper.orientation === 'landscape' ? '92%' : 'auto',
            }}
          >
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={`Pratinjau ${template.name} Halaman ${previewPageIdx + 1}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            ) : fallbackFrameUrl ? (
              <img
                src={fallbackFrameUrl}
                alt={`Bingkai ${template.name}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-80"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-zinc-50 text-xs text-zinc-400">
                Memuat pratinjau...
              </div>
            )}
          </div>
        </button>

        {/* Quick Flip Page 1 / Page 2 for Duplex Templates */}
        {hasTwoPages && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPreviewPageIdx((p) => (p === 0 ? 1 : 0));
            }}
            title={previewPageIdx === 0 ? 'Intip Halaman 2 (Belakang)' : 'Kembali ke Halaman 1'}
            className="absolute right-2.5 bottom-2.5 inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200/90 bg-white/95 px-2 text-[11px] font-semibold text-zinc-700 shadow-sm backdrop-blur transition-colors hover:border-indigo-500 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200"
          >
            <RotateCw className="h-3 w-3" />
            <span>{previewPageIdx === 0 ? 'Hal. 1 → 2' : 'Hal. 2 → 1'}</span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <button
            type="button"
            onClick={() => onOpen(template.id)}
            className="group/title flex w-full items-start justify-between gap-2 text-left"
          >
            <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-zinc-900 group-hover/title:text-indigo-600 dark:text-zinc-100 dark:group-hover/title:text-indigo-400">
              {template.name}
            </h3>
            <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover/title:translate-x-0.5 group-hover/title:-translate-y-0.5 group-hover/title:text-indigo-600 dark:group-hover/title:text-indigo-400" />
          </button>

          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            <span>{template.pages.length} Halaman</span>
            <span aria-hidden="true">·</span>
            <span>
              {template.paper.preset.toUpperCase()} ({template.paper.widthMm}×{template.paper.heightMm} mm)
            </span>
            <span aria-hidden="true">·</span>
            <span>{varCount} Variabel</span>
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 dark:border-zinc-800/80">
          <span className="text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
            Diubah {updatedLabel}
          </span>

          <div className="flex items-center gap-1">
            {onPublishPublic && (
              <button
                type="button"
                onClick={() => onPublishPublic(template)}
                title={
                  template.isRemixLocked
                    ? 'Salinan Galeri Publik (Proteksi Remix: tidak dapat dipublikasikan ulang)'
                    : 'Bagikan ke Galeri Template Publik & Raih Komisi'
                }
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  template.isRemixLocked
                    ? 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30'
                    : 'text-zinc-500 hover:bg-emerald-50 hover:text-emerald-600 dark:text-zinc-400 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400'
                }`}
              >
                {template.isRemixLocked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {onSyncCloud && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => onSyncCloud(template)}
                title={
                  isSyncedToCloud
                    ? 'Perbarui Salinan di Cloud myCertiCraft'
                    : 'Sinkronkan ke Cloud myCertiCraft'
                }
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors disabled:opacity-50 ${
                  isSyncedToCloud
                    ? 'text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-indigo-600 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-indigo-400'
                }`}
              >
                {syncing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isSyncedToCloud ? (
                  <Cloud className="h-3.5 w-3.5" />
                ) : (
                  <CloudUpload className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onDuplicate(template.id)}
              title="Duplikat Template"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onExportPack(template.id)}
              title="Ekspor .certpack"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(template)}
              title="Hapus Template"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
