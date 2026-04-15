'use client';

import { useState } from 'react';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { Company, PurchaseOrder, Supplier } from '@/lib/types';

interface Props {
  po: PurchaseOrder;
  open: boolean;
  onClose: () => void;
}

export function POSendDialog({ po, open, onClose }: Props) {
  const { firestore, app } = useFirebase();
  const { toast } = useToast();
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);

  async function loadRefs(): Promise<{ supplier: Supplier; company: Company } | null> {
    if (!firestore || !po.id) return null;
    const [sSnap, cSnap] = await Promise.all([
      getDoc(doc(firestore, `suppliers/${po.supplierId}`)),
      getDoc(doc(firestore, `companies/${po.companyId}`)),
    ]);
    if (!sSnap.exists() || !cSnap.exists()) {
      throw new Error('Proveedor o cocina no encontrados');
    }
    const supplier = { id: sSnap.id, ...(sSnap.data() as Omit<Supplier, 'id'>) } as Supplier;
    const company = { id: cSnap.id, ...(cSnap.data() as Omit<Company, 'id'>) } as Company;
    return { supplier, company };
  }

  const send = async () => {
    if (!firestore || !app || !po.id) return;
    setSending(true);
    try {
      const refs = await loadRefs();
      if (!refs) throw new Error('No se pudieron cargar los datos');
      const { supplier, company } = refs;
      if (!supplier.email) throw new Error('El proveedor no tiene correo registrado');

      const { generateOrderPDF, blobToBase64 } = await import('@/lib/po-generators');
      const blob = generateOrderPDF({ po, supplier, company });
      const base64 = await blobToBase64(blob);

      const fn = httpsCallable(getFunctions(app), 'sendPurchaseOrderEmail');
      await fn({ purchaseOrderId: po.id, companyId: po.companyId, pdfBase64: base64 });

      toast({ title: 'Orden enviada', description: `Enviada a ${supplier.email}` });
      onClose();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ variant: 'destructive', title: 'Error al enviar', description: msg });
    } finally {
      setSending(false);
    }
  };

  const downloadPdf = async () => {
    if (!firestore || !po.id) return;
    setDownloading(true);
    try {
      const refs = await loadRefs();
      if (!refs) throw new Error('No se pudieron cargar los datos');
      const { supplier, company } = refs;
      const { generateOrderPDF, downloadBlob } = await import('@/lib/po-generators');
      const blob = generateOrderPDF({ po, supplier, company });
      const filename = `PO-${po.id.slice(0, 8)}-${supplier.name.replace(/\s+/g, '_')}.pdf`;
      downloadBlob(blob, filename);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ variant: 'destructive', title: 'Error al generar PDF', description: msg });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar orden al proveedor</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          Se generará un PDF y se enviará por correo a <b>{po.supplierName}</b>.
        </p>
        <p className="text-xs text-muted-foreground">
          También puedes descargar el PDF para enviarlo manualmente.
        </p>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={sending || downloading}
          >
            Cancelar
          </Button>
          <Button
            variant="secondary"
            onClick={downloadPdf}
            disabled={sending || downloading}
          >
            {downloading ? 'Generando…' : 'Descargar PDF'}
          </Button>
          <Button onClick={send} disabled={sending || downloading}>
            {sending ? 'Enviando…' : 'Enviar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
