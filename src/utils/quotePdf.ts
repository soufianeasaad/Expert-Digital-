import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AgencySettings, Quote } from '../types';
import { formatDateFr } from './format';

function formatMoneyPdf(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  // Format with regular spaces so jsPDF built-in Helvetica renders crisply without narrow NBSP glitches
  const [intPart, decPart] = safe.toFixed(2).split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spacedInt},${decPart} €`;
}

export function exportQuotePdf(quote: Quote, settings: AgencySettings | null): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const companyName = settings?.companyName || 'Expert Digital';
  const companyAddress = settings?.address || '28 Avenue des Champs-Élysées, 75008 Paris';
  const companyEmail = settings?.email || 'contact@expertdigital.fr';
  const companyPhone = settings?.phone || '+33 1 86 95 42 10';

  // Header Banner (Midnight Navy)
  doc.setFillColor(11, 18, 33);
  doc.rect(0, 0, 210, 40, 'F');

  // Subtle Electric Blue bottom accent line
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 40, 210, 1.5, 'F');

  // Optional logo image if data URL
  let titleOffsetX = 14;
  if (settings?.logoUrl && /^data:image\/(png|jpeg|jpg|webp);base64,/.test(settings.logoUrl)) {
    try {
      const format = settings.logoUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(settings.logoUrl, format, 14, 11, 16, 16);
      titleOffsetX = 34;
    } catch {
      // Fallback gracefully without logo image
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(companyName, titleOffsetX, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(companyAddress, titleOffsetX, 25);
  doc.text(`${companyEmail}  |  ${companyPhone}`, titleOffsetX, 31);

  // Right side: DEVIS + Number
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('DEVIS', 196, 18, { align: 'right' });

  doc.setFontSize(10.5);
  doc.setTextColor(147, 197, 253);
  doc.text(quote.quoteNumber, 196, 26, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Statut : ${quote.status}`, 196, 32, { align: 'right' });

  // Client & Dates Metadata Boxes
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 50, 108, 34, 2, 2, 'FD');
  doc.roundedRect(128, 50, 68, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('DESTINATAIRE', 19, 57);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(quote.clientName, 19, 64);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  let clientY = 69.5;
  if (quote.clientContact) {
    doc.text(`À l'attention de : ${quote.clientContact}`, 19, clientY);
    clientY += 4.8;
  }
  if (quote.clientAddress) {
    const addrLines = doc.splitTextToSize(quote.clientAddress, 98);
    doc.text(addrLines[0], 19, clientY);
    clientY += 4.8;
  }
  if (quote.clientEmail) {
    doc.text(quote.clientEmail, 19, clientY);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('INFORMATIONS', 133, 57);

  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.text('Date d’émission :', 133, 64.5);
  doc.setFont('helvetica', 'bold');
  doc.text(formatDateFr(quote.issueDate), 191, 64.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Valable jusqu’au :', 133, 71);
  doc.setFont('helvetica', 'bold');
  doc.text(formatDateFr(quote.validUntil), 191, 71, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Devise :', 133, 77.5);
  doc.setFont('helvetica', 'bold');
  doc.text('EUR (€)', 191, 77.5, { align: 'right' });

  // Line Items Table
  autoTable(doc, {
    startY: 93,
    margin: { left: 14, right: 14 },
    head: [['Description de la prestation', 'Qté', 'Prix unitaire HT', 'Total HT']],
    body: quote.items.map((item) => [
      item.description,
      String(item.quantity),
      formatMoneyPdf(item.unitPrice),
      formatMoneyPdf(item.quantity * item.unitPrice),
    ]),
    styles: {
      fontSize: 9,
      cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [11, 18, 33],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 102 },
      1: { cellWidth: 18, halign: 'right' },
      2: { cellWidth: 31, halign: 'right' },
      3: { cellWidth: 31, halign: 'right', fontStyle: 'bold' },
    },
  });

  const lastTableY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 160;
  let currentY = lastTableY + 8;

  if (currentY > 225) {
    doc.addPage();
    currentY = 20;
  }

  // Totals Summary Box (Right)
  const taxableBase = Math.max(0, quote.subtotalHT - quote.discountAmount);
  const boxX = 118;
  const boxW = 78;
  let rowY = currentY + 7;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  const summaryH = quote.discountRate > 0 ? 44 : 33;
  doc.roundedRect(boxX, currentY, boxW, summaryH, 2, 2, 'FD');

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Sous-total HT', boxX + 5, rowY);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(quote.subtotalHT), boxX + boxW - 5, rowY, { align: 'right' });
  rowY += 7;

  if (quote.discountRate > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`Remise (${quote.discountRate}%)`, boxX + 5, rowY);
    doc.setTextColor(190, 18, 60);
    doc.text(`- ${formatMoneyPdf(quote.discountAmount)}`, boxX + boxW - 5, rowY, {
      align: 'right',
    });
    rowY += 7;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Net commercial HT', boxX + 5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoneyPdf(taxableBase), boxX + boxW - 5, rowY, { align: 'right' });
    rowY += 7;
  }

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(`TVA (${quote.taxRate}%)`, boxX + 5, rowY);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(quote.taxAmount), boxX + boxW - 5, rowY, { align: 'right' });
  rowY += 4.5;

  // Highlighted Total TTC band
  doc.setFillColor(37, 99, 235);
  doc.roundedRect(boxX, rowY, boxW, 11.5, 1.5, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('TOTAL TTC', boxX + 5, rowY + 7.5);
  doc.text(formatMoneyPdf(quote.totalTTC), boxX + boxW - 5, rowY + 7.5, { align: 'right' });

  // Payment Terms & Notes (Left side)
  let leftY = currentY + 5;
  if (quote.paymentTerms) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Conditions de règlement', 14, leftY);
    leftY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const termsLines = doc.splitTextToSize(quote.paymentTerms, 96);
    doc.text(termsLines, 14, leftY);
    leftY += termsLines.length * 4.2 + 5;
  }

  if (quote.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Notes & précisions', 14, leftY);
    leftY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const noteLines = doc.splitTextToSize(quote.notes, 96);
    doc.text(noteLines, 14, leftY);
  }

  // Signature block
  const sigY = Math.max(currentY + summaryH + 14, leftY + 18, 226);
  if (sigY < 265) {
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, sigY, 88, 28, 2, 2, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Bon pour accord (Signature & cachet client)', 18, sigY + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Date : ____ / ____ / ________', 18, sigY + 13);
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(14, 281, 196, 281);
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${companyName} — Devis ${quote.quoteNumber} émis le ${formatDateFr(quote.issueDate)} — Document commercial`,
    105,
    287,
    { align: 'center' }
  );

  doc.save(`${quote.quoteNumber}-${quote.clientName.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`);
}
