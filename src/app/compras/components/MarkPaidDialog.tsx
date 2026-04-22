'use client';

import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import type { OperationalCostCategory, PurchaseRequest, PurchaseRequestCategory } from '@/lib/types';

const PR_TO_COST_CATEGORY: Record<PurchaseRequestCategory, OperationalCostCategory> = {
  mantenimiento: 'mantenimiento',
  servicios:     'servicios',
  insumos:       'desechables',
  equipo:        'reembolso',
  otro:          'otro',
};

const CATEGORIES: { value: OperationalCostCategory; label: string }[] = [
  { value: 'renta',         label: 'Renta' },
  { value: 'mantenimiento', label: 'Mantenimiento de Equipo' },
  { value: 'desechables',   label: 'Desechables/Empaque' },
  { value: 'capacitacion',  label: 'Capacitación' },
  { value: 'seguros',       label: 'Seguros' },
  { value: 'servicios',     label: 'Servicios (gas, agua, luz)' },
  { value: 'otro',          label: 'Otro' },
  { value: 'reembolso',     label: 'Reembolso' },
];

interface MarkPaidDialogProps {
  pr: (PurchaseRequest & { id: string }) | null;
  companyName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (cost: {
    category: OperationalCostCategory;
    description: string;
    amount: number;
    month: string;
  }) => void;
  isPending: boolean;
}

export function MarkPaidDialog({
  pr,
  companyName,
  open,
  onOpenChange,
  onConfirm,
  isPending,
}: MarkPaidDialogProps) {
  const [category, setCategory] = useState<OperationalCostCategory>('otro');
  const [description, setDescription] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [month, setMonth] = useState('');

  useEffect(() => {
    if (!pr || !open) return;
    setCategory(PR_TO_COST_CATEGORY[pr.category]);
    setDescription(pr.title);
    setAmountStr(String(pr.totalAmount));
    setMonth(format(new Date(), 'yyyy-MM'));
  }, [pr, open]);

  const handleConfirm = () => {
    const amount = parseFloat(amountStr);
    if (!amount || amount <= 0 || !description.trim() || !month) return;
    onConfirm({ category, description: description.trim(), amount, month });
  };

  const isValid = parseFloat(amountStr) > 0 && description.trim().length > 0 && month.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirmar pago y registrar gasto</DialogTitle>
          {companyName && (
            <p className="text-sm text-muted-foreground">{companyName}</p>
          )}
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Categoría</Label>
            <Select value={category} onValueChange={v => setCategory(v as OperationalCostCategory)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map(c => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Descripción</Label>
            <Input
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Descripción del gasto"
            />
          </div>

          <div className="space-y-2">
            <Label>Monto (MXN)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={amountStr}
              onChange={e => setAmountStr(e.target.value)}
              placeholder="0.00"
            />
          </div>

          <div className="space-y-2">
            <Label>Mes</Label>
            <Input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={!isValid || isPending}>
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Confirmar y marcar pagada
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
