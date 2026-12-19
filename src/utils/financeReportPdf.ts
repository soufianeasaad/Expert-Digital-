import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AgencySettings, FinanceResponse } from '../types';
import { formatDateFr } from './format';

function formatMoneyPdf(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const [intPart, decPart] = abs.toFixed(2).split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${spacedInt},${decPart} €`;
}

export function exportFinanceReportPdf(
  data: FinanceResponse,
  settings: AgencySettings | null
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const companyName = settings?.companyName || 'Expert Digital';
  const companyAddress = settings?.address || '28 Avenue des Champs-Élysées, 75008 Paris';
  const companyEmail = settings?.email || 'contact@expertdigital.fr';
  const companyPhone = settings?.phone || '+33 1 86 95 42 10';
  const todayIso = new Date().toISOString().slice(0, 10);

  // Header Banner (Midnight Navy + Electric Blue accent)
  doc.setFillColor(11, 18, 33);
  doc.rect(0, 0, 210, 40, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 40, 210, 1.5, 'F');

  let titleOffsetX = 14;
  if (settings?.logoUrl && /^data:image\/(png|jpeg|jpg|webp);base64,/.test(settings.logoUrl)) {
    try {
      const format = settings.logoUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(settings.logoUrl, format, 14, 11, 15, 15);
      titleOffsetX = 33;
    } catch {
      // Fallback cleanly without logo
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(companyName, titleOffsetX, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(companyAddress, titleOffsetX, 24.5);
  doc.text(`${companyEmail}  |  ${companyPhone}`, titleOffsetX, 30.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('RAPPORT FINANCIER', 196, 17, { align: 'right' });

  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text(data.period.label, 196, 24, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Du ${formatDateFr(data.period.startDate)} au ${formatDateFr(data.period.endDate)}`,
    196,
    30.5,
    { align: 'right' }
  );

  // KPI Summary Cards
  const { summary } = data;
  const cards = [
    {
      label: 'REVENUS VALIDÉS',
      value: formatMoneyPdf(summary.totalRevenues),
      sub: `Paiements : ${formatMoneyPdf(summary.paymentsRevenue)}`,
      color: [5, 150, 105] as [number, number, number],
      bg: [236, 253, 245] as [number, number, number],
      border: [167, 243, 208] as [number, number, number],
    },
    {
      label: 'DÉPENSES VALIDÉES',
      value: formatMoneyPdf(summary.totalExpenses),
      sub: `En attente : ${formatMoneyPdf(summary.pendingExpenses)}`,
      color: [190, 18, 60] as [number, number, number],
      bg: [255, 241, 242] as [number, number, number],
      border: [254, 205, 211] as [number, number, number],
    },
    {
      label: 'BÉNÉFICE NET',
      value: formatMoneyPdf(summary.netProfit),
      sub: `${summary.entriesCount} opération${summary.entriesCount > 1 ? 's' : ''}`,
      color: (summary.netProfit >= 0 ? [37, 99, 235] : [190, 18, 60]) as [number, number, number],
      bg: [239, 246, 255] as [number, number, number],
      border: [191, 219, 254] as [number, number, number],
    },
    {
      label: 'MARGE NETTE',
      value: summary.profitMargin !== null ? `${summary.profitMargin.toFixed(1).replace('.', ',')} %` : '—',
      sub: `Masse sal. est. : ${formatMoneyPdf(summary.monthlyPayrollEstimate)}/m`,
      color: [15, 23, 42] as [number, number, number],
      bg: [248, 250, 252] as [number, number, number],
      border: [226, 232, 240] as [number, number, number],
    },
  ];

  const cardWidth = 43.5;
  const gap = 2.6;
  cards.forEach((c, idx) => {
    const x = 14 + idx * (cardWidth + gap);
    doc.setFillColor(...c.bg);
    doc.setDrawColor(...c.border);
    doc.roundedRect(x, 49, cardWidth, 22, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 3.5, 55);

    doc.setFontSize(10.5);
    doc.setTextColor(...c.color);
    doc.text(c.value, x + 3.5, 62.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(c.sub, x + 3.5, 67.8);
  });

  // Monthly Summary Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Synthèse mensuelle', 14, 82);

  autoTable(doc, {
    startY: 85,
    head: [['Mois', 'Revenus validés', 'Dépenses validées', 'Bénéfice net', 'Trésorerie cumulée']],
    body: data.monthlySeries.map((m) => [
      m.month,
      formatMoneyPdf(m.revenus),
      formatMoneyPdf(m.depenses),
      formatMoneyPdf(m.benefice),
      formatMoneyPdf(m.tresorerieCumulee),
    ]),
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [11, 18, 33],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  // Expense Category Breakdown
  const afterMonthlyY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
  let nextY = afterMonthlyY + 9;

  if (data.expensesByCategory.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Répartition des dépenses par catégorie', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Catégorie', 'Montant', 'Part']],
      body: data.expensesByCategory.map((cat) => [
        cat.category,
        formatMoneyPdf(cat.amount),
        `${cat.percentage.toFixed(1).replace('.', ',')} %`,
      ]),
      styles: {
        fontSize: 8.5,
        cellPadding: 2.4,
        textColor: [30, 41, 59],
      },
      headStyles: {
        fillColor: [37, 99, 235],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
      },
      margin: { left: 14, right: 14 },
    });

    nextY =
      ((doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 30) +
      9;
  }

  // Ledger Table
  if (nextY > 235) {
    doc.addPage();
    nextY = 20;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Journal des opérations financières', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Date', 'Libellé', 'Catégorie', 'Type', 'Statut', 'Source', 'Montant']],
    body: data.entries.map((entry) => [
      formatDateFr(entry.date),
      entry.title + (entry.counterparty ? `\n${entry.counterparty}` : ''),
      entry.category,
      entry.type,
      entry.status,
      entry.source === 'payment' ? 'Auto' : 'Manuel',
      `${entry.type === 'Revenu' ? '+' : '-'}${formatMoneyPdf(entry.amount)}`,
    ]),
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 18, 33],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { cellWidth: 48 },
      2: { cellWidth: 30 },
      3: { cellWidth: 18 },
      4: { cellWidth: 19 },
      5: { cellWidth: 16 },
      6: { halign: 'right', cellWidth: 30, fontStyle: 'bold' },
    },
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 6) {
        const val = String(hookData.cell.raw ?? '');
        hookData.cell.styles.textColor = val.startsWith('+') ? [5, 150, 105] : [190, 18, 60];
      }
    },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 282, 196, 282);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${companyName} — Rapport financier généré le ${formatDateFr(todayIso)} — Note : la masse salariale mensuelle (${formatMoneyPdf(summary.monthlyPayrollEstimate)}) est informative et non déduite automatiquement.`,
      14,
      287
    );
    doc.text(`Page ${i}/${pageCount}`, 196, 287, { align: 'right' });
  }

  doc.save(`rapport-financier-${data.period.startDate}-${data.period.endDate}.pdf`);
}
