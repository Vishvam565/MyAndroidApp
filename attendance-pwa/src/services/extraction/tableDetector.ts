import type { ExtractedTableGrid, PageExtractionMode, TextCellBox } from '@/types';

function median(values: number[]): number {
  if (values.length === 0) return 12;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? 12;
}

/**
 * Groups geometric text tokens into visual table rows and columns
 * without assuming fixed grid coordinates.
 */
export function detectTableGrid(
  boxes: readonly TextCellBox[],
  pageNumber: number,
  source: PageExtractionMode,
): ExtractedTableGrid {
  if (boxes.length === 0) {
    return {
      pageNumber,
      source,
      rows: [],
      rowBoxes: [],
      columnCount: 0,
    };
  }

  const medHeight = median(boxes.map((b) => b.height));
  const rowTolerance = Math.max(8, medHeight * 0.75);
  const wordMergeGap =
    source === 'pdf-text' ? Math.max(6, medHeight * 0.65) : Math.max(12, medHeight * 1.35);

  const sortedByY = [...boxes].sort((a, b) => {
    const ay = a.y + a.height / 2;
    const by = b.y + b.height / 2;
    if (Math.abs(ay - by) <= rowTolerance) {
      return a.x - b.x;
    }
    return ay - by;
  });

  // 1. Cluster tokens into visual rows
  const rawRowClusters: { centerY: number; items: TextCellBox[] }[] = [];

  for (const box of sortedByY) {
    const boxCenterY = box.y + box.height / 2;
    const lastRow = rawRowClusters[rawRowClusters.length - 1];

    if (lastRow && Math.abs(boxCenterY - lastRow.centerY) <= rowTolerance) {
      lastRow.items.push(box);
      const count = lastRow.items.length;
      lastRow.centerY = (lastRow.centerY * (count - 1) + boxCenterY) / count;
    } else {
      rawRowClusters.push({ centerY: boxCenterY, items: [box] });
    }
  }

  // 2. Merge adjacent tokens within each row into logical table cells
  const mergedRowCells: TextCellBox[][] = [];

  for (const cluster of rawRowClusters) {
    const items = [...cluster.items].sort((a, b) => a.x - b.x);
    const cells: TextCellBox[] = [];

    for (const item of items) {
      const prev = cells[cells.length - 1];
      if (!prev) {
        cells.push({ ...item });
        continue;
      }

      const prevRight = prev.x + prev.width;
      const gap = item.x - prevRight;

      if (gap <= wordMergeGap) {
        const combinedWidth = Math.max(prev.width, item.x + item.width - prev.x);
        const minConf =
          prev.confidence !== undefined && item.confidence !== undefined
            ? Math.round((prev.confidence + item.confidence) / 2)
            : (prev.confidence ?? item.confidence);

        prev.text = `${prev.text} ${item.text}`.replace(/\s+/g, ' ').trim();
        prev.width = combinedWidth;
        prev.height = Math.max(prev.height, item.height);
        prev.confidence = minConf;
      } else {
        cells.push({ ...item });
      }
    }

    if (cells.length > 0) {
      mergedRowCells.push(cells);
    }
  }

  // 3. Infer column anchors across rows so columns align consistently
  const allCellX = mergedRowCells.flatMap((row) => row.map((cell) => cell.x)).sort((a, b) => a - b);
  const colTolerance = Math.max(24, medHeight * 2.5);
  const columnAnchors: number[] = [];

  for (const x of allCellX) {
    const lastAnchor = columnAnchors[columnAnchors.length - 1];
    if (lastAnchor === undefined || Math.abs(x - lastAnchor) > colTolerance) {
      columnAnchors.push(x);
    }
  }

  const columnCount = Math.max(columnAnchors.length, ...mergedRowCells.map((row) => row.length));

  const alignedRows: string[][] = mergedRowCells.map((row) => {
    if (columnAnchors.length <= 1) {
      return row.map((cell) => cell.text);
    }

    const rowArr = new Array<string>(columnAnchors.length).fill('');
    for (const cell of row) {
      let bestCol = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let c = 0; c < columnAnchors.length; c += 1) {
        const anchor = columnAnchors[c] ?? 0;
        const dist = Math.abs(cell.x - anchor);
        if (dist < bestDist) {
          bestDist = dist;
          bestCol = c;
        }
      }
      rowArr[bestCol] = rowArr[bestCol] ? `${rowArr[bestCol]} ${cell.text}` : cell.text;
    }
    return rowArr;
  });

  return {
    pageNumber,
    source,
    rows: alignedRows,
    rowBoxes: mergedRowCells,
    columnCount,
  };
}
