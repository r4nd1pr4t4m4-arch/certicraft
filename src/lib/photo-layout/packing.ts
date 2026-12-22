import { getPhotoOuterBoxMm, getPhotoPaperDimensionsMm } from './presets';
import type {
  CutGuideSegment,
  PackedSheet,
  PhotoItem,
  PhotoLayoutConfig,
  PhotoLayoutResult,
  PhotoPlacement,
} from './types';

interface PackableUnit {
  itemId: string;
  variantId?: string;
  copyIndex: number;
  w: number;
  h: number;
  label?: string;
}

interface UnitGroup {
  key: string;
  w: number;
  h: number;
  units: PackableUnit[];
}

interface BlockPlacementResult {
  placements: PhotoPlacement[];
  usedWidth: number;
  usedHeight: number;
  rotatedCount: number;
  consumedIndices: number[];
}

interface SubRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const EPS = 1e-4;

function snap(v: number): number {
  return Math.round(v * 20) / 20; // 0.05 mm snap for exact shared cut channels
}

function approxEq(a: number, b: number, tol = 0.25): boolean {
  return Math.abs(a - b) <= tol;
}

function uniqueSorted(values: number[], tol = 0.25): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || !approxEq(v, out[out.length - 1], tol)) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Generates clean outer-edge shared-channel crop marks per aligned cluster.
 * Instead of cluttering inside narrow gaps between adjacent photos, ticks sit
 * cleanly outside each cluster boundary along row and column lines (like print-shop imposition).
 */
