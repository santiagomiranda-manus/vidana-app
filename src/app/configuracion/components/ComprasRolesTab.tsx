'use client';

import { useState, type FC } from 'react';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, doc, orderBy, updateDoc, where } from 'firebase/firestore';
import { type Company, type UserProfile } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { ShieldCheck, Building2 } from 'lucide-react';
import { SkeletonTable } from '@/components/ui/skeleton-layouts';
import { EmptyState } from '@/components/ui/empty-state';

type ApprovalRole = 'coo' | 'finanzas' | 'ceo' | 'accionista';
type BaseRole = 'admin' | 'operations' | 'user';
type AnyRole = ApprovalRole | BaseRole | 'customer';

const APPROVAL_ROLES: { value: ApprovalRole; label: string; description: string }[] = [
    { value: 'coo', label: 'COO', description: 'Aprueba solicitudes en primera instancia' },
    { value: 'finanzas', label: 'Finanzas', description: 'Aprueba después del COO' },
    { value: 'ceo', label: 'CEO', description: 'Aprueba después de Finanzas' },
    { value: 'accionista', label: 'Accionista', description: 'Aprobación final' },
];

const isApprovalRole = (role: AnyRole | undefined): role is ApprovalRole =>
    role === 'coo' || role === 'finanzas' || role === 'ceo' || role === 'accionista';

const roleBadge = (role: AnyRole | undefined) => {
    switch (role) {
        case 'coo':        return 'bg-purple-100 text-purple-800';
        case 'finanzas':   return 'bg-blue-100 text-blue-800';
        case 'ceo':        return 'bg-indigo-100 text-indigo-800';
        case 'accionista': return 'bg-rose-100 text-rose-800';
        case 'admin':      return 'bg-green-100 text-green-800';
        case 'operations': return 'bg-amber-100 text-amber-800';
        default:           return 'bg-gray-100 text-gray-700';
    }
};

const roleLabel = (role: AnyRole | undefined) => {
    switch (role) {
        case 'coo':        return 'COO';
        case 'finanzas':   return 'Finanzas';
        case 'ceo':        return 'CEO';
        case 'accionista': return 'Accionista';
        case 'admin':      return 'Admin';
        case 'operations': return 'Operaciones';
        case 'user':       return 'Usuario';
        case 'customer':   return 'Cliente';
        default:           return role ?? '—';
    }
};

