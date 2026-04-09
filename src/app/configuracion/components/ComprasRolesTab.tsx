'use client';

import { useState, useMemo, type FC } from 'react';
import { useFirebase, useCollection, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, doc, orderBy, updateDoc } from 'firebase/firestore';
import { type Company, type UserProfile } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { ShieldCheck, Building2, UserPlus, X } from 'lucide-react';
import { SkeletonTable } from '@/components/ui/skeleton-layouts';

type ApprovalRole = 'coo' | 'finanzas' | 'ceo' | 'accionista';

const STEP_CONFIG: { role: ApprovalRole; label: string; description: string; multi?: boolean }[] = [
    { role: 'coo', label: 'COO', description: 'Aprueba solicitudes en primera instancia' },
    { role: 'finanzas', label: 'Finanzas', description: 'Aprueba después del COO' },
    { role: 'ceo', label: 'CEO', description: 'Aprueba después de Finanzas' },
    { role: 'accionista', label: 'Accionista', description: 'Aprobación final (puede ser más de uno)', multi: true },
];

const roleBadgeColor = (role: ApprovalRole) => {
    switch (role) {
        case 'coo':        return 'bg-purple-100 text-purple-800 border-purple-200';
        case 'finanzas':   return 'bg-blue-100 text-blue-800 border-blue-200';
        case 'ceo':        return 'bg-indigo-100 text-indigo-800 border-indigo-200';
        case 'accionista': return 'bg-rose-100 text-rose-800 border-rose-200';
    }
};

