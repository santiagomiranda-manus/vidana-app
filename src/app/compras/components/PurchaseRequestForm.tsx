'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Loader2, Plus, Trash2, UserCheck } from 'lucide-react';
import type { PurchaseRequest, PurchaseRequestItem, PurchaseRequestCategory, PurchaseRequestAssignee, UserProfile } from '@/lib/types';
import { formatMXN, CATEGORY_LABELS } from '@/lib/procurement';

interface PurchaseRequestFormProps {
  initial?: PurchaseRequest | null;
  companyUsers?: UserProfile[];
  onSubmit: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  onSaveDraft?: (data: Omit<PurchaseRequest, 'id' | 'status' | 'shareholderApprovals' | 'comments' | 'createdBy' | 'createdByName' | 'companyId' | 'createdAt' | 'updatedAt' | 'lastStatusChangedAt' | 'remindersSent'>) => Promise<void>;
  submitLabel?: string;
  submitting?: boolean;
}

const emptyItem = (): PurchaseRequestItem => ({ description: '', quantity: 1, unitCost: 0, totalCost: 0 });

const STEP_CONFIG = [
  { key: 'coo' as const, label: 'COO', roleFilter: 'coo', description: 'Paso 1 — Aprobación inicial' },
  { key: 'finanzas' as const, label: 'Finanzas', roleFilter: 'finanzas', description: 'Paso 2 — Revisión financiera' },
  { key: 'ceo' as const, label: 'CEO', roleFilter: 'ceo', description: 'Paso 3 — Aprobación ejecutiva' },
  { key: 'accionistas' as const, label: 'Accionistas', roleFilter: 'accionista', description: 'Paso 4 — Aprobación final' },
];

