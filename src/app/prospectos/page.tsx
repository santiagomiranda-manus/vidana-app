'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { collection, doc, query, where } from 'firebase/firestore';
import { Loader2, Plus } from 'lucide-react';
import { useFirebase, useUser, useDoc, useMemoFirebase, useCollection } from '@/firebase';
import { useUserProfile } from '@/context/user-profile-context';
import { AppShell, PageHeader } from '@/components/layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { isAdminRole } from '@/lib/constants';
import type { Prospect } from '@/lib/types';
import { ProspectListaTab } from './components/ProspectListaTab';
import { ProspectPipelineTab } from './components/ProspectPipelineTab';
import { ProspectDetailSheet } from './components/ProspectDetailSheet';
import { AddProspectModal } from './components/AddProspectModal';
import { MarcarGanadoDialog } from './components/MarcarGanadoDialog';
import { MarcarPerdidoSheet } from './components/MarcarPerdidoSheet';
import { PlantillasTab } from './components/PlantillasTab';

export default function ProspectosPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: userLoading } = useUser();
  const { userProfile, isLoading: profileLoading } = useUserProfile();
  const { firestore } = useFirebase();

  const [addOpen, setAddOpen] = useState(false);
  const [openProspectId, setOpenProspectId] = useState<string | null>(null);
  const [ganadoOpen, setGanadoOpen] = useState(false);
  const [perdidoOpen, setPerdidoOpen] = useState(false);

  // Deep-link support: ?id=<id> opens the detail sheet on load
  useEffect(() => {
    const id = searchParams.get('id');
    if (id) setOpenProspectId(id);
  }, [searchParams]);

  // Auth gate — only block on auth/profile loading per CLAUDE.md performance pattern
  useEffect(() => {
    if (!userLoading && !user) {
      router.replace('/login');
    }
  }, [userLoading, user, router]);

  useEffect(() => {
    if (!profileLoading && userProfile && !isAdminRole(userProfile.role)) {
      router.replace('/selection');
    }
  }, [profileLoading, userProfile, router]);

  const prospectRef = useMemoFirebase(
    () => firestore && openProspectId ? doc(firestore, 'prospects', openProspectId) : null,
    [firestore, openProspectId],
  );
  const { data: openProspect } = useDoc<Prospect>(prospectRef);

  // Dev-mode sanity probe: if `prospects` is reachable but the filtered query
  // returns 0, surface a hint about composite indexes. Catches the silent-empty
  // class of bug. Only fires once per page load.
  const probeQuery = useMemoFirebase(
    () => firestore && process.env.NODE_ENV !== 'production'
      ? query(collection(firestore, 'prospects'))
      : null,
    [firestore],
  );
  const { data: probe } = useCollection<Prospect>(probeQuery);
  const filteredProbe = useMemoFirebase(
    () => firestore && process.env.NODE_ENV !== 'production'
      ? query(collection(firestore, 'prospects'), where('archived', '==', false))
      : null,
    [firestore],
  );
  const { data: filteredCount } = useCollection<Prospect>(filteredProbe);
  const indexHintNeeded = useMemo(() => {
    if (process.env.NODE_ENV === 'production') return false;
    if (!probe || !filteredCount) return false;
    return probe.length > 0 && filteredCount.length === 0;
  }, [probe, filteredCount]);

  if (userLoading || profileLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }
  if (!user || !userProfile || !isAdminRole(userProfile.role)) return null;

  return (
    <AppShell>
      <div className="p-6 lg:p-8 max-w-7xl mx-auto">
        <PageHeader
          title="Prospectos"
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Nuevo prospecto
            </Button>
          }
        />

        {indexHintNeeded && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 mb-3">
            <strong>Aviso (solo en dev):</strong> hay prospectos pero la consulta filtrada por <code>archived: false</code> regresa vacío. Probablemente falta un índice compuesto en <code>firestore.indexes.json</code>.
          </div>
        )}

        <Tabs defaultValue="pipeline">
          <TabsList>
            <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
            <TabsTrigger value="lista">Lista</TabsTrigger>
            <TabsTrigger value="plantillas">Plantillas</TabsTrigger>
          </TabsList>

          <TabsContent value="pipeline" className="mt-3">
            <ProspectPipelineTab
              onOpenProspect={setOpenProspectId}
              onAddProspect={() => setAddOpen(true)}
            />
          </TabsContent>

          <TabsContent value="lista" className="mt-3">
            <ProspectListaTab
              onOpenProspect={setOpenProspectId}
              onAddProspect={() => setAddOpen(true)}
            />
          </TabsContent>

          <TabsContent value="plantillas" className="mt-3">
            <PlantillasTab />
          </TabsContent>
        </Tabs>
      </div>

      <AddProspectModal
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={(id) => setOpenProspectId(id)}
      />

      <ProspectDetailSheet
        prospect={openProspect ?? null}
        open={!!openProspectId && !!openProspect}
        onOpenChange={(o) => !o && setOpenProspectId(null)}
        onMarcarGanado={() => setGanadoOpen(true)}
        onMarcarPerdido={() => setPerdidoOpen(true)}
      />

      <MarcarGanadoDialog
        prospect={openProspect ?? null}
        open={ganadoOpen}
        onOpenChange={setGanadoOpen}
      />

      <MarcarPerdidoSheet
        prospect={openProspect ?? null}
        open={perdidoOpen}
        onOpenChange={setPerdidoOpen}
      />
    </AppShell>
  );
}
