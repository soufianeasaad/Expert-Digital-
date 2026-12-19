import jsPDF from 'jspdf';
import type { AgencySettings, ClientPayment, Invoice } from '../types';
import { formatDateFr } from './format';

function formatMoneyPdf(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const [intPart, decPart] = safe.toFixed(2).split('.');
  const spacedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${spacedInt},${decPart} €`;
}

export function exportPaymentReceiptPdf(
  payment: ClientPayment,
  invoice: Invoice | undefined,
  settings: AgencySettings | null
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const companyName = settings?.companyName || 'Expert Digital';
  const companyAddress = settings?.address || '28 Avenue des Champs-Élysées, 75008 Paris';
  const companyEmail = settings?.email || 'contact@expertdigital.fr';
  const companyPhone = settings?.phone || '+33 1 86 95 42 10';

  // Header Banner
  doc.setFillColor(11, 18, 33);
  doc.rect(0, 0, 210, 40, 'F');
  doc.setFillColor(5, 150, 105);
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
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(companyAddress, titleOffsetX, 24.5);
  doc.text(`${companyEmail}  |  ${companyPhone}`, titleOffsetX, 30.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('REÇU DE PAIEMENT', 196, 18, { align: 'right' });

  doc.setFontSize(10.5);
  doc.setTextColor(110, 231, 183);
  doc.text(payment.receiptNumber, 196, 25.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Date : ${formatDateFr(payment.date)}`, 196, 31.5, { align: 'right' });

  // Amount Highlight Card
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(14, 52, 182, 26, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(6, 95, 70);
  doc.text('MONTANT REÇU', 22, 62);

  doc.setFontSize(22);
  doc.setTextColor(4, 120, 87);
  doc.text(formatMoneyPdf(payment.amount), 22, 72);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(6, 95, 70);
  doc.text(`Mode de règlement : ${payment.method}`, 188, 63, { align: 'right' });
  if (payment.reference) {
    doc.text(`Référence : ${payment.reference}`, 188, 70, { align: 'right' });
  }

  // Details Grid
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, 88, 88, 42, 2, 2, 'FD');
  doc.roundedRect(108, 88, 88, 42, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('CLIENT', 20, 96);

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(payment.clientName, 20, 104);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (invoice?.clientContact) {
    doc.text(invoice.clientContact, 20, 111);
  }
  if (invoice?.clientEmail) {
    doc.text(invoice.clientEmail, 20, 117);
  }
  if (invoice?.clientAddress) {
    const addr = doc.splitTextToSize(invoice.clientAddress, 76);
    doc.text(addr[0], 20, 123);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('FACTURE CONCERNÉE', 114, 96);

  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(payment.invoiceNumber, 114, 104);

  if (invoice) {
    const totalPaid = invoice.amountPaid ?? payment.amount;
    const remaining = invoice.remainingBalance ?? Math.max(0, invoice.totalTTC - totalPaid);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('Total facture TTC :', 114, 112);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatMoneyPdf(invoice.totalTTC), 190, 112, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Total cumulé payé :', 114, 118.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(5, 150, 105);
    doc.text(formatMoneyPdf(totalPaid), 190, 118.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Solde restant dû :', 114, 125);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(remaining > 0 ? 190 : 5, remaining > 0 ? 18 : 150, remaining > 0 ? 60 : 105);
    doc.text(formatMoneyPdf(remaining), 190, 125, { align: 'right' });
  }

  if (payment.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Notes', 14, 144);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    const lines = doc.splitTextToSize(payment.notes, 180);
    doc.text(lines, 14, 150);
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(14, 280, 196, 280);
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${companyName} — Reçu ${payment.receiptNumber} (${payment.invoiceNumber}) — Document justificatif de règlement`,
    105,
    286,
    { align: 'center' }
  );

  doc.save(`${payment.receiptNumber}-${payment.clientName.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`);
}