function computeClusterCutGuides(
  placements: PhotoPlacement[],
  paperW: number,
  paperH: number,
  margin: number,
  gap: number
): CutGuideSegment[] {
  if (placements.length === 0) return [];

  const byCluster = new Map<number, PhotoPlacement[]>();
  for (const p of placements) {
    const list = byCluster.get(p.clusterId);
    if (list) list.push(p);
    else byCluster.set(p.clusterId, [p]);
  }

  const allSegments: CutGuideSegment[] = [];
  const defaultLen = 3.2;
  const defaultOff = 0.7;

  // Helper to check if a tick segment collides with any placement box
  const segmentClear = (x1: number, y1: number, x2: number, y2: number, pad = 0.25): boolean => {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    for (const p of placements) {
      const overlapsX = maxX > p.xMm + pad && minX < p.xMm + p.wMm - pad;
      const overlapsY = maxY > p.yMm + pad && minY < p.yMm + p.hMm - pad;
      if (overlapsX && overlapsY) return false;
    }
    return true;
  };

  // Clamp tick length if paper edge or neighbor photo is close
  const safeTickLen = (
    baseX: number,
    baseY: number,
    dx: number,
    dy: number,
    maxLen: number
  ): CutGuideSegment | null => {
    const startOff = Math.min(defaultOff, Math.max(0.2, gap * 0.22));
    const sx = baseX + dx * startOff;
    const sy = baseY + dy * startOff;
    const limitPaper =
      dx < 0
        ? sx - 0.8
        : dx > 0
        ? paperW - sx - 0.8
        : dy < 0
        ? sy - 0.8
        : paperH - sy - 0.8;
    const usableMax = Math.max(0, Math.min(maxLen, limitPaper));
    if (usableMax < 0.7) return null;

    // Step down if hitting a nearby photo box
    let len = usableMax;
    while (len >= 0.9) {
      const ex = sx + dx * len;
      const ey = sy + dy * len;
      if (segmentClear(sx, sy, ex, ey, 0.15)) {
        return { x1Mm: sx, y1Mm: sy, x2Mm: ex, y2Mm: ey };
      }
      len -= 0.4;
    }
    return null;
  };

  // Deduplicate nearly identical segments
  const pushUnique = (seg: CutGuideSegment | null) => {
    if (!seg) return;
    const exists = allSegments.some(
      (s) =>
        (approxEq(s.x1Mm, seg.x1Mm, 0.35) &&
          approxEq(s.y1Mm, seg.y1Mm, 0.35) &&
          approxEq(s.x2Mm, seg.x2Mm, 0.35) &&
          approxEq(s.y2Mm, seg.y2Mm, 0.35)) ||
        (approxEq(s.x1Mm, seg.x2Mm, 0.35) &&
          approxEq(s.y1Mm, seg.y2Mm, 0.35) &&
          approxEq(s.x2Mm, seg.x1Mm, 0.35) &&
          approxEq(s.y2Mm, seg.y1Mm, 0.35))
    );
    if (!exists) allSegments.push(seg);
  };

  const maxOuterTick = Math.max(1.4, Math.min(defaultLen, margin > 0 ? margin - 1 : defaultLen));

  for (const cluster of byCluster.values()) {
    const minX = Math.min(...cluster.map((p) => p.xMm));
    const maxX = Math.max(...cluster.map((p) => p.xMm + p.wMm));
    const minY = Math.min(...cluster.map((p) => p.yMm));
    const maxY = Math.max(...cluster.map((p) => p.yMm + p.hMm));

    // Unique column boundaries and row boundaries inside this cluster
    const colXs = uniqueSorted(cluster.flatMap((p) => [p.xMm, p.xMm + p.wMm]));
    const rowYs = uniqueSorted(cluster.flatMap((p) => [p.yMm, p.yMm + p.hMm]));

    // For vertical cut lines (x = cx), place ticks at the TOP and BOTTOM edges of the photos touching that column line
    for (const cx of colXs) {
      const topMost = Math.min(
        ...cluster
          .filter((p) => approxEq(p.xMm, cx) || approxEq(p.xMm + p.wMm, cx))
          .map((p) => p.yMm)
      );
      const bottomMost = Math.max(
        ...cluster
          .filter((p) => approxEq(p.xMm, cx) || approxEq(p.xMm + p.wMm, cx))
          .map((p) => p.yMm + p.hMm)
      );

      const isOuterVert = approxEq(cx, minX) || approxEq(cx, maxX);
      const tickTop = safeTickLen(cx, topMost, 0, -1, isOuterVert ? Math.max(2.2, maxOuterTick) : defaultLen);
      const tickBottom = safeTickLen(cx, bottomMost, 0, 1, isOuterVert ? Math.max(2.2, maxOuterTick) : defaultLen);
      pushUnique(tickTop);
      pushUnique(tickBottom);

      // If inner column gap exists between two adjacent columns, draw a centered hairline tick at cluster top/bottom
      // and handle internal stepped rows (e.g. shorter last row)
      const colLeft = cluster.filter((p) => approxEq(p.xMm + p.wMm, cx));
      const colRight = cluster.filter((p) => approxEq(p.xMm, cx));
      if (colLeft.length > 0 && colRight.length > 0) {
        const leftMaxY = Math.max(...colLeft.map((p) => p.yMm + p.hMm));
        const rightMaxY = Math.max(...colRight.map((p) => p.yMm + p.hMm));
        if (!approxEq(leftMaxY, rightMaxY)) {
          const higherEnd = Math.min(leftMaxY, rightMaxY);
          pushUnique(safeTickLen(cx, higherEnd, 0, 1, defaultLen));
        }
      }
    }

    // For horizontal cut lines (y = ry), place ticks at the LEFT and RIGHT outer edges of the row
    for (const ry of rowYs) {
      const touching = cluster.filter((p) => approxEq(p.yMm, ry) || approxEq(p.yMm + p.hMm, ry));
      if (touching.length === 0) continue;
      const leftMost = Math.min(...touching.map((p) => p.xMm));
      const rightMost = Math.max(...touching.map((p) => p.xMm + p.wMm));

      pushUnique(safeTickLen(leftMost, ry, -1, 0, defaultLen));
      pushUnique(safeTickLen(rightMost, ry, 1, 0, defaultLen));
    }

    // If a row is narrower than maxX (e.g., last partial row), also draw crisp inner-bottom vertical ticks on the outer edges
    // already covered by topMost/bottomMost per column above; add a subtle outer L-corner hint only if minX/minY clear
    void minY;
    void maxY;
  }

  return allSegments;
}

