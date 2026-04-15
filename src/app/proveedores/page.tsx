'use client';

import { useUser } from '@/firebase';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useUserProfile } from '@/context/user-profile-context';
import { AppShell, PageHeader } from '@/components/layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Loader2, ShieldAlert } from 'lucide-react';
import { isAdminRole } from '@/lib/constants';
import { NuevaOrdenTab } from './components/tabs/NuevaOrdenTab';
import { CompararTab } from './components/tabs/CompararTab';
import { OrdenesTab } from './components/tabs/OrdenesTab';
import { CotizacionesTab } from './components/tabs/CotizacionesTab';
import { ProveedoresTab } from './components/tabs/ProveedoresTab';
import { CatalogoTab } from './components/tabs/CatalogoTab';

export default function ProveedoresPage() {
  const router = useRouter();
  const { user, isLoading: userLoading } = useUser();
  const { userProfile, isLoading: profileLoading } = useUserProfile();

  useEffect(() => {
    if (!userLoading && !user) router.replace('/login');
  }, [user, userLoading, router]);

  if (userLoading || profileLoading) {
    return (
      <AppShell>
        <div className="flex h-[60vh] w-full items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin" />
        </div>
      </AppShell>
    );
  }

  if (!isAdminRole(userProfile?.role)) {
    return (
      <AppShell>
        <div className="flex flex-col items-center justify-center h-[60vh] text-center gap-2">
          <ShieldAlert className="h-10 w-10 text-muted-foreground" />
          <p className="text-muted-foreground">No tienes acceso a Proveedores.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="p-4 sm:p-6 space-y-6">
        <PageHeader title="Proveedores" subtitle="Compara precios, arma órdenes y envíalas" />
        <Tabs defaultValue="nueva">
          <TabsList className="flex flex-wrap gap-1">
            <TabsTrigger value="nueva">Nueva orden</TabsTrigger>
            <TabsTrigger value="comparar">Comparar</TabsTrigger>
            <TabsTrigger value="ordenes">Órdenes</TabsTrigger>
            <TabsTrigger value="cotizaciones">Cotizaciones</TabsTrigger>
            <TabsTrigger value="proveedores">Proveedores</TabsTrigger>
            <TabsTrigger value="catalogo">Catálogo</TabsTrigger>
          </TabsList>
          <TabsContent value="nueva" className="mt-6"><NuevaOrdenTab /></TabsContent>
          <TabsContent value="comparar" className="mt-6"><CompararTab /></TabsContent>
          <TabsContent value="ordenes" className="mt-6"><OrdenesTab /></TabsContent>
          <TabsContent value="cotizaciones" className="mt-6"><CotizacionesTab /></TabsContent>
          <TabsContent value="proveedores" className="mt-6"><ProveedoresTab /></TabsContent>
          <TabsContent value="catalogo" className="mt-6"><CatalogoTab /></TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
