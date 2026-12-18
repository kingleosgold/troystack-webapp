import type { Holding, Metal } from '../types/holding';
import { METALS } from './metals';
import { lineCostBasis, lineOz, lineValue, type SpotMap } from './stackMath';
import { formatDate, formatTimeET, todayET } from './text';

/** One holding as the printed report lists it. */
export interface ReportRow {
  id: string;
  metal: Metal;
  name: string;
  quantity: number;
  oz: number;
  purchaseDate: string;
  dealer: string;
  /** The line's cost basis, the same figure My Stack shows on the line. 0 when not recorded. */
  cost: number;
  value: number;
  /** null when no cost was recorded, so the report doesn't call the whole value a gain. */
  gain: number | null;
}

/**
 * The report's holdings, grouped gold, silver, platinum, palladium and by
 * value within each metal, valued with the same line math My Stack uses.
 */
export function reportRows(holdings: Holding[], spot: SpotMap): ReportRow[] {
  const order = (m: Metal) => METALS.indexOf(m);
  return holdings
    .filter((h) => order(h.metal) >= 0)
    .map((h) => {
      const value = lineValue(h, spot);
      const cost = lineCostBasis(h);
      return {
        id: h.id,
        metal: h.metal,
        name: h.type,
        quantity: h.quantity || 0,
        oz: lineOz(h),
        purchaseDate: h.purchaseDate || '',
        dealer: h.dealer || '',
        cost,
        value,
        gain: cost > 0 ? value - cost : null,
      };
    })
    .sort((a, b) => order(a.metal) - order(b.metal) || b.value - a.value);
}

/** The page title while printing, which most browsers use as the PDF's file name. */
export function reportTitle(now = new Date()): string {
  return `TroyStack stack report ${todayET(now)}`;
}

/** "Prepared December 18, 2026, 8:42 AM ET", with the full date so a paper copy keeps it. */
export function preparedLine(now = new Date()): string {
  return `Prepared ${formatDate(now)}, ${formatTimeET(now)}`;
}
