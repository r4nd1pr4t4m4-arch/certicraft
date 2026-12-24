import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Type,
  Image as ImageIcon,
  UserSquare2,
  QrCode,
  Table2,
  Minus,
  Square,
  Circle,
  Layers,
  Frame,
  Upload,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  Trash2,
  ALargeSmall,
  FileText,
  PenTool,
  Palette,
  Search,
  X,
} from 'lucide-react';
import type {
  AssetRecord,
  CanvasElement,
  PaperOrientation,
  PaperPreset,
  ShapeElement,
  TextElement,
} from '@/src/types/template';
import type { BrandKitAsset, BrandKitRecord, CustomBackgroundRecord } from '@/src/types/cloud';
import { useEditorStore } from '@/src/store/useEditorStore';
import { useAccountStore } from '@/src/store/useAccountStore';
import { useUiStore } from '@/src/store/useThemeStore';
import {
  BUILT_IN_FRAMES,
  FRAME_CATEGORIES,
  frameSvgToDataUrl,
  type FrameCategory,
} from '@/src/lib/frames/built-in-frames';
import {
  ORNAMENT_CATEGORIES,
  VECTOR_ORNAMENTS,
  ornamentSvgToDataUrl,
  type OrnamentCategory,
} from '@/src/lib/frames/ornaments';
import { createPaperConfig } from '@/src/lib/canvas/coordinate-math';
import {
  inspectUploadedPdf,
  optimizeUploadedImage,
  rasterizePdfPage,
  type PdfInspectionResult,
} from '@/src/lib/canvas/image-optimizer';
import { dataUrlToBlob } from '@/src/lib/canvas/signature-clean';
import { loadGoogleFontOnDemand } from '@/src/lib/fonts/curated-fonts';
import { fetchMyBrandKit, isSafeBrandAssetDataUrl } from '@/src/lib/cloud/v3-service';
import {
  deleteCustomBackground,
  isSafeCustomBackgroundDataUrl,
  listCustomBackgrounds,
  renameCustomBackground,
  saveCustomBackgroundToCloud,
} from '@/src/lib/cloud/custom-backgrounds-service';
import { storageRepo } from '@/src/lib/storage';
import { createId } from '@/src/lib/utils/id';
import { Modal } from '@/src/components/ui/Modal';
import { SignatureStampModal } from './SignatureStampModal';
import { CustomBackgroundsSection } from './CustomBackgroundsSection';

interface LeftToolPanelProps {
  onOpenFontManager: () => void;
  defaultSubTab?: 'elements' | 'background' | 'layers';
  onActionDone?: () => void;
}

const MAX_STATIC_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_BACKGROUND_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_BACKGROUND_PDF_BYTES = 30 * 1024 * 1024; // 30 MB