/**
 * Evaluates packing `count` items of `(uw, uh)` into a rectangular region `(rx, ry, rw, rh)`
 * as a clean aligned row×column grid.
 */
function tryFitGridInRect(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  uw: number,
  uh: number,
  count: number,
  gap: number,
  allowRotate: boolean
): { cols: number; rows: number; rotated: boolean; usedW: number; usedH: number; placedCount: number } | null {
  const candidates: { rotated: boolean; pw: number; ph: number }[] = [
    { rotated: false, pw: uw, ph: uh },
  ];
  if (allowRotate && Math.abs(uw - uh) > 0.1) {
    candidates.push({ rotated: true, pw: uh, ph: uw });
  }

  let best: {
    cols: number;
    rows: number;
    rotated: boolean;
    usedW: number;
    usedH: number;
    placedCount: number;
    score: number;
  } | null = null;

  for (const cand of candidates) {
    if (cand.pw > rw + EPS || cand.ph > rh + EPS) continue;
    const maxCols = Math.max(0, Math.floor((rw + gap + EPS) / (cand.pw + gap)));
    const maxRows = Math.max(0, Math.floor((rh + gap + EPS) / (cand.ph + gap)));
    const capacity = maxCols * maxRows;
    if (capacity <= 0) continue;

    const placedCount = Math.min(count, capacity);
    const cols = Math.min(maxCols, placedCount);
    const rows = Math.ceil(placedCount / cols);
    const usedW = cols * cand.pw + Math.max(0, cols - 1) * gap;
    const usedH = rows * cand.ph + Math.max(0, rows - 1) * gap;
    const fillRatio = (placedCount * cand.pw * cand.ph) / Math.max(1, usedW * usedH);
    // Prefer fitting more items, then tighter height (saves shelf vertical space), then tighter fill, then unrotated
    const score =
      placedCount * 1_000_000 -
      usedH * 250 +
      fillRatio * 100 +
      (cand.rotated ? 0 : 12);

    if (!best || score > best.score) {
      best = { cols, rows, rotated: cand.rotated, usedW, usedH, placedCount, score };
    }
  }

  return best
    ? {
        cols: best.cols,
        rows: best.rows,
        rotated: best.rotated,
        usedW: best.usedW,
        usedH: best.usedH,
        placedCount: best.placedCount,
      }
    : null;
}

/**
 * Packs a group's units as a clean aligned block starting at (originX, originY).
 */
function placeAlignedBlock(
  group: UnitGroup,
  originX: number,
  originY: number,
  availW: number,
  availH: number,
  gap: number,
  allowRotate: boolean,
  clusterId: number,
  maxCount?: number
): BlockPlacementResult | null {
  const targetCount = maxCount !== undefined ? Math.min(group.units.length, maxCount) : group.units.length;
  if (targetCount <= 0) return null;

  const fit = tryFitGridInRect(
    originX,
    originY,
    availW,
    availH,
    group.w,
    group.h,
    targetCount,
    gap,
    allowRotate
  );
  if (!fit) return null;

  const pw = fit.rotated ? group.h : group.w;
  const ph = fit.rotated ? group.w : group.h;
  const placements: PhotoPlacement[] = [];
  const consumedIndices: number[] = [];

  for (let i = 0; i < fit.placedCount; i++) {
    const unit = group.units[i];
    const col = i % fit.cols;
    const row = Math.floor(i / fit.cols);
    placements.push({
      itemId: unit.itemId,
      variantId: unit.variantId,
      copyIndex: unit.copyIndex,
      clusterId,
      xMm: snap(originX + col * (pw + gap)),
      yMm: snap(originY + row * (ph + gap)),
      wMm: pw,
      hMm: ph,
      rotated: fit.rotated,
      label: unit.label,
    });
    consumedIndices.push(i);
  }

  return {
    placements,
    usedWidth: fit.usedW,
    usedHeight: fit.usedH,
    rotatedCount: fit.rotated ? fit.placedCount : 0,
    consumedIndices,
  };
}

