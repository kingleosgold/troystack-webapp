import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { Holding, Metal } from '../types/holding';
import type { StackTotals } from '../lib/stackMath';
import { METAL_LABEL } from '../lib/metals';
import { money, oz as fmtOz, signedMoney, signedPercent, num } from '../lib/format';
import { formatDate, whenET } from '../lib/text';
import { reportRows, reportTitle } from '../lib/stackReport';
import { priceSourceLine } from '../lib/priceSource';
import type { SpotMap } from '../hooks/queries';

function shortDate(ymd: string): string {
  return ymd ? formatDate(`${ymd}T12:00:00Z`, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

/**
 * A plain, printable copy of the stack. It's hidden on screen and is the only
 * thing on the page when printing, so the browser's "Save as PDF" makes a
 * clean report. My Stack mounts it only once every metal held has a live
 * price, so no line is valued at zero.
 */
export function StackReport({ holdings, totals, spot, metals }: { holdings: Holding[]; totals: StackTotals; spot: SpotMap; metals: Metal[] }) {
  // Most browsers name the saved PDF after the page title, so it carries the
  // date while printing and goes back after.
  useEffect(() => {
    let saved: string | null = null;
    const before = () => {
      saved = document.title;
      document.title = reportTitle();
    };
    const after = () => {
      if (saved !== null) document.title = saved;
      saved = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      after();
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const rows = reportRows(holdings, spot.prices);
  const source = spot.data ? priceSourceLine(spot.data) : '';
  const prepared = whenET(new Date());

  return createPortal(
    <div className="print-report">
      <header className="pr-head">
        <div>
          <div className="pr-brand">TroyStack</div>
          <h1>Stack report</h1>
        </div>
        <div className="pr-meta">Prepared {prepared}</div>
      </header>

      <section className="pr-summary">
        <div>
          <div className="pr-label">Total value</div>
          <div className="pr-big">{money(totals.value)}</div>
        </div>
        <div>
          <div className="pr-label">Paid</div>
          <div className="pr-num">{money(totals.cost)}</div>
        </div>
        <div>
          <div className="pr-label">Gain</div>
          <div className="pr-num">
            {signedMoney(totals.gain)} ({signedPercent(totals.gainPct)})
          </div>
        </div>
        <div>
          <div className="pr-label">Holdings</div>
          <div className="pr-num">{totals.count}</div>
        </div>
      </section>

      <h2>By metal</h2>
      <table>
        <thead>
          <tr>
            <th>Metal</th>
            <th className="r">Troy oz</th>
            <th className="r">Spot / oz</th>
            <th className="r">Value</th>
            <th className="r">Paid</th>
            <th className="r">Gain</th>
          </tr>
        </thead>
        <tbody>
          {metals.map((m) => {
            const t = totals.byMetal[m];
            return (
              <tr key={m}>
                <td>{METAL_LABEL[m]}</td>
                <td className="r">{num(t.oz, 3)}</td>
                <td className="r">{money(spot.prices[m])}</td>
                <td className="r">{money(t.value)}</td>
                <td className="r">{money(t.cost)}</td>
                <td className="r">{t.cost > 0 ? `${signedMoney(t.gain)} (${signedPercent(t.gainPct, 1)})` : 'Not recorded'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Holdings</h2>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Metal</th>
            <th className="r">Qty</th>
            <th className="r">Troy oz</th>
            <th>Bought</th>
            <th className="r">Paid</th>
            <th className="r">Value</th>
            <th className="r">Gain</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                {r.name}
                {r.dealer && <div className="pr-sub">{r.dealer}</div>}
              </td>
              <td>{METAL_LABEL[r.metal]}</td>
              <td className="r">{num(r.quantity, 2)}</td>
              <td className="r">{fmtOz(r.oz).replace(/ oz$/, '')}</td>
              <td>{shortDate(r.purchaseDate)}</td>
              <td className="r">{r.cost > 0 ? money(r.cost) : 'Not recorded'}</td>
              <td className="r">{money(r.value)}</td>
              <td className="r">{r.gain === null ? '' : signedMoney(r.gain)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="pr-foot">
        <p>Values are at spot, before any dealer's buy price or premium. {source}</p>
        <p>Made with TroyStack at troystack.com. Not financial advice.</p>
      </footer>
    </div>,
    document.body,
  );
}
