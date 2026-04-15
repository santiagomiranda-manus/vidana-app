'use client';

import { useState, useEffect } from 'react';
import { useFirebase, useUser } from '@/firebase';
import { useCollection, useMemoFirebase } from '@/firebase';
import { collection, doc, query, orderBy } from 'firebase/firestore';
import { addDocumentNonBlocking, updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { type Supplier } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Loader2,
  Plus,
  Pencil,
  Archive,
  ArchiveRestore,
  Truck,
  AlertCircle,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { SectionErrorFallback } from '../shared/SectionErrorFallback';

// ─── Zod schema ───────────────────────────────────────────────────────────────

const supplierSchema = z.object({
  name: z.string().min(1, 'El nombre es requerido'),
  contactName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email('Correo inválido').or(z.literal('')).optional(),
  whatsapp: z.string().optional(),
  paymentTerms: z.string().optional(),
  notes: z.string().optional(),
});

type SupplierFormValues = z.infer<typeof supplierSchema>;

// ─── Skeleton rows ────────────────────────────────────────────────────────────

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 5 }).map((_, i) => (
        <TableRow key={i}>
          <TableCell><Skeleton className="h-4 w-40" /></TableCell>
          <TableCell><Skeleton className="h-4 w-28" /></TableCell>
          <TableCell><Skeleton className="h-4 w-36" /></TableCell>
          <TableCell><Skeleton className="h-4 w-24" /></TableCell>
          <TableCell><Skeleton className="h-4 w-24" /></TableCell>
          <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
          <TableCell><Skeleton className="h-8 w-20" /></TableCell>
        </TableRow>
      ))}
    </>
  );
}

// ─── Supplier Dialog ──────────────────────────────────────────────────────────

interface SupplierDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editSupplier?: (Supplier & { id: string }) | null;
  firestore: ReturnType<typeof useFirebase>['firestore'];
  userUid: string | undefined;
  toast: ReturnType<typeof useToast>['toast'];
}