export const ComprasRolesTab: FC = () => {
    const { firestore } = useFirebase();
    const { toast } = useToast();
    const { user: currentUser } = useUser();

    const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');

    const companiesQuery = useMemoFirebase(() =>
        firestore ? query(collection(firestore, 'companies'), orderBy('name')) : null,
    [firestore]);
    const { data: companies, isLoading: companiesLoading } = useCollection<Company>(companiesQuery);

    const usersQuery = useMemoFirebase(() =>
        firestore && selectedCompanyId
            ? query(
                collection(firestore, 'users'),
                where('companyId', '==', selectedCompanyId),
                orderBy('name'),
              )
            : null,
    [firestore, selectedCompanyId]);
    const { data: users, isLoading: usersLoading } = useCollection<UserProfile>(usersQuery);

    const handleRoleChange = (user: UserProfile, newRole: AnyRole) => {
        if (!firestore) return;
        if (user.uid === currentUser?.uid) {
            toast({ variant: 'destructive', title: 'Error', description: 'No puede cambiar su propio rol.' });
            return;
        }
        const userDocRef = doc(firestore, 'users', user.uid);
        updateDoc(userDocRef, { role: newRole })
            .then(() => {
                toast({
                    title: 'Rol actualizado',
                    description: `${user.name} ahora tiene el rol "${roleLabel(newRole as AnyRole)}".`,
                });
            })
            .catch((error: unknown) => {
                toast({
                    variant: 'destructive',
                    title: 'Error al actualizar',
                    description: error instanceof Error ? error.message : 'Error desconocido',
                });
            });
    };

    const approvers = users?.filter(u => isApprovalRole(u.role as AnyRole));
    const regularUsers = users?.filter(u => !isApprovalRole(u.role as AnyRole));

    return (
        <div className="space-y-6">
            {/* Company selector */}
            <Card className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5" />
                        Roles de Aprobación de Compras
                    </CardTitle>
                    <CardDescription>
                        Asigne roles de aprobación a usuarios para el flujo de solicitudes de compra.
                        El flujo es: <span className="font-medium">COO → Finanzas → CEO → Accionista</span>.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="flex items-center gap-3">
                        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                        <Select
                            value={selectedCompanyId}
                            onValueChange={setSelectedCompanyId}
                            disabled={companiesLoading}
                        >
                            <SelectTrigger className="w-72">
                                <SelectValue placeholder="Seleccione una empresa…" />
                            </SelectTrigger>
                            <SelectContent>
                                {companies?.map(c => (
                                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </CardContent>
            </Card>

            {/* Approval role flow info */}
            <div className="grid grid-cols-4 gap-3">
                {APPROVAL_ROLES.map((r, i) => (
                    <div
                        key={r.value}
                        className="flex flex-col gap-1 rounded-xl border bg-card p-4 shadow-sm"
                    >
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-muted-foreground">Paso {i + 1}</span>
                        </div>
                        <span className={`inline-block w-fit px-2 py-0.5 text-xs font-semibold rounded-full ${roleBadge(r.value)}`}>
                            {r.label}
                        </span>
                        <p className="text-xs text-muted-foreground">{r.description}</p>
                    </div>
                ))}
            </div>

            {/* Users table */}
            {selectedCompanyId && (
                <>
                    {/* Current approvers */}
                    <Card className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                        <CardHeader>
                            <CardTitle className="text-base">Aprobadores asignados</CardTitle>
                            <CardDescription>Usuarios con rol de aprobación activo en esta empresa.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {usersLoading ? (
                                <SkeletonTable rows={3} cols={4} />
                            ) : !approvers || approvers.length === 0 ? (
                                <EmptyState
                                    icon={ShieldCheck}
                                    title="Sin aprobadores configurados"
                                    description="Asigne roles de aprobación a usuarios en la tabla de abajo."
                                />
                            ) : (
                                <div className="overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow className="bg-muted/30">
                                                <TableHead>Nombre</TableHead>
                                                <TableHead>Email</TableHead>
                                                <TableHead className="text-center">Rol</TableHead>
                                                <TableHead className="text-right">Cambiar rol</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {approvers.map(user => (
                                                <UserRow
                                                    key={user.uid}
                                                    user={user}
                                                    isSelf={user.uid === currentUser?.uid}
                                                    onRoleChange={handleRoleChange}
                                                />
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* All other users */}
                    <Card className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                        <CardHeader>
                            <CardTitle className="text-base">Otros usuarios de la empresa</CardTitle>
                            <CardDescription>Asigne un rol de aprobación a cualquiera de estos usuarios.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {usersLoading ? (
                                <SkeletonTable rows={4} cols={4} />
                            ) : !regularUsers || regularUsers.length === 0 ? (
                                <p className="text-sm text-muted-foreground text-center py-8">
                                    Todos los usuarios de esta empresa ya tienen un rol de aprobación.
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow className="bg-muted/30">
                                                <TableHead>Nombre</TableHead>
                                                <TableHead>Email</TableHead>
                                                <TableHead className="text-center">Rol actual</TableHead>
                                                <TableHead className="text-right">Asignar rol de aprobación</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {regularUsers.map(user => (
                                                <UserRow
                                                    key={user.uid}
                                                    user={user}
                                                    isSelf={user.uid === currentUser?.uid}
                                                    onRoleChange={handleRoleChange}
                                                />
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </>
            )}

            {!selectedCompanyId && !companiesLoading && (
                <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
                    Seleccione una empresa para ver y gestionar sus aprobadores.
                </div>
            )}
        </div>
    );
};


// =============================================================
// Row sub-component
// =============================================================

interface UserRowProps {
    user: UserProfile;
    isSelf: boolean;
    onRoleChange: (user: UserProfile, newRole: AnyRole) => void;
}

const UserRow: FC<UserRowProps> = ({ user, isSelf, onRoleChange }) => {
    const currentRole = user.role as AnyRole | undefined;

    return (
        <TableRow className="hover:bg-muted/30 transition-colors">
            <TableCell className="font-medium">{user.name}</TableCell>
            <TableCell className="text-muted-foreground">{user.email}</TableCell>
            <TableCell className="text-center">
                <span className={`px-2 py-1 text-xs font-semibold rounded-full ${roleBadge(currentRole)}`}>
                    {roleLabel(currentRole)}
                </span>
            </TableCell>
            <TableCell className="text-right">
                <Select
                    value={currentRole ?? ''}
                    onValueChange={(v) => onRoleChange(user, v as AnyRole)}
                    disabled={isSelf}
                >
                    <SelectTrigger className="w-44 ml-auto">
                        <SelectValue placeholder="Seleccionar…" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="operations">Operaciones (base)</SelectItem>
                        <SelectItem value="admin">Administrador</SelectItem>
                        <SelectItem value="user">Usuario</SelectItem>
                        <SelectItem value="coo">COO</SelectItem>
                        <SelectItem value="finanzas">Finanzas</SelectItem>
                        <SelectItem value="ceo">CEO</SelectItem>
                        <SelectItem value="accionista">Accionista</SelectItem>
                    </SelectContent>
                </Select>
            </TableCell>
        </TableRow>
    );
};