/**
 * Attempts to tuck smaller photo groups neatly inside an empty side rectangle (like beside a partial last row).
 */
function fillSubRectCleanly(
  rect: SubRect,
  groups: UnitGroup[],
  gap: number,
  allowRotate: boolean,
  nextClusterId: () => number
): { placements: PhotoPlacement[]; rotatedCount: number } {
  const placements: PhotoPlacement[] = [];
  let rotatedCount = 0;
  let curY = rect.y;
  const endY = rect.y + rect.h;

  // Prefer groups whose full remaining count fits tightly in this cavity, or partial chunk with high fill
  const sortedCandidates = [...groups].filter((g) => g.units.length > 0);
  for (const g of sortedCandidates) {
    if (g.units.length === 0) continue;
    const availH = endY - curY;
    if (availH < Math.min(g.w, g.h) - EPS) continue;

    // Try centering vertically inside cavity if it's a single sub-block matching well
    const clusterId = nextClusterId();
    const fit = tryFitGridInRect(
      rect.x,
      curY,
      rect.w,
      availH,
      g.w,
      g.h,
      g.units.length,
      gap,
      allowRotate
    );
    if (!fit || fit.placedCount === 0) continue;

    // Center block neatly horizontally & vertically inside remaining pocket when only 1 block fits
    const padX = Math.max(0, (rect.w - fit.usedW) / 2);
    const padY =
      fit.placedCount === g.units.length && availH - fit.usedH < Math.min(g.w, g.h) + gap
        ? Math.max(0, (availH - fit.usedH) / 2)
        : 0;

    const placed = placeAlignedBlock(
      g,
      snap(rect.x + padX),
      snap(curY + padY),
      fit.usedW + 0.1,
      fit.usedH + 0.1,
      gap,
      allowRotate,
      clusterId,
      fit.placedCount
    );
    if (!placed) continue;

    placements.push(...placed.placements);
    rotatedCount += placed.rotatedCount;
    g.units.splice(0, placed.placements.length);
    curY = snap(curY + padY + placed.usedHeight + gap);
  }

  return { placements, rotatedCount };
}

/**
 * Clustered Row-Shelf + Sub-Block imposition packer:
 * - Groups identical-size items into straight, guillotine-friendly row/column blocks
 * - Sorts largest blocks first, keeping same-size groups contiguous
 * - Neatly tucks smaller photos (optionally rotated 90°) into the remaining pocket beside partial last rows
 * - Generates clean shared-channel outer crop marks for every aligned cluster
 */