export function LeftToolPanel({
  onOpenFontManager,
  defaultSubTab = 'elements',
  onActionDone,
}: LeftToolPanelProps) {
  const template = useEditorStore((s) => s.template);
  const activePageIndex = useEditorStore((s) => s.activePageIndex);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const addElement = useEditorStore((s) => s.addElement);
  const updateElement = useEditorStore((s) => s.updateElement);
  const deleteElements = useEditorStore((s) => s.deleteElements);
  const reorderElement = useEditorStore((s) => s.reorderElement);
  const updatePaper = useEditorStore((s) => s.updatePaper);
  const updatePageBackground = useEditorStore((s) => s.updatePageBackground);
  const applyDuplexBackgrounds = useEditorStore((s) => s.applyDuplexBackgrounds);
  const setRichTextSheetElementId = useEditorStore((s) => s.setRichTextSheetElementId);

  const user = useAccountStore((s) => s.user);
  const authReady = useAccountStore((s) => s.authReady);
  const subscription = useAccountStore((s) => s.subscription);
  const pricing = useAccountStore((s) => s.pricing);
  const getEffectiveTier = useAccountStore((s) => s.getEffectiveTier);
  const getCloudUsageBytes = useAccountStore((s) => s.getCloudUsageBytes);
  const refreshAccount = useAccountStore((s) => s.refreshAccount);
  const toast = useUiStore((s) => s.toast);

  const [subTab, setSubTab] = useState<'elements' | 'background' | 'layers'>(defaultSubTab);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [uploadingStatic, setUploadingStatic] = useState(false);
  const [saveBgToCloud, setSaveBgToCloud] = useState(true);
  const [customBackgrounds, setCustomBackgrounds] = useState<CustomBackgroundRecord[]>([]);
  const [applyingCustomBgId, setApplyingCustomBgId] = useState<string | null>(null);
  const [pdfModal, setPdfModal] = useState<PdfInspectionResult | null>(null);
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [brandKit, setBrandKit] = useState<BrandKitRecord | null>(null);
  const [brandKitRefreshKey, setBrandKitRefreshKey] = useState(0);
  const [customMmW, setCustomMmW] = useState(template?.paper.widthMm ?? 297);
  const [customMmH, setCustomMmH] = useState(template?.paper.heightMm ?? 210);
  const [ornamentCategory, setOrnamentCategory] = useState<'all' | OrnamentCategory>('all');
  const [ornamentQuery, setOrnamentQuery] = useState('');
  const [frameCategory, setFrameCategory] = useState<'all' | FrameCategory>('all');
  const [frameQuery, setFrameQuery] = useState('');

  useEffect(() => {
    setSubTab(defaultSubTab);
  }, [defaultSubTab]);

  const filteredOrnaments = useMemo(() => {
    const q = ornamentQuery.trim().toLowerCase();
    return VECTOR_ORNAMENTS.filter((orn) => {
      if (ornamentCategory !== 'all' && orn.category !== ornamentCategory) return false;
      if (!q) return true;
      return (
        orn.name.toLowerCase().includes(q) ||
        orn.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [ornamentCategory, ornamentQuery]);

  const filteredFrames = useMemo(() => {
    const q = frameQuery.trim().toLowerCase();
    return BUILT_IN_FRAMES.filter((frame) => {
      if (frameCategory !== 'all' && frame.category !== frameCategory) return false;
      if (!q) return true;
      return (
        frame.name.toLowerCase().includes(q) ||
        frame.description.toLowerCase().includes(q) ||
        frame.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [frameCategory, frameQuery]);

  const tier = getEffectiveTier();
  const hasBrandKitAccess = Boolean(authReady && user && (tier === 'pro' || tier === 'institution'));
  const canWriteCloudBg = Boolean(authReady && user && user.emailVerified);

  useEffect(() => {
    if (!hasBrandKitAccess || !user) {
      setBrandKit(null);
      return;
    }
    let active = true;
    fetchMyBrandKit(user.uid)
      .then((kit) => {
        if (active) setBrandKit(kit);
      })
      .catch(() => {
        if (active) setBrandKit(null);
      });
    return () => {
      active = false;
    };
  }, [hasBrandKitAccess, user, brandKitRefreshKey]);

  const currentUid = authReady ? (user?.uid ?? null) : null;
  useEffect(() => {
    if (!currentUid) {
      setCustomBackgrounds([]);
      return;
    }
    let active = true;
    listCustomBackgrounds(currentUid)
      .then((list) => {
        if (active) setCustomBackgrounds(list);
      })
      .catch(() => {
        if (active) setCustomBackgrounds([]);
      });
    return () => {
      active = false;
    };
  }, [currentUid]);

  useEffect(() => {
    if (template) {
      setCustomMmW(template.paper.widthMm);
      setCustomMmH(template.paper.heightMm);
    }
  }, [template?.paper.widthMm, template?.paper.heightMm]);

  const bgInputRef = useRef<HTMLInputElement>(null);
  const staticImgInputRef = useRef<HTMLInputElement>(null);

  if (!template) return null;
  const page = template.pages[activePageIndex];
  if (!page) return null;

  const cx = Math.round(template.paper.logicalWidth / 2);
  const cy = Math.round(template.paper.logicalHeight / 2);

  const addText = () => {
    const el: CanvasElement = {
      id: createId(),
      name: 'Teks Baru',
      type: 'text',
      x: Math.max(40, cx - 260),
      y: Math.max(40, cy - 32),
      width: 520,
      height: 64,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      fontFamily: 'Plus Jakarta Sans',
      textAlign: 'center',
      lineHeight: 1.3,
      letterSpacing: 0,
      overflow: 'shrink',
      minFontSizePt: 6,
      runs: [{ text: 'Teks {{variabel}} Baru', color: '#0F172A', fontSize: 28 }],
    };
    addElement(el);
    onActionDone?.();
    setRichTextSheetElementId(el.id);
  };

  const addDynamicPhoto = () => {
    addElement({
      id: createId(),
      name: 'Pas Foto 3×4',
      type: 'image',
      mode: 'dynamic',
      assetId: null,
      variableKey: 'foto_peserta',
      frameShape: '3x4',
      emptyBehavior: 'outline',
      borderColor: '#334155',
      borderWidth: 2,
      x: Math.max(40, cx - 75),
      y: Math.max(40, cy - 100),
      width: 150,
      height: 200,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const handleUploadStaticImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingStatic) return;
    if (file.size > MAX_STATIC_IMAGE_BYTES) {
      toast('Ukuran file gambar terlalu besar (maksimal 25 MB).', 'error');
      return;
    }
    setUploadingStatic(true);
    try {
      const opt = await optimizeUploadedImage(file, 2000);
      const assetId = createId();
      const asset: AssetRecord = {
        id: assetId,
        templateId: template.id,
        kind: 'image',
        mimeType: opt.mimeType,
        width: opt.width,
        height: opt.height,
        blob: opt.blob,
        sizeBytes: opt.blob.size,
        createdAt: new Date().toISOString(),
      };
      await storageRepo.saveAsset(asset);
      const ratio = opt.width / Math.max(1, opt.height);
      const w = Math.min(260, Math.round(template.paper.logicalWidth * 0.25));
      const h = Math.round(w / ratio);
      addElement({
        id: createId(),
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Gambar Statis',
        type: 'image',
        mode: 'static',
        assetId,
        frameShape: 'free',
        emptyBehavior: 'outline',
        borderColor: '#334155',
        borderWidth: 0,
        x: Math.max(40, cx - Math.round(w / 2)),
        y: Math.max(40, cy - Math.round(h / 2)),
        width: w,
        height: h,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
      });
      toast('Gambar statis berhasil ditambahkan.', 'success');
      onActionDone?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memuat gambar', 'error');
    } finally {
      setUploadingStatic(false);
    }
  };

  const handleInsertSignaturePng = async (
    blob: Blob,
    width: number,
    height: number,
    label: string
  ) => {
    const assetId = createId();
    await storageRepo.saveAsset({
      id: assetId,
      templateId: template.id,
      kind: 'image',
      mimeType: 'image/png',
      width,
      height,
      blob,
      sizeBytes: blob.size,
      createdAt: new Date().toISOString(),
    });
    const ratio = width / Math.max(1, height);
    const w = Math.min(220, Math.round(template.paper.logicalWidth * 0.22));
    const h = Math.max(24, Math.round(w / ratio));
    addElement({
      id: createId(),
      name: label,
      type: 'image',
      mode: 'static',
      assetId,
      frameShape: 'free',
      emptyBehavior: 'outline',
      borderColor: '#334155',
      borderWidth: 0,
      x: Math.max(40, cx - Math.round(w / 2)),
      y: Math.max(40, cy - Math.round(h / 2)),
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    toast(`${label} transparan berhasil dipasang ke kanvas.`, 'success');
    onActionDone?.();
  };

  const addQr = () => {
    addElement({
      id: createId(),
      name: 'QR Verifikasi',
      type: 'qr',
      content: 'https://verifikasi.certicraft.id/?id={{nomor_sertifikat}}',
      fgColor: '#0F172A',
      bgColor: '#FFFFFF',
      x: Math.max(40, cx - 60),
      y: Math.max(40, cy - 60),
      width: 120,
      height: 120,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const addTable = () => {
    addElement({
      id: createId(),
      name: 'Tabel Kompetensi',
      type: 'table',
      rows: 4,
      cols: 3,
      colWidths: [0.15, 0.6, 0.25],
      hasHeader: true,
      headerBg: '#1E293B',
      headerTextColor: '#FFFFFF',
      bodyBg: '#FFFFFF',
      textColor: '#1E293B',
      borderColor: '#CBD5E1',
      borderWidth: 1.5,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 16,
      textAlign: 'left',
      cellOverflow: 'shrink',
      cells: [
        ['No', 'Materi / Unit Kompetensi', 'Nilai'],
        ['1', 'Materi Dasar', '{{nilai_1}}'],
        ['2', 'Praktik Lapangan', '{{nilai_2}}'],
        ['3', 'Evaluasi Akhir', '{{nilai_3}}'],
      ],
      x: Math.max(40, cx - 360),
      y: Math.max(40, cy - 130),
      width: 720,
      height: 260,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const addTranscriptTable = () => {
    addElement({
      id: createId(),
      name: 'Tabel Transkrip / JP',
      type: 'table',
      rows: 4,
      cols: 3,
      colWidths: [0.58, 0.2, 0.22],
      hasHeader: true,
      dynamicMode: 'transcript',
      dataKey: 'transkrip',
      showTotalRow: true,
      totalLabel: 'Total JP',
      totalColIndex: 1,
      headerBg: '#1E293B',
      headerTextColor: '#FFFFFF',
      bodyBg: '#FFFFFF',
      textColor: '#1E293B',
      borderColor: '#CBD5E1',
      borderWidth: 1.5,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 15,
      textAlign: 'left',
      cellOverflow: 'shrink',
      cells: [
        ['Materi / Kompetensi', 'JP', 'Nilai'],
        ['Pengantar & Dasar Materi', '2', 'A'],
        ['Praktik Terbimbing', '4', 'A'],
        ['Studi Kasus & Evaluasi', '2', 'B+'],
      ],
      x: Math.max(40, cx - 360),
      y: Math.max(40, cy - 150),
      width: 720,
      height: 300,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const addShape = (shapeType: 'line' | 'rect' | 'circle') => {
    addElement({
      id: createId(),
      name: shapeType === 'line' ? 'Garis Pembatas' : shapeType === 'rect' ? 'Persegi' : 'Lingkaran',
      type: 'shape',
      shapeType,
      fill: shapeType === 'line' ? '#334155' : '#EEF2FF',
      stroke: '#334155',
      strokeWidth: shapeType === 'line' ? 2 : 1.5,
      borderRadius: shapeType === 'rect' ? 8 : 0,
      x: Math.max(40, cx - (shapeType === 'line' ? 140 : 70)),
      y: Math.max(40, cy - (shapeType === 'line' ? 2 : 50)),
      width: shapeType === 'line' ? 280 : 140,
      height: shapeType === 'line' ? 4 : shapeType === 'circle' ? 140 : 100,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const addOrnament = (ornamentId: string) => {
    const def = VECTOR_ORNAMENTS.find((o) => o.id === ornamentId);
    if (!def) return;
    const inheritedColor =
      page.background.type === 'frame' ? page.background.accentColor : def.defaultColor;
    addElement({
      id: createId(),
      name: def.name,
      type: 'shape',
      shapeType: 'ornament',
      ornamentId: def.id,
      fill: inheritedColor,
      stroke: inheritedColor,
      strokeWidth: 0,
      borderRadius: 0,
      x: Math.max(40, cx - Math.round(def.defaultWidth / 2)),
      y: Math.max(40, cy - Math.round(def.defaultHeight / 2)),
      width: def.defaultWidth,
      height: def.defaultHeight,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
    });
    onActionDone?.();
  };

  const handleUploadBackground = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingBg) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf && file.size > MAX_BACKGROUND_PDF_BYTES) {
      toast('Ukuran file PDF terlalu besar (maksimal 30 MB).', 'error');
      return;
    }
    if (!isPdf && file.size > MAX_BACKGROUND_IMAGE_BYTES) {
      toast('Ukuran gambar background terlalu besar (maksimal 25 MB).', 'error');
      return;
    }

    setUploadingBg(true);
    try {
      if (isPdf) {
        const info = await inspectUploadedPdf(file);
        if (info.numPages === 1) {
          await applySinglePdfPage(info, 1);
        } else {
          setPdfModal(info);
        }
      } else {
        const opt = await optimizeUploadedImage(file);
        const assetId = createId();
        await storageRepo.saveAsset({
          id: assetId,
          templateId: template.id,
          kind: 'background',
          mimeType: opt.mimeType,
          width: opt.width,
          height: opt.height,
          blob: opt.blob,
          sizeBytes: opt.blob.size,
          createdAt: new Date().toISOString(),
        });

        // Jika halaman 1 dan rasio gambar jauh berbeda, sesuaikan dimensi kertas custom secara proporsional
        let nextPaper = undefined;
        if (activePageIndex === 0) {
          const isLandscape = opt.width >= opt.height;
          const baseLong = template.paper.preset === 'f4' ? 330 : 297;
          const shortMm = Math.round(
            (Math.min(opt.width, opt.height) / Math.max(opt.width, opt.height)) * baseLong
          );
          nextPaper = createPaperConfig(
            'custom',
            isLandscape ? 'landscape' : 'portrait',
            isLandscape ? baseLong : shortMm,
            isLandscape ? shortMm : baseLong
          );
        }

        updatePageBackground(
          activePageIndex,
          { type: 'asset', assetId, fit: 'cover' },
          nextPaper
        );

        const isPngOrJpg =
          opt.mimeType === 'image/png' ||
          opt.mimeType === 'image/jpeg' ||
          file.type === 'image/png' ||
          file.type === 'image/jpeg' ||
          /\.(png|jpe?g)$/i.test(file.name);

        if (canWriteCloudBg && user && saveBgToCloud && isPngOrJpg) {
          try {
            const { record } = await saveCustomBackgroundToCloud({
              uid: user.uid,
              fileName: file.name,
              blob: opt.blob,
              width: opt.width,
              height: opt.height,
              mimeType: opt.mimeType,
              subscription,
              pricing,
              currentUsageBytes: getCloudUsageBytes(),
            });
            setCustomBackgrounds((prev) => [record, ...prev]);
            void refreshAccount();
            toast('Background dipasang dan disimpan ke Background Kustom (Cloud).', 'success');
          } catch (cloudErr) {
            toast(
              `Background dipasang lokal, tetapi gagal disimpan ke Cloud: ${
                cloudErr instanceof Error ? cloudErr.message : 'kesalahan tidak diketahui'
              }`,
              'error'
            );
          }
        } else if (user && !user.emailVerified && saveBgToCloud && isPngOrJpg) {
          toast(
            'Background dipasang lokal. Verifikasi email akun Anda untuk menyimpan salinan ke Cloud.',
            'info'
          );
        } else if (user && !saveBgToCloud && isPngOrJpg) {
          toast('Background dipasang secara lokal (tidak disimpan ke Cloud).', 'success');
        } else {
          toast('Background gambar berhasil dipasang dan dioptimalkan.', 'success');
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memproses background', 'error');
    } finally {
      setUploadingBg(false);
    }
  };

  const handleApplyCustomBackground = async (item: CustomBackgroundRecord) => {
    if (applyingCustomBgId) return;
    if (!isSafeCustomBackgroundDataUrl(item.dataUrl)) {
      toast('Format gambar background kustom tidak valid.', 'error');
      return;
    }
    setApplyingCustomBgId(item.id);
    try {
      const blob = await dataUrlToBlob(item.dataUrl);
      const assetId = createId();
      await storageRepo.saveAsset({
        id: assetId,
        templateId: template.id,
        kind: 'background',
        mimeType: item.mimeType,
        width: item.width,
        height: item.height,
        blob,
        sizeBytes: blob.size,
        createdAt: new Date().toISOString(),
      });

      let nextPaper = undefined;
      if (activePageIndex === 0) {
        const isLandscape = item.width >= item.height;
        const baseLong = template.paper.preset === 'f4' ? 330 : 297;
        const shortMm = Math.round(
          (Math.min(item.width, item.height) / Math.max(item.width, item.height)) * baseLong
        );
        nextPaper = createPaperConfig(
          'custom',
          isLandscape ? 'landscape' : 'portrait',
          isLandscape ? baseLong : shortMm,
          isLandscape ? shortMm : baseLong
        );
      }

      updatePageBackground(activePageIndex, { type: 'asset', assetId, fit: 'cover' }, nextPaper);
      toast(`Background "${item.name}" berhasil dipasang.`, 'success');
      onActionDone?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memasang background kustom.', 'error');
    } finally {
      setApplyingCustomBgId(null);
    }
  };

  const handleRenameCustomBackground = async (id: string, nextName: string) => {
    if (!user || !canWriteCloudBg) {
      toast('Verifikasi email akun Anda untuk mengubah nama background Cloud.', 'info');
      return;
    }
    try {
      const savedName = await renameCustomBackground(user.uid, id, nextName);
      setCustomBackgrounds((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, name: savedName, updatedAt: new Date().toISOString() } : item
        )
      );
      toast('Nama background diperbarui.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengganti nama background.', 'error');
      throw err;
    }
  };

  const handleDeleteCustomBackground = async (id: string) => {
    if (!user || !canWriteCloudBg) {
      toast('Verifikasi email akun Anda untuk menghapus background Cloud.', 'info');
      return;
    }
    try {
      await deleteCustomBackground(user.uid, id);
      setCustomBackgrounds((prev) => prev.filter((item) => item.id !== id));
      void refreshAccount();
      toast('Background dihapus dari Cloud.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menghapus background.', 'error');
      throw err;
    }
  };

  const applySinglePdfPage = async (info: PdfInspectionResult, pageNumber: number) => {
    setUploadingBg(true);
    try {
      const rendered = await rasterizePdfPage(info.rawData, pageNumber);
      const assetId = createId();
      await storageRepo.saveAsset({
        id: assetId,
        templateId: template.id,
        kind: 'background',
        mimeType: rendered.mimeType,
        width: rendered.width,
        height: rendered.height,
        blob: rendered.blob,
        sizeBytes: rendered.blob.size,
        createdAt: new Date().toISOString(),
      });

      const pdfPaper =
        activePageIndex === 0
          ? createPaperConfig(
              'custom',
              rendered.widthMm >= rendered.heightMm ? 'landscape' : 'portrait',
              rendered.widthMm,
              rendered.heightMm
            )
          : undefined;

      updatePageBackground(
        activePageIndex,
        { type: 'asset', assetId, fit: 'cover' },
        pdfPaper
      );
      setPdfModal(null);
      toast(
        `Halaman ${pageNumber} PDF dipasang (${rendered.widthMm}×${rendered.heightMm} mm).`,
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal merasterisasi PDF', 'error');
    } finally {
      setUploadingBg(false);
    }
  };

  const applyDuplexPdfBothPages = async (info: PdfInspectionResult) => {
    setUploadingBg(true);
    try {
      const [p1, p2] = await Promise.all([
        rasterizePdfPage(info.rawData, 1),
        rasterizePdfPage(info.rawData, 2),
      ]);

      const asset1Id = createId();
      const asset2Id = createId();
      await Promise.all([
        storageRepo.saveAsset({
          id: asset1Id,
          templateId: template.id,
          kind: 'background',
          mimeType: p1.mimeType,
          width: p1.width,
          height: p1.height,
          blob: p1.blob,
          sizeBytes: p1.blob.size,
          createdAt: new Date().toISOString(),
        }),
        storageRepo.saveAsset({
          id: asset2Id,
          templateId: template.id,
          kind: 'background',
          mimeType: p2.mimeType,
          width: p2.width,
          height: p2.height,
          blob: p2.blob,
          sizeBytes: p2.blob.size,
          createdAt: new Date().toISOString(),
        }),
      ]);

      const pdfPaper = createPaperConfig(
        'custom',
        p1.widthMm >= p1.heightMm ? 'landscape' : 'portrait',
        p1.widthMm,
        p1.heightMm
      );
      applyDuplexBackgrounds(
        { type: 'asset', assetId: asset1Id, fit: 'cover' },
        { type: 'asset', assetId: asset2Id, fit: 'cover' },
        pdfPaper
      );
      setPdfModal(null);
      toast(`PDF 2 halaman otomatis dipasang ke Depan & Belakang (${p1.widthMm}×${p1.heightMm} mm).`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal memasang PDF 2 halaman', 'error');
    } finally {
      setUploadingBg(false);
    }
  };

  const handleChangePaperPreset = (preset: PaperPreset, orientation: PaperOrientation) => {
    const clampedW = Math.max(40, Math.min(1000, Math.round(Number.isFinite(customMmW) ? customMmW : 297)));
    const clampedH = Math.max(40, Math.min(1000, Math.round(Number.isFinite(customMmH) ? customMmH : 210)));
    const next = createPaperConfig(preset, orientation, clampedW, clampedH);
    setCustomMmW(next.widthMm);
    setCustomMmH(next.heightMm);
    updatePaper(next);
  };

  return (
    <aside className="flex h-full w-full flex-col bg-white lg:w-72 lg:border-r lg:border-zinc-200 dark:bg-zinc-950 lg:dark:border-zinc-800">
      {/* Sub-tab Switcher */}
      <div className="grid grid-cols-3 border-b border-zinc-200 p-1.5 text-xs font-medium dark:border-zinc-800">
        <button
          type="button"
          aria-pressed={subTab === 'elements'}
          onClick={() => setSubTab('elements')}
          className={`flex h-8 items-center justify-center gap-1 rounded-md transition-colors ${
            subTab === 'elements'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
              : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          <Type className="h-3.5 w-3.5" />
          <span>Elemen</span>
        </button>
        <button
          type="button"
          aria-pressed={subTab === 'background'}
          onClick={() => setSubTab('background')}
          className={`flex h-8 items-center justify-center gap-1 rounded-md transition-colors ${
            subTab === 'background'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
              : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          <Frame className="h-3.5 w-3.5" />
          <span>Latar</span>
        </button>
        <button
          type="button"
          aria-pressed={subTab === 'layers'}
          onClick={() => setSubTab('layers')}
          className={`flex h-8 items-center justify-center gap-1 rounded-md transition-colors ${
            subTab === 'layers'
              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
              : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Layer ({page.elements.length})</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {/* TAB 1: TAMBAH 5 ELEMEN KANVAS */}
        {subTab === 'elements' && (
          <div className="space-y-5">
            <div>
              <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                Elemen Dinamis &amp; Data
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={addText}
                  className="flex flex-col items-start gap-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <Type className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Teks Variabel
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Mixed-Style
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={addDynamicPhoto}
                  className="flex flex-col items-start gap-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <UserSquare2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Foto Dinamis
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Auto-Crop 3×4
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => staticImgInputRef.current?.click()}
                  className="flex flex-col items-start gap-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <ImageIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Gambar Statis
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Logo / TTD
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={addQr}
                  className="flex flex-col items-start gap-1.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      QR Code
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Link / Validasi
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSigModalOpen(true)}
                  className="col-span-2 flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <PenTool className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Tanda Tangan &amp; Stempel
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Gambar langsung atau hapus latar putih otomatis
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={addTable}
                  className="col-span-2 flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-white p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-400"
                >
                  <Table2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Tabel Struktur Tetap
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Transkrip nilai &amp; kurikulum dengan {'{{variabel}}'} per sel
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={addTranscriptTable}
                  className="col-span-2 flex items-center gap-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 text-left transition-colors hover:border-indigo-500 hover:bg-indigo-50/70 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:hover:border-indigo-400"
                >
                  <Table2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Tabel Transkrip / JP Dinamis
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      1 kolom Excel/Sheets + Total JP otomatis (cocok untuk Hal. 2)
                    </div>
                  </div>
                </button>
              </div>
              <input
                ref={staticImgInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadStaticImage}
                className="hidden"
              />
            </div>

            <div>
              <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                Bentuk Dasar &amp; Garis Pembatas
              </h3>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => addShape('line')}
                  className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 py-2.5 text-xs font-medium text-zinc-700 hover:border-indigo-500 dark:border-zinc-800 dark:text-zinc-300"
                >
                  <Minus className="h-4 w-4" />
                  <span>Garis</span>
                </button>
                <button
                  type="button"
                  onClick={() => addShape('rect')}
                  className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 py-2.5 text-xs font-medium text-zinc-700 hover:border-indigo-500 dark:border-zinc-800 dark:text-zinc-300"
                >
                  <Square className="h-4 w-4" />
                  <span>Persegi</span>
                </button>
                <button
                  type="button"
                  onClick={() => addShape('circle')}
                  className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 py-2.5 text-xs font-medium text-zinc-700 hover:border-indigo-500 dark:border-zinc-800 dark:text-zinc-300"
                >
                  <Circle className="h-4 w-4" />
                  <span>Lingkaran</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Ornamen &amp; Segel Vektor
                </h3>
                <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {filteredOrnaments.length === VECTOR_ORNAMENTS.length
                    ? `${VECTOR_ORNAMENTS.length} motif`
                    : `${filteredOrnaments.length} / ${VECTOR_ORNAMENTS.length}`}
                </span>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={ornamentQuery}
                  onChange={(e) => setOrnamentQuery(e.target.value)}
                  placeholder="Cari stempel, sudut, laurel, batik..."
                  aria-label="Cari ornamen dan segel vektor"
                  className="h-8 w-full rounded-lg border border-zinc-200 bg-white pr-7 pl-8 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                />
                {ornamentQuery && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian ornamen"
                    onClick={() => setOrnamentQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                {ORNAMENT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setOrnamentCategory(cat.id)}
                    className={`rounded-md px-2 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                      ornamentCategory === cat.id
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {filteredOrnaments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 px-3 py-6 text-center text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <p>Tidak ada motif yang cocok.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setOrnamentCategory('all');
                      setOrnamentQuery('');
                    }}
                    className="mt-2 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Reset Pencarian
                  </button>
                </div>
              ) : (
                <div className="grid max-h-[360px] grid-cols-3 gap-2 overflow-y-auto pr-1">
                  {filteredOrnaments.map((orn) => {
                    const previewColor =
                      page.background.type === 'frame'
                        ? page.background.accentColor
                        : orn.defaultColor;
                    return (
                      <button
                        key={orn.id}
                        type="button"
                        title={orn.name}
                        onClick={() => addOrnament(orn.id)}
                        className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 bg-white p-2 text-center transition-colors hover:border-indigo-500 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900/90 dark:hover:border-indigo-400"
                      >
                        <div className="flex h-9 w-full items-center justify-center rounded bg-zinc-50/80 p-0.5 dark:bg-zinc-100/95">
                          <img
                            src={ornamentSvgToDataUrl(orn.id, previewColor)}
                            alt={orn.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <span className="line-clamp-1 text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                          {orn.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {hasBrandKitAccess && brandKit && (
              <div className="space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                    <Palette className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>Brand Kit · {brandKit.orgName}</span>
                  </h3>
                </div>

                {/* Palet Warna Instansi */}
                <div className="flex items-center gap-1.5">
                  {[
                    { label: 'Primer', hex: brandKit.primaryColor },
                    { label: 'Sekunder', hex: brandKit.secondaryColor },
                    { label: 'Aksen', hex: brandKit.accentColor },
                  ].map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      title={`Terapkan warna ${c.label} (${c.hex}) ke elemen terpilih`}
                      onClick={() => {
                        const targetId = selectedIds[0];
                        const targetEl = targetId
                          ? page.elements.find((e) => e.id === targetId)
                          : undefined;
                        if (targetEl?.type === 'text') {
                          updateElement(targetEl.id, {
                            runs: targetEl.runs.map((r) => ({ ...r, color: c.hex })),
                          } as Partial<TextElement>);
                          toast(`Warna ${c.label} diterapkan ke teks.`, 'info');
                        } else if (targetEl?.type === 'shape') {
                          updateElement(targetEl.id, {
                            fill: targetEl.shapeType === 'line' ? targetEl.fill : c.hex,
                            stroke: c.hex,
                          } as Partial<ShapeElement>);
                          toast(`Warna ${c.label} diterapkan ke bentuk.`, 'info');
                        } else if (page.background.type === 'frame') {
                          updatePageBackground(activePageIndex, {
                            ...page.background,
                            accentColor: c.hex,
                          });
                          toast(`Warna ${c.label} diterapkan ke aksen bingkai.`, 'info');
                        } else {
                          navigator.clipboard?.writeText(c.hex).catch(() => {});
                          toast(`Kode warna ${c.hex} disalin. Pilih teks/bentuk untuk menerapkan.`, 'info');
                        }
                      }}
                      className="flex flex-1 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-[10px] font-medium text-zinc-700 hover:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-black/15"
                        style={{ backgroundColor: c.hex }}
                      />
                      <span className="truncate">{c.label}</span>
                    </button>
                  ))}
                </div>

                {/* Font Standar Instansi */}
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { label: 'Font Judul', fam: brandKit.headingFont },
                    { label: 'Font Isi', fam: brandKit.bodyFont },
                  ].map((f) => (
                    <button
                      key={f.label}
                      type="button"
                      onClick={async () => {
                        const targetId = selectedIds[0];
                        const targetEl = targetId
                          ? page.elements.find((e) => e.id === targetId)
                          : undefined;
                        if (targetEl?.type === 'text') {
                          try {
                            await loadGoogleFontOnDemand(f.fam);
                          } catch {
                            // Tetap terapkan font meskipun offline
                          }
                          updateElement(targetEl.id, { fontFamily: f.fam } as Partial<TextElement>);
                          toast(`Font ${f.fam} diterapkan ke teks.`, 'info');
                        } else {
                          toast(`Pilih elemen teks dulu untuk menerapkan font ${f.fam}.`, 'info');
                        }
                      }}
                      className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-left hover:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <div className="text-[10px] text-zinc-500">{f.label}</div>
                      <div className="truncate text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                        {f.fam}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Aset Logo / Stempel / Tanda Tangan */}
                {brandKit.assets.length > 0 && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {brandKit.assets
                      .filter((item: BrandKitAsset) => isSafeBrandAssetDataUrl(item.dataUrl))
                      .slice(0, 9)
                      .map((item: BrandKitAsset) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={async () => {
                            if (!isSafeBrandAssetDataUrl(item.dataUrl)) {
                              toast('Format aset Brand Kit tidak valid.', 'error');
                              return;
                            }
                            try {
                              const blob = await dataUrlToBlob(item.dataUrl);
                              const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                                const i = new Image();
                                i.onload = () => resolve(i);
                                i.onerror = reject;
                                i.src = item.dataUrl;
                              });
                              const assetId = createId();
                              await storageRepo.saveAsset({
                                id: assetId,
                                templateId: template.id,
                                kind: 'image',
                                mimeType: blob.type || 'image/png',
                                width: img.naturalWidth || 300,
                                height: img.naturalHeight || 150,
                                blob,
                                sizeBytes: blob.size,
                                createdAt: new Date().toISOString(),
                              });
                              const maxW = item.kind === 'logo' ? 160 : 210;
                              const aspect =
                                (img.naturalHeight || 120) / Math.max(1, img.naturalWidth || 200);
                              const drawW = Math.min(maxW, Math.max(80, img.naturalWidth || maxW));
                              const drawH = Math.max(36, Math.round(drawW * aspect));
                              addElement({
                                id: createId(),
                                name: item.label || 'Aset Brand Kit',
                                type: 'image',
                                mode: 'static',
                                assetId,
                                x: Math.max(40, Math.round(cx - drawW / 2)),
                                y: Math.max(40, Math.round(cy - drawH / 2)),
                                width: drawW,
                                height: drawH,
                                rotation: 0,
                                opacity: 1,
                                locked: false,
                                visible: true,
                                keepAspectRatio: true,
                                frameShape: 'free',
                                emptyBehavior: 'outline',
                                borderColor: '#0F172A',
                                borderWidth: 0,
                              });
                              toast(`"${item.label}" dipasang ke kanvas.`, 'success');
                              onActionDone?.();
                            } catch {
                              toast('Gagal memasang aset Brand Kit.', 'error');
                            }
                          }}
                          title={`Klik untuk pasang ${item.label}`}
                          className="flex flex-col items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1.5 text-center transition-colors hover:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900"
                        >
                          <img
                            src={item.dataUrl}
                            alt={item.label}
                            referrerPolicy="no-referrer"
                            className="h-9 w-full object-contain"
                          />
                          <span className="line-clamp-1 text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                            {item.label}
                          </span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <button
                type="button"
                onClick={onOpenFontManager}
                className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:border-indigo-500 hover:text-indigo-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <span className="flex items-center gap-2">
                  <ALargeSmall className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Pustaka Font Browser
                </span>
                <span className="text-[11px] font-normal text-zinc-500">Kelola</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: LATAR & UKURAN KERTAS FISIK */}
        {subTab === 'background' && (
          <div className="space-y-5">
            {/* Ukuran Kertas */}
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  Ukuran Cetak Fisik (mm)
                </h3>
                {activePageIndex >= 1 && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400">
                    Ikut Hal. 1 (Presisi)
                  </span>
                )}
              </div>

              <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 text-[11px] font-medium dark:bg-zinc-900">
                {(['a4', 'f4', 'custom'] as PaperPreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleChangePaperPreset(p, template.paper.orientation)}
                    className={`h-7 rounded-md transition-colors ${
                      template.paper.preset === p
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {p === 'a4' ? 'A4' : p === 'f4' ? 'F4' : 'Custom'}
                  </button>
                ))}
              </div>

              {template.paper.preset !== 'custom' ? (
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {(['landscape', 'portrait'] as PaperOrientation[]).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() => handleChangePaperPreset(template.paper.preset, ori)}
                      className={`h-8 rounded-md border text-xs font-medium transition-colors ${
                        template.paper.orientation === ori
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-300'
                          : 'border-zinc-200 text-zinc-600 dark:border-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      {ori === 'landscape' ? 'Landscape' : 'Portrait'}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-2 flex items-end gap-2">
                  <label className="flex-1 text-[11px] text-zinc-500">
                    Lebar (mm)
                    <input
                      type="number"
                      min={40}
                      max={1000}
                      value={customMmW}
                      onChange={(e) => setCustomMmW(Number(e.target.value))}
                      className="mt-1 h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </label>
                  <label className="flex-1 text-[11px] text-zinc-500">
                    Tinggi (mm)
                    <input
                      type="number"
                      min={40}
                      max={1000}
                      value={customMmH}
                      onChange={(e) => setCustomMmH(Number(e.target.value))}
                      className="mt-1 h-8 w-full rounded-md border border-zinc-200 bg-white px-2 text-xs tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleChangePaperPreset('custom', template.paper.orientation)}
                    className="h-8 rounded-md bg-zinc-900 px-2.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Set
                  </button>
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                Aktif: {template.paper.widthMm} × {template.paper.heightMm} mm (elemen diskalakan
                otomatis).
              </p>
            </div>

            {/* Unggah Background PNG/JPG/PDF */}
            <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                Unggah Background (PNG / JPG / PDF)
              </h3>
              <button
                type="button"
                disabled={uploadingBg}
                onClick={() => bgInputRef.current?.click()}
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs font-semibold text-zinc-700 transition-colors hover:border-indigo-500 hover:text-indigo-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <Upload className="h-4 w-4" />
                <span>{uploadingBg ? 'Memproses...' : 'Unggah PNG / JPG / PDF'}</span>
              </button>
              <input
                ref={bgInputRef}
                type="file"
                accept="image/png,image/jpeg,application/pdf"
                onChange={handleUploadBackground}
                className="hidden"
              />

              {user && (
                <label className="mt-2.5 flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-2 text-[11px] text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-900">
                  <input
                    type="checkbox"
                    disabled={!canWriteCloudBg}
                    checked={canWriteCloudBg && saveBgToCloud}
                    onChange={(e) => setSaveBgToCloud(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-indigo-600 disabled:opacity-50"
                  />
                  <span className="leading-snug">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      Simpan ke Background Kustom (Cloud)
                    </span>
                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">
                      {canWriteCloudBg
                        ? 'Hanya PNG/JPG yang disimpan sesuai kuota Cloud paket Anda.'
                        : 'Verifikasi email akun Anda untuk mengaktifkan simpan ke Cloud.'}
                    </span>
                  </span>
                </label>
              )}

              {page.background.type === 'asset' && (
                <div className="mt-2.5 flex items-center justify-between rounded-lg border border-zinc-200 p-2 text-xs dark:border-zinc-800">
                  <span className="text-zinc-600 dark:text-zinc-400">Mode Penyesuaian</span>
                  <div className="flex gap-1">
                    {(['cover', 'contain'] as const).map((fit) => (
                      <button
                        key={fit}
                        type="button"
                        aria-pressed={page.background.type === 'asset' && page.background.fit === fit}
                        onClick={() =>
                          updatePageBackground(activePageIndex, {
                            type: 'asset',
                            assetId: page.background.type === 'asset' ? page.background.assetId : '',
                            fit,
                          })
                        }
                        className={`rounded px-2 py-1 text-[11px] font-medium ${
                          page.background.type === 'asset' && page.background.fit === fit
                            ? 'bg-indigo-600 text-white'
                            : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {fit === 'cover' ? 'Cover (Penuh)' : 'Fit (Utuh)'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {user && customBackgrounds.length > 0 && (
              <CustomBackgroundsSection
                items={customBackgrounds}
                applyingId={applyingCustomBgId}
                canMutate={canWriteCloudBg}
                onApply={(item) => void handleApplyCustomBackground(item)}
                onRename={handleRenameCustomBackground}
                onDelete={handleDeleteCustomBackground}
              />
            )}

            {/* 20 Bingkai Vektor SVG Bawaan */}
            <div className="space-y-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Bingkai Vektor SVG Bawaan
                </h3>
                <span className="text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {filteredFrames.length === BUILT_IN_FRAMES.length
                    ? `${BUILT_IN_FRAMES.length} bingkai`
                    : `${filteredFrames.length} / ${BUILT_IN_FRAMES.length}`}
                </span>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={frameQuery}
                  onChange={(e) => setFrameQuery(e.target.value)}
                  placeholder="Cari klasik, akademik, islami, batik..."
                  aria-label="Cari bingkai vektor SVG"
                  className="h-8 w-full rounded-lg border border-zinc-200 bg-white pr-7 pl-8 text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                />
                {frameQuery && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian bingkai"
                    onClick={() => setFrameQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900">
                {FRAME_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFrameCategory(cat.id)}
                    className={`rounded-md px-2 py-1 text-[10px] font-medium whitespace-nowrap transition-colors ${
                      frameCategory === cat.id
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {filteredFrames.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-200 px-3 py-6 text-center text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <p>Tidak ada bingkai yang cocok.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setFrameCategory('all');
                      setFrameQuery('');
                    }}
                    className="mt-2 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Reset Pencarian
                  </button>
                </div>
              ) : (
                <div className="grid max-h-[360px] grid-cols-2 gap-2 overflow-y-auto pr-1">
                  {filteredFrames.map((frame) => {
                    const activeFrameBg =
                      page.background.type === 'frame' && page.background.frameId === frame.id
                        ? page.background
                        : null;
                    const isActive = Boolean(activeFrameBg);
                    const accent = activeFrameBg ? activeFrameBg.accentColor : frame.defaultAccent;
                    const bg = activeFrameBg ? activeFrameBg.bgColor : frame.defaultBg;
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        title={frame.description}
                        onClick={() =>
                          updatePageBackground(activePageIndex, {
                            type: 'frame',
                            frameId: frame.id,
                            accentColor: accent,
                            bgColor: bg,
                          })
                        }
                        className={`rounded-lg border p-1.5 text-left transition-colors ${
                          isActive
                            ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                            : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
                        }`}
                      >
                        <img
                          src={frameSvgToDataUrl(frame.id, 220, 155, accent, bg)}
                          alt={frame.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="aspect-[4/3] w-full rounded border border-zinc-200 object-cover"
                        />
                        <div className="mt-1 truncate text-[11px] font-medium text-zinc-800 dark:text-zinc-200">
                          {frame.name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {page.background.type === 'frame' && (
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
                  <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span>Warna Aksen</span>
                    <input
                      type="color"
                      value={page.background.accentColor}
                      onChange={(e) =>
                        page.background.type === 'frame' &&
                        updatePageBackground(activePageIndex, {
                          ...page.background,
                          accentColor: e.target.value,
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span>Warna Dasar</span>
                    <input
                      type="color"
                      value={page.background.bgColor}
                      onChange={(e) =>
                        page.background.type === 'frame' &&
                        updatePageBackground(activePageIndex, {
                          ...page.background,
                          bgColor: e.target.value,
                        })
                      }
                      className="h-8 w-full cursor-pointer rounded border border-zinc-200 bg-white p-0.5 dark:border-zinc-700"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Warna Polos */}
            <div className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  Latar Warna Polos
                </span>
                <input
                  type="color"
                  value={page.background.type === 'color' ? page.background.hex : '#FFFFFF'}
                  onChange={(e) =>
                    updatePageBackground(activePageIndex, { type: 'color', hex: e.target.value })
                  }
                  className="h-7 w-10 cursor-pointer rounded border border-zinc-300 bg-transparent"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PANEL LAYER */}
        {subTab === 'layers' && (
          <div className="space-y-1.5">
            {page.elements.length === 0 ? (
              <p className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Halaman ini belum memiliki elemen.
              </p>
            ) : (
              [...page.elements].reverse().map((el) => {
                const isSelected = selectedIds.includes(el.id);
                return (
                  <div
                    key={el.id}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedIds([el.id])}
                      className="min-w-0 flex-1 truncate text-left font-medium text-zinc-800 dark:text-zinc-200"
                    >
                      {el.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => reorderElement(el.id, 'up')}
                      title="Naikkan layer"
                      aria-label={`Naikkan layer ${el.name}`}
                      className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => reorderElement(el.id, 'down')}
                      title="Turunkan layer"
                      aria-label={`Turunkan layer ${el.name}`}
                      className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(el.locked)}
                      onClick={() => updateElement(el.id, { locked: !el.locked })}
                      title={el.locked ? 'Buka kunci' : 'Kunci layer'}
                      aria-label={el.locked ? `Buka kunci ${el.name}` : `Kunci layer ${el.name}`}
                      className={`p-1 ${
                        el.locked
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100'
                      }`}
                    >
                      {el.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      aria-pressed={!el.visible}
                      onClick={() => updateElement(el.id, { visible: !el.visible })}
                      title={el.visible ? 'Sembunyikan' : 'Tampilkan'}
                      aria-label={el.visible ? `Sembunyikan ${el.name}` : `Tampilkan ${el.name}`}
                      className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100"
                    >
                      {el.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteElements([el.id])}
                      title="Hapus"
                      aria-label={`Hapus layer ${el.name}`}
                      className="p-1 text-zinc-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Modal Pilihan Halaman PDF (Auto-deteksi PDF 2 halaman) */}
      <Modal
        open={Boolean(pdfModal)}
        onClose={() => setPdfModal(null)}
        disableClose={uploadingBg}
        title="Pilih Halaman Background PDF"
        subtitle={
          pdfModal
            ? `Terdeteksi ${pdfModal.numPages} halaman PDF. Ukuran kertas fisik (mm) akan diambil otomatis.`
            : ''
        }
        maxWidthClass="max-w-2xl"
        footer={
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {uploadingBg ? 'Merasterisasi halaman PDF...' : 'Klik salah satu halaman untuk memasang.'}
            </span>
            <button
              type="button"
              disabled={uploadingBg}
              onClick={() => setPdfModal(null)}
              className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              Batal
            </button>
          </div>
        }
      >
        {pdfModal && (
          <div className="space-y-4">
            {pdfModal.numPages === 2 && (
              <div className="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-indigo-900/60 dark:bg-indigo-950/30">
                <div className="flex items-start gap-2.5">
                  <FileText className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div className="text-xs">
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                      PDF Duplex 2 Halaman Terdeteksi
                    </div>
                    <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">
                      Pasang Halaman 1 ke Sisi Depan dan Halaman 2 ke Sisi Belakang sekaligus.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={uploadingBg}
                  onClick={() => applyDuplexPdfBothPages(pdfModal)}
                  className="h-9 shrink-0 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Pasang Keduanya (Duplex)
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {pdfModal.pages.map((p) => (
                <button
                  key={p.pageNumber}
                  type="button"
                  disabled={uploadingBg}
                  onClick={() => applySinglePdfPage(pdfModal, p.pageNumber)}
                  className="group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white text-left transition-colors hover:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex aspect-[4/3] items-center justify-center bg-zinc-100 p-2 dark:bg-zinc-950">
                    <img
                      src={p.previewDataUrl}
                      alt={`Halaman ${p.pageNumber}`}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain shadow-sm"
                    />
                  </div>
                  <div className="p-2 text-xs">
                    <div className="font-semibold text-zinc-900 group-hover:text-indigo-600 dark:text-zinc-100">
                      Halaman {p.pageNumber}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {p.widthMm} × {p.heightMm} mm
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </Modal>
      <SignatureStampModal
        open={sigModalOpen}
        onClose={() => setSigModalOpen(false)}
        onInsertPng={handleInsertSignaturePng}
        onSavedToBrandKit={() => setBrandKitRefreshKey((k) => k + 1)}
      />
    </aside>
  );
}
