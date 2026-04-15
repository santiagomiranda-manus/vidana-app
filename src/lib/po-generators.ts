// src/lib/po-generators.ts
// LAZY-LOAD TARGET: do not import this at module top-level from any page.
// Import inside handlers: `const { generateOrderPDF } = await import('@/lib/po-generators');`

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Company, PurchaseOrder, Supplier } from './types';

const MXN = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
});

export function generateOrderPDF(args: {
  po: PurchaseOrder;
  supplier: Supplier;
  company: Company;
}): Blob {
  const { po, supplier, company } = args;
  const doc = new jsPDF();

  // Header
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Orden de Compra', 14, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`#PO-${po.id?.slice(0, 8) ?? ''}`, 14, 27);
  doc.setFontSize(10);
  doc.text(`Fecha: ${new Date(po.createdAt).toLocaleDateString('es-MX')}`, 14, 36);

  // From / To
  doc.setFont('helvetica', 'bold');
  doc.text('De:', 14, 50);
  doc.text('Para:', 110, 50);
  doc.setFont('helvetica', 'normal');
  doc.text(`Vidana — ${company.name}`, 14, 56);
  doc.text(supplier.name, 110, 56);
  let toY = 62;
  if (supplier.contactName) {
    doc.text(supplier.contactName, 110, toY);
    toY += 6;
  }
  if (supplier.email) {
    doc.text(supplier.email, 110, toY);
    toY += 6;
  }
  if (supplier.phone) {
    doc.text(supplier.phone, 110, toY);
  }

  // Items table
  autoTable(doc, {
    startY: 80,
    head: [['Producto', 'Cantidad', 'Unidad', 'Precio', 'Subtotal']],
    body: po.items.map((i) => [
      i.ingredientName,
      i.quantity.toString(),
      '',
      MXN.format(i.unitCost),
      MXN.format(i.quantity * i.unitCost),
    ]),
    foot: [['', '', '', 'Total', MXN.format(po.totalCost)]],
    theme: 'striped',
    headStyles: { fillColor: [17, 17, 17] },
    footStyles: { fillColor: [245, 245, 245], textColor: [17, 17, 17], fontStyle: 'bold' },
  });

  // Terms + contact footer
  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
    120;
  doc.setFontSize(9);
  doc.text(`Pago: ${supplier.paymentTerms ?? '15 días neto'}`, 14, finalY + 12);
  doc.text('Dudas: compras@vidana.com.mx', 14, finalY + 18);

  return doc.output('blob');
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => {
      const result = r.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to read blob as data URL'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    r.onerror = () => reject(r.error ?? new Error('FileReader error'));
    r.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
