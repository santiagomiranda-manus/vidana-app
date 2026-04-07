'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import type { PurchaseRequest, PurchaseRequestItem, PurchaseRequestCategory } from '@/lib/types';
import { formatMXN, CATEGORY_LABELS } from '@/lib/procurement';

interface PurchaseRequestFormProps {
  initial?: PurchaseRequest | null;
  onSubmit: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  onSaveDraft?: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  submitLabel?: string;
  submitting?: boolean;
}

const emptyItem = (): PurchaseRequestItem => ({ description: '', quantity: 1, unitCost: 0, totalCost: 0 });

export function PurchaseRequestForm({ initial, onSubmit, onSaveDraft, submitLabel = 'Enviar para aprobación', submitting = false }: PurchaseRequestFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState<PurchaseRequestCategory>(initial?.category ?? 'insumos');
  const [supplierName, setSupplierName] = useState(initial?.supplierName ?? '');
  const [items, setItems] = useState<PurchaseRequestItem[]>(initial?.items?.length ? initial.items : [emptyItem()]);
  const [savingDraft, setSavingDraft] = useState(false);

  useEffect(() => {
    if (initial) {
      setTitle(initial.title);
      setDescription(initial.description);
      setCategory(initial.category);
      setSupplierName(initial.supplierName ?? '');
      setItems(initial.items?.length ? initial.items : [emptyItem()]);
    }
  }, [initial]);

  const updateItem = (idx: number, field: keyof PurchaseRequestItem, value: string | number) => {
    setItems(prev => prev.map((item, i) => {
      if (i !== idx) return item;
      const updated = { ...item, [field]: value };
      updated.totalCost = updated.quantity * updated.unitCost;
      return updated;
    }));
  };

  const removeItem = (idx: number) => {
    setItems(prev => prev.filter((_, i) => i !== idx));
  };

  const totalAmount = items.reduce((sum, item) => sum + item.totalCost, 0);

  const buildData = () => ({
    title: title.trim(),
    description: description.trim(),
    category,
    items,
    totalAmount,
    supplierName: supplierName.trim() || undefined,
  });

  const isValid = title.trim().length > 0 && items.length > 0 && items.every(i => i.description.trim() && i.quantity > 0 && i.unitCost > 0);

  const handleSubmit = async () => {
    if (!isValid) return;
    await onSubmit(buildData() as any);
  };

  const handleSaveDraft = async () => {
    if (!onSaveDraft || !title.trim()) return;
    setSavingDraft(true);
    try { await onSaveDraft(buildData() as any); } finally { setSavingDraft(false); }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      {/* Basic info */}
      <Card>
        <CardHeader><CardTitle className="text-base">Información general</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="pr-title">Título <span className="text-destructive">*</span></Label>
            <Input id="pr-title" placeholder="Ej. Compra de gas L.P. — octubre" value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pr-desc">Descripción</Label>
            <Textarea id="pr-desc" placeholder="Contexto adicional..." value={description} onChange={e => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label>Categoría <span className="text-destructive">*</span></Label>
              <Select value={category} onValueChange={v => setCategory(v as PurchaseRequestCategory)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pr-supplier">Proveedor</Label>
              <Input id="pr-supplier" placeholder="Nombre del proveedor" value={supplierName} onChange={e => setSupplierName(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Items */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Artículos</CardTitle>
          <Button type="button" size="sm" variant="outline" onClick={() => setItems(prev => [...prev, emptyItem()])}>
            <Plus className="h-4 w-4 mr-1" /> Agregar
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((item, idx) => (
            <div key={idx} className="grid grid-cols-[1fr_80px_100px_100px_36px] gap-2 items-start">
              <div>
                <Input placeholder="Descripción" value={item.description} onChange={e => updateItem(idx, 'description', e.target.value)} />
              </div>
              <div>
                <Input type="number" min={1} placeholder="Cant." value={item.quantity || ''} onChange={e => updateItem(idx, 'quantity', Number(e.target.value))} />
              </div>
              <div>
                <Input type="number" min={0} placeholder="P. Unit." value={item.unitCost || ''} onChange={e => updateItem(idx, 'unitCost', Number(e.target.value))} />
              </div>
              <div>
                <Input value={formatMXN(item.totalCost)} readOnly className="bg-muted/50 text-right font-medium" />
              </div>
              <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(idx)} disabled={items.length === 1}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
          <div className="flex justify-end pt-2 border-t">
            <span className="text-sm font-semibold">Total: {formatMXN(totalAmount)}</span>
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex gap-3">
        {onSaveDraft && (
          <Button type="button" variant="outline" onClick={handleSaveDraft} disabled={!title.trim() || savingDraft || submitting}>
            {savingDraft && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar borrador
          </Button>
        )}
        <Button type="button" onClick={handleSubmit} disabled={!isValid || submitting || savingDraft}>
          {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
