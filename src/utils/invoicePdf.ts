import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AgencySettings, Invoice } from '../types';
import { formatDateFr } from './format';

function formatMoneyPdf(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  // Regular spaces prevent narrow NBSP rendering issues in jsPDF Helvetica
  const [intPart, decPart] = safe.toFixed(2).split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spacedInt},${decPart} €`;
}

export function exportInvoicePdf(invoice: Invoice, settings: AgencySettings | null): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const companyName = settings?.companyName || 'Expert Digital';
  const companyAddress = settings?.address || '28 Avenue des Champs-Élysées, 75008 Paris';
  const companyEmail = settings?.email || 'contact@expertdigital.fr';
  const companyPhone = settings?.phone || '+33 1 86 95 42 10';

  // Header Banner (Midnight Navy)
  doc.setFillColor(11, 18, 33);
  doc.rect(0, 0, 210, 42, 'F');

  // Electric Blue bottom accent line
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 42, 210, 1.5, 'F');

  // Optional logo from settings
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

  // Right side: FACTURE + Number + Status
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('FACTURE', 196, 18, { align: 'right' });

  doc.setFontSize(10.5);
  doc.setTextColor(147, 197, 253);
  doc.text(invoice.invoiceNumber, 196, 26, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const statusLine = invoice.sourceQuoteNumber
    ? `Statut : ${invoice.status}  |  Devis : ${invoice.sourceQuoteNumber}`
    : `Statut : ${invoice.status}`;
  doc.text(statusLine, 196, 33, { align: 'right' });

  // Client & Invoice Info boxes
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 52, 106, 39, 2, 2, 'FD');
  doc.roundedRect(126, 52, 70, 39, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('FACTURÉ À', 19, 59);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.clientName, 19, 65.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  let clientY = 71;
  if (invoice.clientContact) {
    doc.text(`À l'attention de : ${invoice.clientContact}`, 19, clientY);
    clientY += 4.6;
  }
  if (invoice.clientAddress) {
    const addrLines = doc.splitTextToSize(invoice.clientAddress, 96);
    doc.text(addrLines[0], 19, clientY);
    clientY += 4.6;
  }
  if (invoice.clientEmail) {
    doc.text(invoice.clientEmail, 19, clientY);
    clientY += 4.6;
  }
  if (invoice.clientVatNumber) {
    doc.setFont('helvetica', 'bold');
    doc.text(`N° TVA : ${invoice.clientVatNumber}`, 19, clientY);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('INFORMATIONS FACTURE', 131, 59);

  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.text('Date d’émission :', 131, 65.5);
  doc.setFont('helvetica', 'bold');
  doc.text(formatDateFr(invoice.issueDate), 191, 65.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Échéance :', 131, 71.2);
  doc.setFont('helvetica', 'bold');
  doc.text(formatDateFr(invoice.dueDate), 191, 71.2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Régime TVA :', 131, 76.9);
  doc.setFont('helvetica', 'bold');
  doc.text(invoice.vatStatus, 191, 76.9, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Mode de paiement :', 131, 82.6);
  doc.setFont('helvetica', 'bold');
  doc.text(invoice.paymentMethod, 191, 82.6, { align: 'right' });

  if (invoice.status === 'Payée' && invoice.paidDate) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(5, 150, 105);
    doc.text('Payée le :', 131, 88);
    doc.setFont('helvetica', 'bold');
    doc.text(formatDateFr(invoice.paidDate), 191, 88, { align: 'right' });
  }

  // Line items table
  autoTable(doc, {
    startY: 99,
    margin: { left: 14, right: 14 },
    head: [['Description de la prestation', 'Qté', 'Prix unitaire HT', 'Total HT']],
    body: invoice.items.map((item) => [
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
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 165;
  let currentY = lastTableY + 8;

  if (currentY > 220) {
    doc.addPage();
    currentY = 20;
  }

  // Totals Summary Box (Right)
  const taxableBase = Math.max(0, invoice.subtotalHT - invoice.discountAmount);
  const amountPaid = invoice.amountPaid ?? 0;
  const remainingBalance =
    invoice.remainingBalance ?? Math.max(0, Math.round((invoice.totalTTC - amountPaid) * 100) / 100);
  const hasPartialPayment = amountPaid > 0 && remainingBalance > 0.009;
  const boxX = 116;
  const boxW = 80;
  let rowY = currentY + 7;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  const summaryH =
    (invoice.discountRate > 0 ? 45 : 34) + (hasPartialPayment ? 14 : 0);
  doc.roundedRect(boxX, currentY, boxW, summaryH, 2, 2, 'FD');

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Sous-total HT', boxX + 5, rowY);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(invoice.subtotalHT), boxX + boxW - 5, rowY, { align: 'right' });
  rowY += 7;

  if (invoice.discountRate > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`Remise (${invoice.discountRate}%)`, boxX + 5, rowY);
    doc.setTextColor(190, 18, 60);
    doc.text(`- ${formatMoneyPdf(invoice.discountAmount)}`, boxX + boxW - 5, rowY, {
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
  const vatLabel =
    invoice.vatStatus === 'TVA applicable'
      ? `TVA (${invoice.taxRate}%)`
      : invoice.vatStatus === 'Autoliquidation'
        ? 'TVA (Autoliquidation)'
        : 'TVA (Exonérée)';
  doc.text(vatLabel, boxX + 5, rowY);
  doc.setTextColor(15, 23, 42);
  doc.text(formatMoneyPdf(invoice.taxAmount), boxX + boxW - 5, rowY, { align: 'right' });
  rowY += 6.5;

  if (hasPartialPayment) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(5, 150, 105);
    doc.text('Déjà réglé (acomptes)', boxX + 5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.text(`- ${formatMoneyPdf(amountPaid)}`, boxX + boxW - 5, rowY, { align: 'right' });
    rowY += 7;

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Total facture TTC', boxX + 5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoneyPdf(invoice.totalTTC), boxX + boxW - 5, rowY, { align: 'right' });
    rowY += 5;
  } else {
    rowY -= 1.5;
  }

  // Highlighted Total TTC / Solde restant band
  doc.setFillColor(
    invoice.status === 'Payée' ? 5 : 37,
    invoice.status === 'Payée' ? 150 : 99,
    invoice.status === 'Payée' ? 105 : 235
  );
  doc.roundedRect(boxX, rowY, boxW, 11.5, 1.5, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(
    invoice.status === 'Payée'
      ? 'TOTAL PAYÉ TTC'
      : hasPartialPayment
        ? 'SOLDE RESTANT DÛ'
        : 'NET À PAYER TTC',
    boxX + 5,
    rowY + 7.5
  );
  doc.text(
    formatMoneyPdf(hasPartialPayment ? remainingBalance : invoice.totalTTC),
    boxX + boxW - 5,
    rowY + 7.5,
    { align: 'right' }
  );

  // VAT Legal Mention & Terms (Left)
  let leftY = currentY + 5;
  if (invoice.vatStatus !== 'TVA applicable' && invoice.vatExemptionNote) {
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    const vatNoteLines = doc.splitTextToSize(invoice.vatExemptionNote, 88);
    const vatBoxH = vatNoteLines.length * 4.2 + 8;
    doc.roundedRect(14, leftY - 2, 95, vatBoxH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 64, 175);
    doc.text(`MENTION TVA · ${invoice.vatStatus.toUpperCase()}`, 18, leftY + 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 58, 138);
    doc.text(vatNoteLines, 18, leftY + 7.5);
    leftY += vatBoxH + 5;
  }

  if (invoice.paymentTerms) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Conditions de règlement', 14, leftY);
    leftY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const termsLines = doc.splitTextToSize(invoice.paymentTerms, 94);
    doc.text(termsLines, 14, leftY);
    leftY += termsLines.length * 4.2 + 5;
  }

  if (invoice.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Notes & mentions', 14, leftY);
    leftY += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const noteLines = doc.splitTextToSize(invoice.notes, 94);
    doc.text(noteLines, 14, leftY);
  }

  // Paid Stamp Box when Payée
  if (invoice.status === 'Payée') {
    const stampY = Math.max(currentY + summaryH + 10, leftY + 14);
    if (stampY < 262) {
      doc.setDrawColor(5, 150, 105);
      doc.setFillColor(236, 253, 245);
      doc.roundedRect(116, stampY, 80, 18, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(5, 150, 105);
      doc.text('FACTURE ACQUITTÉE', 156, stampY + 7.5, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        invoice.paidDate
          ? `Réglée le ${formatDateFr(invoice.paidDate)} · ${invoice.paymentMethod}`
          : `Réglée · ${invoice.paymentMethod}`,
        156,
        stampY + 13.5,
        { align: 'center' }
      );
    }
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(14, 279, 196, 279);
  doc.setFontSize(7.8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${companyName} — Facture ${invoice.invoiceNumber} émise le ${formatDateFr(invoice.issueDate)} — Document comptable`,
    105,
    284.5,
    { align: 'center' }
  );
  doc.text(
    'En cas de retard de paiement : pénalités légales exigibles et indemnité forfaitaire de recouvrement de 40 €.',
    105,
    289,
    { align: 'center' }
  );

  doc.save(`${invoice.invoiceNumber}-${invoice.clientName.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`);
}