function SupplierDialog({
  open,
  onOpenChange,
  editSupplier,
  firestore,
  userUid,
  toast,
}: SupplierDialogProps) {
  const [saving, setSaving] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema),
    defaultValues: editSupplier
      ? {
          name: editSupplier.name,
          contactName: editSupplier.contactName ?? '',
          phone: editSupplier.phone ?? '',
          email: editSupplier.email ?? '',
          whatsapp: editSupplier.whatsapp ?? '',
          paymentTerms: editSupplier.paymentTerms ?? '',
          notes: editSupplier.notes ?? '',
        }
      : {
          name: '',
          contactName: '',
          phone: '',
          email: '',
          whatsapp: '',
          paymentTerms: '',
          notes: '',
        },
  });

  // Reset form when editSupplier changes while dialog is open
  useEffect(() => {
    if (open && editSupplier) {
      reset({
        name: editSupplier.name,
        contactName: editSupplier.contactName ?? '',
        phone: editSupplier.phone ?? '',
        email: editSupplier.email ?? '',
        whatsapp: editSupplier.whatsapp ?? '',
        paymentTerms: editSupplier.paymentTerms ?? '',
        notes: editSupplier.notes ?? '',
      });
    } else if (open && !editSupplier) {
      reset({
        name: '',
        contactName: '',
        phone: '',
        email: '',
        whatsapp: '',
        paymentTerms: '',
        notes: '',
      });
    }
  }, [open, editSupplier, reset]);

  // Reset form when dialog closes
  const handleOpenChange = (val: boolean) => {
    if (!val) {
      reset();
    }
    onOpenChange(val);
  };

  const onSubmit = async (values: SupplierFormValues) => {
    if (!firestore) return;
    setSaving(true);
    try {
      if (editSupplier) {
        const docRef = doc(firestore, 'suppliers', editSupplier.id);
        await updateDocumentNonBlocking(docRef, {
          name: values.name,
          contactName: values.contactName ?? '',
          phone: values.phone ?? '',
          email: values.email ?? '',
          whatsapp: values.whatsapp ?? '',
          paymentTerms: values.paymentTerms ?? '',
          notes: values.notes ?? '',
        });
        toast({ title: 'Proveedor actualizado.' });
      } else {
        const colRef = collection(firestore, 'suppliers');
        const newSupplier: Omit<Supplier, 'id'> = {
          name: values.name,
          contactName: values.contactName ?? '',
          phone: values.phone ?? '',
          email: values.email ?? '',
          whatsapp: values.whatsapp ?? '',
          paymentTerms: values.paymentTerms ?? '',
          notes: values.notes ?? '',
          active: true,
          createdAt: new Date().toISOString(),
          createdBy: userUid ?? '',
        };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await addDocumentNonBlocking(colRef as any, newSupplier as any);
        toast({ title: 'Proveedor creado.' });
      }
      handleOpenChange(false);
    } catch {
      toast({ title: 'Error al guardar. Intenta de nuevo.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editSupplier ? 'Editar proveedor' : 'Nuevo proveedor'}</DialogTitle>
          <DialogDescription>
            {editSupplier
              ? 'Modifica los datos de contacto del proveedor.'
              : 'Agrega un nuevo proveedor al directorio global.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 py-2">
          {/* Name */}
          <div className="space-y-1">
            <Label htmlFor="sp-name">Nombre *</Label>
            <Input id="sp-name" {...register('name')} placeholder="Ej. Distribuidora Del Valle" />
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>

          {/* Contact name */}
          <div className="space-y-1">
            <Label htmlFor="sp-contactName">Nombre de contacto</Label>
            <Input id="sp-contactName" {...register('contactName')} placeholder="Ej. Juan Pérez" />
          </div>

          {/* Email */}
          <div className="space-y-1">
            <Label htmlFor="sp-email">Correo electrónico</Label>
            <Input id="sp-email" {...register('email')} type="email" placeholder="Ej. ventas@proveedor.mx" />
            {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
          </div>

          {/* Phone */}
          <div className="space-y-1">
            <Label htmlFor="sp-phone">Teléfono</Label>
            <Input id="sp-phone" {...register('phone')} placeholder="Ej. 55 1234 5678" />
          </div>

          {/* WhatsApp */}
          <div className="space-y-1">
            <Label htmlFor="sp-whatsapp">WhatsApp</Label>
            <Input id="sp-whatsapp" {...register('whatsapp')} placeholder="Ej. 5512345678" />
          </div>

          {/* Payment terms */}
          <div className="space-y-1">
            <Label htmlFor="sp-paymentTerms">Términos de pago</Label>
            <Input id="sp-paymentTerms" {...register('paymentTerms')} placeholder="Ej. 15 días neto" />
          </div>

          {/* Notes */}
          <div className="space-y-1">
            <Label htmlFor="sp-notes">Notas</Label>
            <Textarea
              id="sp-notes"
              {...register('notes')}
              placeholder="Notas adicionales sobre el proveedor"
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editSupplier ? 'Guardar cambios' : 'Crear proveedor'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── ProveedoresTab ───────────────────────────────────────────────────────────

export function ProveedoresTab() {
  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editSupplier, setEditSupplier] = useState<(Supplier & { id: string }) | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);

  // ── Collection query ────────────────────────────────────────────────────
  const suppliersQuery = useMemoFirebase(
    () => (firestore ? query(collection(firestore, 'suppliers'), orderBy('name')) : null),
    [firestore]
  );
  const { data: suppliers, isLoading } = useCollection<Supplier>(suppliersQuery);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleNew = () => {
    setEditSupplier(null);
    setDialogOpen(true);
  };

  const handleEdit = (supplier: Supplier & { id: string }) => {
    setEditSupplier(supplier);
    setDialogOpen(true);
  };

  const handleArchiveToggle = async (supplier: Supplier & { id: string }) => {
    if (!firestore) return;
    setArchiving(supplier.id);
    try {
      const docRef = doc(firestore, 'suppliers', supplier.id);
      await updateDocumentNonBlocking(docRef, { active: !supplier.active });
      toast({
        title: supplier.active ? 'Proveedor archivado.' : 'Proveedor reactivado.',
      });
    } catch {
      toast({ title: 'Error al actualizar. Intenta de nuevo.', variant: 'destructive' });
    } finally {
      setArchiving(null);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <ErrorBoundary fallback={<SectionErrorFallback section="el directorio de proveedores" />}>
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Directorio de proveedores</h2>
          <p className="text-sm text-muted-foreground">
            Directorio global de proveedores para órdenes de compra.
          </p>
        </div>
        <Button size="sm" onClick={handleNew}>
          <Plus className="h-4 w-4 mr-1" />
          Agregar proveedor
        </Button>
      </div>

      {/* Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Contacto</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Teléfono</TableHead>
              <TableHead>Términos de pago</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <SkeletonRows />
            ) : !suppliers || suppliers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="p-0">
                  <EmptyState
                    icon={Truck}
                    title="Aún no hay proveedores registrados"
                    description="Agrega proveedores para poder generar y enviar órdenes de compra."
                    action={{ label: 'Agregar proveedor', onClick: handleNew }}
                  />
                </TableCell>
              </TableRow>
            ) : (
              suppliers.map((supplier) => (
                <TableRow key={supplier.id} className={!supplier.active ? 'opacity-50' : undefined}>
                  {/* Nombre */}
                  <TableCell className="font-medium">{supplier.name}</TableCell>

                  {/* Contacto */}
                  <TableCell>{supplier.contactName || <span className="text-muted-foreground">—</span>}</TableCell>

                  {/* Email — with "Sin correo" warning badge */}
                  <TableCell>
                    {supplier.email ? (
                      <span className="text-sm">{supplier.email}</span>
                    ) : (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge
                              variant="outline"
                              className="text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950 dark:border-amber-700 dark:text-amber-300 cursor-default gap-1"
                            >
                              <AlertCircle className="h-3 w-3" />
                              Sin correo
                            </Badge>
                          </TooltipTrigger>
                          <TooltipContent>
                            Este proveedor no puede recibir órdenes por correo.
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </TableCell>

                  {/* Teléfono */}
                  <TableCell>{supplier.phone || <span className="text-muted-foreground">—</span>}</TableCell>

                  {/* Términos de pago */}
                  <TableCell>{supplier.paymentTerms || <span className="text-muted-foreground">—</span>}</TableCell>

                  {/* Estado */}
                  <TableCell>
                    {supplier.active ? (
                      <Badge variant="outline" className="text-green-700 border-green-300 bg-green-50 dark:bg-green-950 dark:border-green-700 dark:text-green-300">
                        Activo
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground">
                        Inactivo
                      </Badge>
                    )}
                  </TableCell>

                  {/* Acciones */}
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => handleEdit(supplier)}
                        title="Editar"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => handleArchiveToggle(supplier)}
                        disabled={archiving === supplier.id}
                        title={supplier.active ? 'Archivar' : 'Reactivar'}
                      >
                        {archiving === supplier.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : supplier.active ? (
                          <Archive className="h-3.5 w-3.5" />
                        ) : (
                          <ArchiveRestore className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Dialog */}
      <SupplierDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editSupplier={editSupplier}
        firestore={firestore}
        userUid={user?.uid}
        toast={toast}
      />
    </div>
    </ErrorBoundary>
  );
}