export function PurchaseRequestForm({ initial, companyUsers = [], onSubmit, onSaveDraft, submitLabel = 'Enviar para aprobación', submitting = false }: PurchaseRequestFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState<PurchaseRequestCategory>(initial?.category ?? 'insumos');
  const [supplierName, setSupplierName] = useState(initial?.supplierName ?? '');
  const [items, setItems] = useState<PurchaseRequestItem[]>(initial?.items?.length ? initial.items : [emptyItem()]);
  const [savingDraft, setSavingDraft] = useState(false);

  // Assignees state
  const [assigneeCoo, setAssigneeCoo] = useState(initial?.assignees?.coo?.uid ?? '');
  const [assigneeFinanzas, setAssigneeFinanzas] = useState(initial?.assignees?.finanzas?.uid ?? '');
  const [assigneeCeo, setAssigneeCeo] = useState(initial?.assignees?.ceo?.uid ?? '');
  const [assigneeAccionistas, setAssigneeAccionistas] = useState<string[]>(
    initial?.assignees?.accionistas?.map(a => a.uid) ?? []
  );

  useEffect(() => {
    setTitle(initial?.title ?? '');
    setDescription(initial?.description ?? '');
    setCategory(initial?.category ?? 'insumos');
    setSupplierName(initial?.supplierName ?? '');
    setItems(initial?.items?.length ? initial.items : [emptyItem()]);
    setAssigneeCoo(initial?.assignees?.coo?.uid ?? '');
    setAssigneeFinanzas(initial?.assignees?.finanzas?.uid ?? '');
    setAssigneeCeo(initial?.assignees?.ceo?.uid ?? '');
    setAssigneeAccionistas(initial?.assignees?.accionistas?.map(a => a.uid) ?? []);
  }, [initial]);

  const findUser = (uid: string) => companyUsers.find(u => u.uid === uid);
  const usersByRole = (role: string) => companyUsers.filter(u => u.role === role);

  const toggleAccionista = (uid: string) => {
    setAssigneeAccionistas(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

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

  const buildAssignees = () => {
    const assignees: PurchaseRequest['assignees'] = {};
    const cooUser = findUser(assigneeCoo);
    if (cooUser) assignees.coo = { uid: cooUser.uid, name: cooUser.name };
    const finUser = findUser(assigneeFinanzas);
    if (finUser) assignees.finanzas = { uid: finUser.uid, name: finUser.name };
    const ceoUser = findUser(assigneeCeo);
    if (ceoUser) assignees.ceo = { uid: ceoUser.uid, name: ceoUser.name };
    const accUsers = assigneeAccionistas.map(findUser).filter(Boolean) as UserProfile[];
    if (accUsers.length > 0) assignees.accionistas = accUsers.map(u => ({ uid: u.uid, name: u.name }));
    return assignees;
  };

  const buildData = () => {
    const data: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim(),
      category,
      items,
      totalAmount,
      assignees: buildAssignees(),
    };
    if (supplierName.trim()) data.supplierName = supplierName.trim();
    return data;
  };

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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            <div key={idx} className="space-y-2 sm:space-y-0 sm:grid sm:grid-cols-[1fr_80px_100px_100px_36px] sm:gap-2 sm:items-start border-b pb-3 sm:border-0 sm:pb-0">
              <div>
                <label className="text-xs text-muted-foreground sm:hidden">Descripción</label>
                <Input placeholder="Descripción" value={item.description} onChange={e => updateItem(idx, 'description', e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-2 sm:contents">
                <div>
                  <label className="text-xs text-muted-foreground sm:hidden">Cant.</label>
                  <Input type="number" min={1} placeholder="Cant." value={item.quantity || ''} onChange={e => updateItem(idx, 'quantity', Number(e.target.value))} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground sm:hidden">P. Unit.</label>
                  <Input type="number" min={0} placeholder="P. Unit." value={item.unitCost || ''} onChange={e => updateItem(idx, 'unitCost', Number(e.target.value))} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground sm:hidden">Total</label>
                  <Input value={formatMXN(item.totalCost)} readOnly className="bg-muted/50 text-right font-medium" />
                </div>
              </div>
              <Button type="button" size="icon" variant="ghost" onClick={() => removeItem(idx)} disabled={items.length === 1} className="sm:mt-0">
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
          <div className="flex justify-end pt-2 border-t">
            <span className="text-sm font-semibold">Total: {formatMXN(totalAmount)}</span>
          </div>
        </CardContent>
      </Card>

      {/* Step Assignees */}
      {companyUsers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <UserCheck className="h-4 w-4" />
              Asignar responsables
            </CardTitle>
            <CardDescription>Selecciona quién aprueba en cada paso del flujo.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {STEP_CONFIG.map(step => {
              const users = usersByRole(step.roleFilter);
              if (step.key === 'accionistas') {
                return (
                  <div key={step.key} className="space-y-1">
                    <Label>{step.label} <span className="text-xs text-muted-foreground font-normal">— {step.description}</span></Label>
                    {users.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">No hay usuarios con rol {step.roleFilter}</p>
                    ) : (
                      <div className="flex flex-wrap gap-2 mt-1">
                        {users.map(u => {
                          const selected = assigneeAccionistas.includes(u.uid);
                          return (
                            <button
                              key={u.uid}
                              type="button"
                              onClick={() => toggleAccionista(u.uid)}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                                selected
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted'
                              }`}
                            >
                              {u.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              const value = step.key === 'coo' ? assigneeCoo : step.key === 'finanzas' ? assigneeFinanzas : assigneeCeo;
              const setter = step.key === 'coo' ? setAssigneeCoo : step.key === 'finanzas' ? setAssigneeFinanzas : setAssigneeCeo;

              return (
                <div key={step.key} className="space-y-1">
                  <Label>{step.label} <span className="text-xs text-muted-foreground font-normal">— {step.description}</span></Label>
                  {users.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">No hay usuarios con rol {step.roleFilter}</p>
                  ) : (
                    <Select value={value} onValueChange={setter}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar responsable..." />
                      </SelectTrigger>
                      <SelectContent>
                        {users.map(u => (
                          <SelectItem key={u.uid} value={u.uid}>{u.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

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
