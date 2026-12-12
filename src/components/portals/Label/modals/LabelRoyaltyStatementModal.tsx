import React, { useMemo, useState } from 'react';
import { X, Printer, Copy, Check, Download, FileText, Building2 } from 'lucide-react';
import { LabelRosterBand } from '../../../../services/labelService';
import { useLocalePreferences, formatCurrency, normalizeCurrencyCode } from '../../../../utils/localePreferences';

export interface RoyaltyStatementTransaction {
  id: string;
  bandId: string;
  bandName: string;
  source: string;
  category?: string;
  entryType?: 'income' | 'expense';
  gross: number;
  timestamp: string;
  splitPct: number;
  recoupApplied?: number;
  recoupmentBalanceAfter?: number;
  status?: string;
}

interface LabelRoyaltyStatementModalProps {
  band: LabelRosterBand | null;
  onClose: () => void;
  labelName: string;
  labelLogoUrl?: string;
  labelLegalEntity?: string;
  labelHeadquarters?: string;
  labelEin?: string;
  bandEin?: string;
  transactions: RoyaltyStatementTransaction[];
  showLocalToast?: (msg: string) => void;
  currency?: string;
}

export const LabelRoyaltyStatementModal: React.FC<LabelRoyaltyStatementModalProps> = ({
  band,
  onClose,
  labelName,
  labelLogoUrl,
  labelLegalEntity = 'LLC',
  labelHeadquarters,
  labelEin,
  bandEin,
  transactions,
  showLocalToast,
  currency,
}) => {
  const { prefs: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(currency || localePrefs.currency);
  const fmtMoney = (val: number) => formatCurrency(val, activeCurrency);
  const [copied, setCopied] = useState(false);

  const summary = useMemo(() => {
    if (!band) return null;
    const bandTxns = transactions.filter((t) => t.bandId === band.id);
    const incomeTxns = bandTxns.filter((t) => (t.entryType || 'income') !== 'expense');
    const expenseTxns = bandTxns.filter((t) => t.entryType === 'expense');

    const grossIncome = incomeTxns.reduce((sum, t) => sum + Math.abs(Number(t.gross || 0)), 0);
    const totalExpensesLogged = expenseTxns.reduce((sum, t) => sum + Math.abs(Number(t.gross || 0)), 0);
    const artistGrossShare = incomeTxns.reduce(
      (sum, t) => sum + Math.abs(Number(t.gross || 0)) * ((t.splitPct ?? band.revenue_split) / 100),
      0
    );
    const totalRecoupedFromTxns = incomeTxns.reduce(
      (sum, t) => sum + Math.max(0, Number(t.recoupApplied || 0)),
      0
    );

    const totalAdvance = Math.max(
      Number(band.advance_amount || 0),
      Number(band.unrecouped_balance || 0) + Number(band.recouped_amount || 0)
    );
    const unrecoupedBalance = Math.max(0, Number(band.unrecouped_balance || 0));
    const recoupedTotal = Math.max(totalRecoupedFromTxns, Math.max(0, totalAdvance - unrecoupedBalance));
    const pendingPayout = Math.max(0, Number(band.pending_ledger || 0));

    const statementDate = new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    const quarterNum = Math.floor(new Date().getMonth() / 3) + 1;
    const periodLabel = `Q${quarterNum} ${new Date().getFullYear()} · YTD`;

    return {
      bandTxns,
      grossIncome,
      totalExpensesLogged,
      artistGrossShare,
      totalAdvance,
      unrecoupedBalance,
      recoupedTotal,
      pendingPayout,
      statementDate,
      periodLabel,
    };
  }, [band, transactions]);

  if (!band || !summary) return null;

  const buildPrintableHtml = () => {
    const rowsHtml =
      summary.bandTxns.length === 0
        ? `<tr><td colspan="5" style="padding:16px;text-align:center;color:#666;">No ledger transactions recorded for this period.</td></tr>`
        : summary.bandTxns
            .map((t) => {
              const isExp = t.entryType === 'expense';
              const amt = Math.abs(Number(t.gross || 0));
              const artistShare = isExp ? 0 : amt * ((t.splitPct ?? band.revenue_split) / 100);
              const recouped = Number(t.recoupApplied || 0);
              return `<tr>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;font-family:monospace;">${t.timestamp}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;"><strong>${t.category || t.source}</strong><br/><span style="font-size:11px;color:#666;">${t.id}</span></td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;">${isExp ? 'Recoupable Expense' : `Income (${t.splitPct ?? band.revenue_split}% Split)`}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;">${isExp ? '-' : '+'}${fmtMoney(amt)}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;">${
                  isExp
                    ? 'Added to Advance'
                    : recouped > 0
                    ? `${fmtMoney(Math.max(0, artistShare - recouped))} (${fmtMoney(recouped)} rec.)`
                    : `${fmtMoney(artistShare)}`
                }</td>
              </tr>`;
            })
            .join('');

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Royalty Statement - ${band.name} (${summary.periodLabel})</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; padding: 36px; max-width: 840px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #f97316; padding-bottom: 18px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; background: #f9fafb; }
  .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; font-weight: 700; }
  .val { font-size: 18px; font-weight: 800; margin-top: 4px; font-family: monospace; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; padding: 8px; border-bottom: 2px solid #111827; }
</style>
</head>
<body>
  <div class="header">
    <div style="display:flex;align-items:center;gap:14px;">
      ${labelLogoUrl ? `<img src="${labelLogoUrl}" alt="${labelName}" style="width:52px;height:52px;border-radius:8px;object-fit:cover;border:1px solid #e5e7eb;" />` : ''}
      <div>
        <div style="font-size:20px;font-weight:900;letter-spacing:0.04em;text-transform:uppercase;">${labelName}</div>
        <div style="font-size:11px;color:#4b5563;">${labelLegalEntity.replace(/_/g, ' ')}${labelHeadquarters ? ` · ${labelHeadquarters}` : ''}${labelEin ? ` · Tax ID ${labelEin}` : ''}</div>
      </div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:12px;font-weight:800;color:#ea580c;text-transform:uppercase;letter-spacing:0.08em;">Official Royalty Statement (${activeCurrency})</div>
      <div style="font-size:12px;color:#374151;margin-top:2px;">Period: ${summary.periodLabel}</div>
      <div style="font-size:11px;color:#6b7280;">Issued: ${summary.statementDate}</div>
    </div>
  </div>

  <div style="display:flex;justify-content:space-between;margin-bottom:20px;font-size:12px;background:#f9fafb;padding:12px 16px;border-radius:8px;border:1px solid #e5e7eb;">
    <div>
      <div class="label">Payee / Artist</div>
      <div style="font-weight:800;font-size:15px;margin-top:2px;">${band.name}</div>
      <div style="color:#4b5563;">Imprint: ${band.imprint || labelName} · Cat: ${band.active_lp || 'N/A'}</div>
    </div>
    <div style="text-align:right;">
      <div class="label">Contract Split Terms</div>
      <div style="font-weight:700;margin-top:2px;">${band.revenue_split}% Physical / ${band.digital_split ?? 70}% Digital</div>
      <div style="color:#4b5563;">Artist Tax ID / VAT / EIN: ${bandEin || 'Not on file'}</div>
    </div>
  </div>

  <div class="grid">
    <div class="card"><div class="label">Gross Revenue</div><div class="val">${fmtMoney(summary.grossIncome)}</div></div>
    <div class="card"><div class="label">Advance Recouped</div><div class="val">${fmtMoney(summary.recoupedTotal)}</div></div>
    <div class="card"><div class="label">Unrecouped Balance</div><div class="val" style="color:#ea580c;">${fmtMoney(summary.unrecoupedBalance)}</div></div>
    <div class="card"><div class="label">Net Payable Due</div><div class="val" style="color:#059669;">${fmtMoney(summary.pendingPayout)}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Source / Entry ID</th>
        <th>Classification</th>
        <th style="text-align:right;">Gross</th>
        <th style="text-align:right;">Artist Net</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;
  };

  const handlePrintStatement = () => {
    try {
      const html = buildPrintableHtml();
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {}
          setTimeout(() => {
            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
          }, 1200);
        }, 250);
      }
      showLocalToast?.(`PREPARED PRINT / PDF ROYALTY STATEMENT FOR ${band.name.toUpperCase()}`);
    } catch {
      showLocalToast?.('Unable to launch print preview in this browser.');
    }
  };

  const handleDownloadHtmlStatement = () => {
    const html = buildPrintableHtml();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeBand = band.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.download = `royalty-statement-${safeBand}-${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showLocalToast?.(`DOWNLOADED ROYALTY STATEMENT FOR ${band.name.toUpperCase()}`);
  };

  const handleCopyTextSummary = async () => {
    const lines = [
      `OFFICIAL ROYALTY STATEMENT — ${labelName.toUpperCase()} (${activeCurrency})`,
      `Artist: ${band.name} | Period: ${summary.periodLabel} | Issued: ${summary.statementDate}`,
      `Split Terms: ${band.revenue_split}% Physical / ${band.digital_split ?? 70}% Digital`,
      `----------------------------------------`,
      `Gross Revenue:      ${fmtMoney(summary.grossIncome)}`,
      `Artist Share:       ${fmtMoney(summary.artistGrossShare)}`,
      `Total Advance:      ${fmtMoney(summary.totalAdvance)}`,
      `Recouped to Date:   ${fmtMoney(summary.recoupedTotal)}`,
      `Unrecouped Balance: ${fmtMoney(summary.unrecoupedBalance)}`,
      `Net Payable Due:    ${fmtMoney(summary.pendingPayout)}`,
      `----------------------------------------`,
      `Ledger Entries (${summary.bandTxns.length}):`,
      ...summary.bandTxns.map(
        (t) =>
          `• ${t.timestamp} | ${t.category || t.source} | ${t.entryType === 'expense' ? '-' : '+'}${fmtMoney(Math.abs(Number(t.gross || 0)))}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      showLocalToast?.(`COPIED ${band.name.toUpperCase()} ROYALTY SUMMARY`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showLocalToast?.('Clipboard unavailable.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[99995] bg-black/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] bg-[#060608] border border-[#f97316]/60 rounded-2xl shadow-[0_0_40px_rgba(249,115,22,0.18)] flex flex-col overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#f97316] via-amber-400 to-[#f97316]" />

        {/* Modal Top Bar */}
        <div className="px-5 py-4 border-b border-zinc-800/90 flex items-center justify-between gap-3 bg-zinc-950/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#f97316]/15 border border-[#f97316]/40 flex items-center justify-center overflow-hidden shrink-0">
              {labelLogoUrl ? (
                <img
                  src={labelLogoUrl}
                  alt={labelName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <FileText className="w-5 h-5 text-[#f97316]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-mono font-black text-[#f97316] uppercase tracking-widest">
                Official Artist Royalty Statement
              </div>
              <h3 className="text-sm sm:text-base font-mono font-black text-white uppercase truncate">
                {band.name} · {summary.periodLabel}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-[#f97316] text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Close royalty statement"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Statement Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 font-mono">
          {/* Issuer & Payee Header */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-black border border-zinc-800/80 rounded-xl p-4">
            <div className="space-y-1">
              <div className="text-[10px] text-zinc-500 uppercase tracking-widest flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#f97316]" /> Issuing Record Label
              </div>
              <div className="text-xs font-black text-white uppercase">{labelName}</div>
              <div className="text-[10px] text-zinc-400">
                {labelLegalEntity.replace(/_/g, ' ')}
                {labelHeadquarters ? ` · ${labelHeadquarters}` : ''}
                {labelEin ? ` · Tax ID ${labelEin}` : ''}
              </div>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="text-[10px] text-zinc-500 uppercase tracking-widest">
                Payee &amp; Contract Split
              </div>
              <div className="text-xs font-black text-[#fb923c] uppercase">
                {band.revenue_split}% Physical / {band.digital_split ?? 70}% Digital
              </div>
              <div className="text-[10px] text-zinc-400">
                Issued {summary.statementDate} · Tax ID / VAT: {bandEin || 'Not on file'}
              </div>
            </div>
          </div>

          {/* 4-Column Financial Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-black border border-zinc-800 rounded-xl p-3">
              <div className="text-[9.5px] text-zinc-500 uppercase tracking-wider">Gross Revenue</div>
              <div className="text-base font-black text-white tabular-nums mt-1">
                {fmtMoney(summary.grossIncome)}
              </div>
            </div>
            <div className="bg-black border border-zinc-800 rounded-xl p-3">
              <div className="text-[9.5px] text-zinc-500 uppercase tracking-wider">Recouped</div>
              <div className="text-base font-black text-amber-300 tabular-nums mt-1">
                {fmtMoney(summary.recoupedTotal)}
              </div>
            </div>
            <div className="bg-black border border-[#f97316]/35 rounded-xl p-3">
              <div className="text-[9.5px] text-zinc-500 uppercase tracking-wider">Unrecouped Adv.</div>
              <div className="text-base font-black text-[#fb923c] tabular-nums mt-1">
                {fmtMoney(summary.unrecoupedBalance)}
              </div>
            </div>
            <div className="bg-black border border-[#10b981]/40 rounded-xl p-3">
              <div className="text-[9.5px] text-zinc-500 uppercase tracking-wider">Net Payable Due</div>
              <div className="text-base font-black text-[#10b981] tabular-nums mt-1">
                {fmtMoney(summary.pendingPayout)}
              </div>
            </div>
          </div>

          {/* Itemized Ledger Table */}
          <div className="bg-black border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-[10px] uppercase tracking-widest">
              <span className="text-[#f97316] font-black">Itemized Ledger Activity</span>
              <span className="text-zinc-500 tabular-nums">{summary.bandTxns.length} Entries</span>
            </div>

            {summary.bandTxns.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No transactions logged for {band.name} in this period yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-zinc-900 text-[9.5px] text-zinc-500 uppercase">
                      <th className="py-2.5 px-3">Date / Source</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3 text-right">Gross</th>
                      <th className="py-2.5 px-3 text-right">Artist Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/80">
                    {summary.bandTxns.map((t, idx) => {
                      const isExp = t.entryType === 'expense';
                      const amt = Math.abs(Number(t.gross || 0));
                      const share = isExp ? 0 : amt * ((t.splitPct ?? band.revenue_split) / 100);
                      const rec = Number(t.recoupApplied || 0);
                      return (
                        <tr key={`${t.id}-${idx}`} className="hover:bg-zinc-950/60">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-zinc-100">{t.category || t.source}</div>
                            <div className="text-[9.5px] text-zinc-500">
                              {t.timestamp} · {t.id}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-[10px] text-zinc-400">
                            {isExp ? 'Recoupable Expense' : `${t.splitPct ?? band.revenue_split}% Split`}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${isExp ? 'text-rose-400' : 'text-zinc-200'}`}>
                            {isExp ? '-' : '+'}{fmtMoney(amt)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {isExp ? (
                              <span className="text-[#fb923c] text-[10px]">+Advance</span>
                            ) : (
                              <div>
                                <div className="font-bold text-[#10b981]">
                                  {fmtMoney(Math.max(0, share - rec))}
                                </div>
                                {rec > 0 && (
                                  <div className="text-[9px] text-amber-400">
                                    {fmtMoney(rec)} recouped
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-zinc-950/90 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyTextSummary}
            className="px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#10b981]" /> : <Copy className="w-3.5 h-3.5 text-[#f97316]" />}
            <span>{copied ? 'COPIED' : 'COPY SUMMARY'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadHtmlStatement}
            className="px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-[#f97316]/40 text-[#fb923c] text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>DOWNLOAD STATEMENT</span>
          </button>
          <button
            type="button"
            onClick={handlePrintStatement}
            className="px-4 py-2 rounded-lg bg-[#f97316] hover:bg-[#fb923c] text-black text-[10px] font-mono font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-[0_0_16px_rgba(249,115,22,0.35)] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>PRINT / SAVE PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
};
