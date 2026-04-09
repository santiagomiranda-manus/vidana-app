'use client';

import { useState, useMemo, type FC } from 'react';
import { useFirebase, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, doc, orderBy, updateDoc, deleteField } from 'firebase/firestore';
import { type Company, type CompanyApprover, type UserProfile } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { ShieldCheck, Building2, UserPlus, X } from 'lucide-react';
import { SkeletonTable } from '@/components/ui/skeleton-layouts';

type ApprovalStep = 'coo' | 'finanzas' | 'ceo' | 'accionista';

const STEP_CONFIG: { step: ApprovalStep; label: string; description: string }[] = [
    { step: 'coo', label: 'COO', description: 'Aprueba solicitudes en primera instancia' },
    { step: 'finanzas', label: 'Finanzas', description: 'Aprueba después del COO' },
    { step: 'ceo', label: 'CEO', description: 'Aprueba después de Finanzas' },
    { step: 'accionista', label: 'Accionista', description: 'Aprobación final (puede ser más de uno)' },
];

const roleBadgeColor = (step: ApprovalStep) => {
    switch (step) {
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
    const [updating, setUpdating] = useState(false);

    // Load companies
    const companiesQuery = useMemoFirebase(() =>
        firestore ? query(collection(firestore, 'companies'), orderBy('name')) : null,
    [firestore]);
    const { data: companies, isLoading: companiesLoading } = useCollection<Company>(companiesQuery);

    // Load the selected company doc (for approvers field)
    const companyDocRef = useMemoFirebase(() =>
        firestore && selectedCompanyId ? doc(firestore, `companies/${selectedCompanyId}`) : null,
    [firestore, selectedCompanyId]);
    const { data: selectedCompany, isLoading: companyLoading } = useDoc<Company>(companyDocRef);

    // Load ALL users for the dropdown
    const allUsersQuery = useMemoFirebase(() =>
        firestore && selectedCompanyId
            ? query(collection(firestore, 'users'), orderBy('name'))
            : null,
    [firestore, selectedCompanyId]);
    const { data: allUsers, isLoading: usersLoading } = useCollection<UserProfile>(allUsersQuery);

    const approvers = selectedCompany?.approvers ?? {};

    // Users already assigned to any step in this company
    const assignedUids = useMemo(() => {
        const uids = new Set<string>();
        for (const list of Object.values(approvers)) {
            if (Array.isArray(list)) list.forEach(a => uids.add(a.uid));
        }
        return uids;
    }, [approvers]);

    // Available users (not yet assigned to any step in this company)
    const availableUsers = useMemo(() => {
        if (!allUsers) return [];
        return allUsers.filter(u => !assignedUids.has(u.uid));
    }, [allUsers, assignedUids]);

    const assignApprover = async (userUid: string, step: ApprovalStep) => {
        if (!firestore || !selectedCompanyId) return;
        const targetUser = allUsers?.find(u => u.uid === userUid);
        if (!targetUser) return;
        setUpdating(true);
        try {
            const newApprover: CompanyApprover = { uid: targetUser.uid, name: targetUser.name, email: targetUser.email };
            const currentList = approvers[step] ?? [];
            await updateDoc(doc(firestore, 'companies', selectedCompanyId), {
                [`approvers.${step}`]: [...currentList, newApprover],
            });
            toast({ title: 'Aprobador asignado', description: `${targetUser.name} asignado como ${STEP_CONFIG.find(s => s.step === step)?.label}.` });
        } catch (error: unknown) {
            toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
        } finally {
            setUpdating(false);
        }
    };

    const removeApprover = async (userUid: string, step: ApprovalStep) => {
        if (!firestore || !selectedCompanyId) return;
        const currentList = approvers[step] ?? [];
        const updated = currentList.filter(a => a.uid !== userUid);
        setUpdating(true);
        try {
            await updateDoc(doc(firestore, 'companies', selectedCompanyId), {
                [`approvers.${step}`]: updated.length > 0 ? updated : deleteField(),
            });
            toast({ title: 'Aprobador removido' });
        } catch (error: unknown) {
            toast({ variant: 'destructive', title: 'Error', description: error instanceof Error ? error.message : 'Error desconocido' });
        } finally {
            setUpdating(false);
        }
    };

    const isLoading = usersLoading || companyLoading;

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
                        Asigne personas a cada paso del flujo de aprobación: <span className="font-medium">COO → Finanzas → CEO → Accionista</span>.
                        <br />La misma persona puede ser asignada a múltiples empresas.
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

            {/* Step cards */}
            {selectedCompanyId && (
                isLoading ? (
                    <SkeletonTable rows={4} cols={3} />
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {STEP_CONFIG.map((config, i) => {
                            const assigned = approvers[config.step] ?? [];
                            return (
                                <Card key={config.step} className="rounded-xl shadow-card hover:shadow-card-hover transition-all duration-200">
                                    <CardHeader className="pb-3">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-muted-foreground">Paso {i + 1}</span>
                                            <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${roleBadgeColor(config.step)}`}>
                                                {config.label}
                                            </span>
                                        </div>
                                        <CardDescription className="text-xs">{config.description}</CardDescription>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        {/* Currently assigned */}
                                        {assigned.length > 0 && (
                                            <div className="space-y-2">
                                                {assigned.map(a => (
                                                    <div key={a.uid} className="flex items-center justify-between bg-muted/50 rounded-lg px-3 py-2">
                                                        <div>
                                                            <p className="text-sm font-medium">{a.name}</p>
                                                            <p className="text-xs text-muted-foreground">{a.email}</p>
                                                        </div>
                                                        <Button
                                                            size="icon"
                                                            variant="ghost"
                                                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                                            onClick={() => removeApprover(a.uid, config.step)}
                                                            disabled={updating}
                                                        >
                                                            <X className="h-4 w-4" />
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Add user selector */}
                                        {availableUsers.length > 0 && (
                                            <Select
                                                value=""
                                                onValueChange={(uid) => assignApprover(uid, config.step)}
                                                disabled={updating}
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
                                                        const userCompany = companies?.find(c => c.id === u.companyId)?.name;
                                                        return (
                                                            <SelectItem key={u.uid} value={u.uid}>
                                                                <div className="flex flex-col">
                                                                    <span>{u.name}</span>
                                                                    <span className="text-xs text-muted-foreground">{u.email}{userCompany ? ` · ${userCompany}` : ''}</span>
                                                                </div>
                                                            </SelectItem>
                                                        );
                                                    })}
                                                </SelectContent>
                                            </Select>
                                        )}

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