function runClusteredShelfPacking(
  units: PackableUnit[],
  paperW: number,
  paperH: number,
  margin: number,
  gap: number,
  allowRotate: boolean
): {
  sheets: PackedSheet[];
  oversizedItemIds: string[];
  overallEfficiencyPct: number;
  rotatedCount: number;
} {
  const usableW = Math.max(0, paperW - margin * 2);
  const usableH = Math.max(0, paperH - margin * 2);
  const usableArea = usableW * usableH;

  const oversized = new Set<string>();
  const validUnits: PackableUnit[] = [];

  for (const u of units) {
    const fitsNormal = u.w <= usableW + EPS && u.h <= usableH + EPS;
    const fitsRotated = allowRotate && u.h <= usableW + EPS && u.w <= usableH + EPS;
    if (!fitsNormal && !fitsRotated) {
      oversized.add(u.itemId);
    } else {
      validUnits.push(u);
    }
  }

  // Group identical outer dimensions (rounded to 0.1mm) so identical sizes stay neatly aligned in one block!
  const groupMap = new Map<string, UnitGroup>();
  for (const u of validUnits) {
    const kw = Math.round(u.w * 10) / 10;
    const kh = Math.round(u.h * 10) / 10;
    const key = `${kw}x${kh}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.units.push(u);
    } else {
      groupMap.set(key, { key, w: u.w, h: u.h, units: [u] });
    }
  }

  // Order groups largest area first, then longest edge first (like print-shop reference layout)
  const groups = Array.from(groupMap.values()).sort((a, b) => {
    const areaDiff = b.w * b.h - a.w * a.h;
    if (Math.abs(areaDiff) > 0.5) return areaDiff;
    return Math.max(b.w, b.h) - Math.max(a.w, a.h);
  });

  // Extra spacing between two distinct size blocks so outer crop marks stay legible and never collide
  const blockGap = Math.max(gap + 3.2, 6.2);

  const sheets: PackedSheet[] = [];
  let totalRotated = 0;
  let clusterCounter = 1;
  const nextClusterId = () => clusterCounter++;

  while (groups.some((g) => g.units.length > 0)) {
    const sheetPlacements: PhotoPlacement[] = [];
    let curY = margin;
    const maxY = margin + usableH;
    let placedOnSheet = 0;

    while (groups.some((g) => g.units.length > 0)) {
      const activeGroup = groups.find((g) => g.units.length > 0);
      if (!activeGroup) break;

      const availH = maxY - curY;
      // Use standard gap at start of sheet, clean blockGap between distinct blocks
      if (availH < Math.min(activeGroup.w, activeGroup.h) - EPS) {
        // Try if a smaller remaining group fits cleanly below this line
        const smallerIdx = groups.findIndex(
          (g) =>
            g.units.length > 0 &&
            (g.h <= availH + EPS || (allowRotate && g.w <= availH + EPS)) &&
            (g.w <= usableW + EPS || (allowRotate && g.h <= usableW + EPS))
        );
        if (smallerIdx === -1) break;
        const smallGroup = groups[smallerIdx];
        const clusterId = nextClusterId();
        const placedSmall = placeAlignedBlock(
          smallGroup,
          margin,
          curY,
          usableW,
          availH,
          gap,
          allowRotate,
          clusterId
        );
        if (!placedSmall) break;
        sheetPlacements.push(...placedSmall.placements);
        totalRotated += placedSmall.rotatedCount;
        smallGroup.units.splice(0, placedSmall.placements.length);
        placedOnSheet += placedSmall.placements.length;
        curY = snap(curY + placedSmall.usedHeight + blockGap);
        continue;
      }

      const clusterId = nextClusterId();
      const placed = placeAlignedBlock(
        activeGroup,
        margin,
        curY,
        usableW,
        availH,
        gap,
        allowRotate,
        clusterId
      );

      if (!placed) {
        if (placedOnSheet === 0) {
          oversized.add(activeGroup.units[0].itemId);
          activeGroup.units.length = 0;
        }
        break;
      }

      sheetPlacements.push(...placed.placements);
      totalRotated += placed.rotatedCount;
      activeGroup.units.splice(0, placed.placements.length);
      placedOnSheet += placed.placements.length;

      // Inspect the last row of this block: if it is partial, tuck smaller photos into the empty right pocket!
      const blockBottomY = curY + placed.usedHeight;
      const lastRowTopY = Math.max(...placed.placements.map((p) => p.yMm));
      const lastRowItems = placed.placements.filter((p) => approxEq(p.yMm, lastRowTopY, 0.3));
      const lastRowRightX = Math.max(...lastRowItems.map((p) => p.xMm + p.wMm));
      const lastRowH = Math.max(...lastRowItems.map((p) => p.hMm));

      const pocketX = snap(lastRowRightX + blockGap);
      const pocketW = margin + usableW - pocketX;
      const otherGroups = groups.filter((g) => g.units.length > 0 && g !== activeGroup);

      if (pocketW >= 18 && otherGroups.length > 0) {
        const pocketRes = fillSubRectCleanly(
          { x: pocketX, y: lastRowTopY, w: pocketW, h: lastRowH },
          otherGroups,
          gap,
          allowRotate,
          nextClusterId
        );
        if (pocketRes.placements.length > 0) {
          sheetPlacements.push(...pocketRes.placements);
          totalRotated += pocketRes.rotatedCount;
          placedOnSheet += pocketRes.placements.length;
        }
      }

      curY = snap(blockBottomY + blockGap);
    }

    if (sheetPlacements.length === 0) {
      break;
    }

    const usedArea = sheetPlacements.reduce((sum, p) => sum + p.wMm * p.hMm, 0);
    const cutGuides = computeClusterCutGuides(sheetPlacements, paperW, paperH, margin, gap);

    sheets.push({
      sheetIndex: sheets.length,
      placements: sheetPlacements,
      cutGuides,
      usedAreaMm2: usedArea,
      usableAreaMm2: usableArea,
      efficiencyPct: usableArea > 0 ? Math.min(100, (usedArea / usableArea) * 100) : 0,
    });
  }

  const totalUsed = sheets.reduce((sum, s) => sum + s.usedAreaMm2, 0);
  const totalUsable = sheets.length * usableArea;
  const overallEfficiencyPct = totalUsable > 0 ? Math.min(100, (totalUsed / totalUsable) * 100) : 0;

  return {
    sheets,
    oversizedItemIds: Array.from(oversized),
    overallEfficiencyPct,
    rotatedCount: totalRotated,
  };
}

export function packPhotosIntoSheets(
  items: PhotoItem[],
  config: PhotoLayoutConfig
): PhotoLayoutResult {
  const { widthMm: paperWidthMm, heightMm: paperHeightMm } = getPhotoPaperDimensionsMm(config);
  const margin = Math.max(0, Math.min(40, config.marginMm));
  const gap = Math.max(0, Math.min(30, config.gapMm));

  const units: PackableUnit[] = [];
  for (const item of items) {
    const outer = getPhotoOuterBoxMm(item);
    if (item.groupMode === 'different') {
      const variants = item.variants ?? [];
      for (let i = 0; i < variants.length; i++) {
        const v = variants[i];
        if (!v?.srcDataUrl) continue;
        units.push({
          itemId: item.id,
          variantId: v.id,
          copyIndex: i,
          w: outer.widthMm,
          h: outer.heightMm,
          label: v.name || item.label,
        });
      }
    } else {
      const copies = Math.max(0, Math.min(500, Math.floor(item.copies)));
      for (let c = 0; c < copies; c++) {
        units.push({
          itemId: item.id,
          copyIndex: c,
          w: outer.widthMm,
          h: outer.heightMm,
          label: item.label,
        });
      }
    }
  }

  const primary = runClusteredShelfPacking(
    units,
    paperWidthMm,
    paperHeightMm,
    margin,
    gap,
    config.autoRotate
  );

  // Baseline without rotation for honest paper savings metric
  const baseline = config.autoRotate
    ? runClusteredShelfPacking(units, paperWidthMm, paperHeightMm, margin, gap, false)
    : primary;

  const chosen =
    config.autoRotate &&
    (baseline.sheets.length < primary.sheets.length ||
      (baseline.sheets.length === primary.sheets.length &&
        baseline.overallEfficiencyPct > primary.overallEfficiencyPct + 0.05)) &&
    baseline.oversizedItemIds.length <= primary.oversizedItemIds.length
      ? baseline
      : primary;

  const totalPlaced = chosen.sheets.reduce((sum, s) => sum + s.placements.length, 0);

  return {
    paperWidthMm,
    paperHeightMm,
    sheets: chosen.sheets,
    totalPlaced,
    totalRequested: units.length,
    oversizedItemIds: chosen.oversizedItemIds,
    overallEfficiencyPct: chosen.overallEfficiencyPct,
    wastePct: Math.max(0, 100 - chosen.overallEfficiencyPct),
    rotatedCount: chosen.rotatedCount,
    baselineSheetCount: baseline.sheets.length,
    baselineEfficiencyPct: baseline.overallEfficiencyPct,
    sheetsSaved: Math.max(0, baseline.sheets.length - chosen.sheets.length),
  };
}