export const ComprasRolesTab: FC = () => {
    const { firestore } = useFirebase();
    const { toast } = useToast();
    const { user: currentUser } = useUser();

    const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
    const [updating, setUpdating] = useState<string | null>(null);

    const companiesQuery = useMemoFirebase(() =>
        firestore ? query(collection(firestore, 'companies'), orderBy('name')) : null,
    [firestore]);
    const { data: companies, isLoading: companiesLoading } = useCollection<Company>(companiesQuery);

    // Load ALL users (not filtered by company) so admin can assign anyone
    const allUsersQuery = useMemoFirebase(() =>
        firestore && selectedCompanyId
            ? query(collection(firestore, 'users'), orderBy('name'))
            : null,
    [firestore, selectedCompanyId]);
    const { data: allUsers, isLoading: usersLoading } = useCollection<UserProfile>(allUsersQuery);

    // Get the effective approval role — approvalRole field takes priority, fallback to role if it's an approval role
    const getEffectiveApprovalRole = (u: UserProfile): ApprovalRole | null => {
        if (u.approvalRole) return u.approvalRole;
        if (u.role === 'coo' || u.role === 'finanzas' || u.role === 'ceo' || u.role === 'accionista') return u.role;
        return null;
    };

    // Users currently assigned to each approval role FOR the selected company
    const assignedByRole = useMemo(() => {
        const map: Record<ApprovalRole, UserProfile[]> = { coo: [], finanzas: [], ceo: [], accionista: [] };
        if (!allUsers) return map;
        for (const u of allUsers) {
            if (u.companyId === selectedCompanyId) {
                const effectiveRole = getEffectiveApprovalRole(u);
                if (effectiveRole) map[effectiveRole].push(u);
            }
        }
        return map;
    }, [allUsers, selectedCompanyId]);

    // All users not currently assigned to an approval role in this company
    const availableUsers = useMemo(() => {
        if (!allUsers) return [];
        const assignedUids = new Set(
            Object.values(assignedByRole).flat().map(u => u.uid)
        );
        return allUsers.filter(u => !assignedUids.has(u.uid));
    }, [allUsers, assignedByRole]);

    const assignRole = async (userUid: string, role: ApprovalRole) => {
        if (!firestore || !selectedCompanyId) return;
        const targetUser = allUsers?.find(u => u.uid === userUid);
        if (!targetUser) return;
        setUpdating(userUid);
        try {
            const isBaseRole = targetUser.role === 'admin' || targetUser.role === 'operations' || targetUser.role === 'user' || targetUser.role === 'customer';
            if (isBaseRole) {
                // Keep their base role, set approvalRole separately
                await updateDoc(doc(firestore, 'users', userUid), { approvalRole: role, companyId: selectedCompanyId });
            } else {
                // User already has an approval role as their main role — update both
                await updateDoc(doc(firestore, 'users', userUid), { role, approvalRole: role, companyId: selectedCompanyId });
            }
            toast({ title: 'Rol asignado', description: `${targetUser.name} asignado como ${STEP_CONFIG.find(s => s.role === role)?.label}.` });
        } catch (error: unknown) {
            toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
        } finally {
            setUpdating(null);
        }
    };

    const removeRole = async (userUid: string) => {
        if (!firestore) return;
        const targetUser = allUsers?.find(u => u.uid === userUid);
        if (!targetUser) return;
        setUpdating(userUid);
        try {
            const isApprovalMainRole = targetUser.role === 'coo' || targetUser.role === 'finanzas' || targetUser.role === 'ceo' || targetUser.role === 'accionista';
            if (isApprovalMainRole) {
                await updateDoc(doc(firestore, 'users', userUid), { approvalRole: null, role: 'user' });
            } else {
                await updateDoc(doc(firestore, 'users', userUid), { approvalRole: null });
            }
            toast({ title: 'Rol removido', description: `${targetUser.name} ya no tiene rol de aprobación.` });
        } catch (error: unknown) {
            toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
        } finally {
            setUpdating(null);
        }
    };

    return (
        <div className="space-y-6">
            {/* Header + Company selector */}
            <Card className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5" />
                        Roles de Aprobación de Compras
                    </CardTitle>
                    <CardDescription>
                        Asigne una persona a cada paso del flujo de aprobación: <span className="font-medium">COO → Finanzas → CEO → Accionista</span>.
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

            {/* Step cards with assignment */}
            {selectedCompanyId && (
                usersLoading ? (
                    <SkeletonTable rows={4} cols={3} />
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {STEP_CONFIG.map((step, i) => {
                            const assigned = assignedByRole[step.role];
                            return (
                                <Card key={step.role} className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                                    <CardHeader className="pb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-muted-foreground">Paso {i + 1}</span>
                                            <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${roleBadgeColor(step.role)}`}>
                                                {step.label}
                                            </span>
                                        </div>
                                        <CardDescription className="text-xs">{step.description}</CardDescription>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        {/* Currently assigned users */}
                                        {assigned.length > 0 && (
                                            <div className="space-y-2">
                                                {assigned.map(u => (
                                                    <div key={u.uid} className="flex items-center justify-between bg-muted/50 rounded-lg px-3 py-2">
                                                        <div>
                                                            <p className="text-sm font-medium">{u.name}</p>
                                                            <p className="text-xs text-muted-foreground">{u.email}</p>
                                                        </div>
                                                        <Button
                                                            size="icon"
                                                            variant="ghost"
                                                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                                            onClick={() => removeRole(u.uid)}
                                                            disabled={updating === u.uid}
                                                        >
                                                            <X className="h-4 w-4" />
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Add user selector — show if multi or if none assigned yet */}
                                        {(step.multi || assigned.length === 0) && availableUsers.length > 0 && (
                                            <Select
                                                value=""
                                                onValueChange={(uid) => assignRole(uid, step.role)}
                                                disabled={updating !== null}
                                            >
                                                <SelectTrigger className="w-full">
                                                    <div className="flex items-center gap-2 text-muted-foreground">
                                                        <UserPlus className="h-3.5 w-3.5" />
                                                        <span className="text-sm">
                                                            {assigned.length === 0 ? 'Seleccionar persona...' : 'Agregar otra persona...'}
                                                        </span>
                                                    </div>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {availableUsers.map(u => {
                                                        const companyName = companies?.find(c => c.id === u.companyId)?.name;
                                                        return (
                                                            <SelectItem key={u.uid} value={u.uid}>
                                                                <div className="flex flex-col">
                                                                    <span>{u.name}</span>
                                                                    <span className="text-xs text-muted-foreground">{u.email}{companyName ? ` · ${companyName}` : ''}</span>
                                                                </div>
                                                            </SelectItem>
                                                        );
                                                    })}
                                                </SelectContent>
                                            </Select>
                                        )}

                                        {/* No available users message */}
                                        {assigned.length === 0 && availableUsers.length === 0 && (
                                            <p className="text-xs text-muted-foreground italic text-center py-2">
                                                No hay usuarios disponibles para asignar.
                                            </p>
                                        )}
                                    </CardContent>
                                </Card>
                            );
                        })}
                    </div>
                )
            )}

            {!selectedCompanyId && !companiesLoading && (
                <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
                    Seleccione una empresa para configurar los aprobadores.
                </div>
            )}
        </div>
    );
};
