'use client';

import { useState, useEffect } from 'react';
import { collection, addDoc, query, where, getDocs, limit } from 'firebase/firestore';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, AlertTriangle, ExternalLink } from 'lucide-react';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import {
  normalizeCompanyName, normalizeWebsite, findDuplicateCandidates,
  type DedupCandidate,
} from '@/lib/prospect-dedup';
import type { Prospect } from '@/lib/types';

interface AddProspectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (newId: string) => void;
}

export function AddProspectModal({ open, onOpenChange, onCreated }: AddProspectModalProps) {
  const [companyName, setCompanyName] = useState('');
  const [city, setCity] = useState('');
  const [stateInput, setStateInput] = useState('');
  const [website, setWebsite] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [industry, setIndustry] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [notes, setNotes] = useState('');
  const [assignToMe, setAssignToMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [duplicates, setDuplicates] = useState<DedupCandidate[]>([]);
  const [confirmOverride, setConfirmOverride] = useState(false);

  const { firestore } = useFirebase();
  const { user } = useUser();
  const { toast } = useToast();

  // Reset on close
  useEffect(() => {
    if (!open) {
      setCompanyName(''); setCity(''); setStateInput(''); setWebsite('');
      setLinkedinUrl(''); setAssignToMe(true);
      setIndustry(''); setContactName(''); setContactEmail(''); setContactRole('');
      setNotes(''); setDuplicates([]); setConfirmOverride(false); setSubmitting(false);
    }
  }, [open]);

  const canSubmit =
    companyName.trim().length > 0 &&
    city.trim().length > 0 &&
    !submitting &&
    (duplicates.length === 0 || confirmOverride);

  const handleSubmit = async () => {
    if (!firestore || !user) return;
    if (!canSubmit) return;

    setSubmitting(true);
    try {
      const nameNormalized = normalizeCompanyName(companyName);
      const websiteNormalized = normalizeWebsite(website || undefined);

      // Run dedup check unless operator already confirmed override
      if (!confirmOverride) {
        const candidates = await findDuplicateCandidates(
          { nameNormalized, websiteNormalized },
          async (n) => {
            const q = query(
              collection(firestore, 'prospects'),
              where('archived', '==', false),
              where('companyNameNormalized', '==', n),
              limit(5),
            );
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...(d.data() as Prospect) }));
          },
          async (w) => {
            const q = query(
              collection(firestore, 'prospects'),
              where('archived', '==', false),
              where('websiteNormalized', '==', w),
              limit(5),
            );
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...(d.data() as Prospect) }));
          },
          async () => {
            // For fuzzy matching, fetch a reasonable cap of recent prospects.
            // 200 is plenty until the prospect table grows substantially; revisit later.
            const q = query(
              collection(firestore, 'prospects'),
              where('archived', '==', false),
              limit(200),
            );
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...(d.data() as Prospect) }));
          },
        );
        if (candidates.length > 0) {
          setDuplicates(candidates);
          setSubmitting(false);
          return;
        }
      }

      const now = new Date().toISOString();
      const contacts = contactName.trim()
        ? [{
            name: contactName.trim(),
            ...(contactRole.trim() ? { role: contactRole.trim() } : {}),
            ...(contactEmail.trim() ? { email: contactEmail.trim() } : {}),
          }]
        : [];

      const docData: Omit<Prospect, 'id'> = {
        companyName: companyName.trim(),
        companyNameNormalized: nameNormalized,
        location: {
          city: city.trim(),
          ...(stateInput.trim() ? { state: stateInput.trim() } : {}),
          country: 'MX',
        },
        ...(industry.trim() ? { industry: industry.trim() } : {}),
        ...(website.trim() ? { website: website.trim() } : {}),
        ...(websiteNormalized ? { websiteNormalized } : {}),
        ...(linkedinUrl.trim() ? { linkedinUrl: linkedinUrl.trim() } : {}),
        ...(assignToMe && user ? { assignedTo: user.uid } : {}),
        stage: 'cold',
        stageEnteredAt: now,
        contacts,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        last_activity_at: now,
        last_activity_type: 'created',
        source: 'manual',
        addedVia: 'web',
        archived: false,
        createdAt: now,
        updatedAt: now,
        createdBy: user.uid,
      };

      const ref = await addDoc(collection(firestore, 'prospects'), docData);

      // Write the 'created' activity (await, not non-blocking — toast must not lie)
      await addDoc(collection(firestore, 'prospects', ref.id, 'activities'), {
        type: 'created',
        payload: {},
        at: now,
        by: user.uid,
      });

      toast({ title: 'Prospecto agregado', description: companyName.trim() });
      onCreated(ref.id);
      onOpenChange(false);
    } catch (err) {
      console.error('[AddProspectModal] create failed', err);
      toast({
        variant: 'destructive',
        title: 'No se pudo agregar el prospecto',
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo.',
      });
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuevo prospecto</DialogTitle>
          <DialogDescription>
            Empresa que estamos prospectando. La etapa inicial es <span className="font-semibold">En frío</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label htmlFor="p-company">Nombre de la empresa <span className="text-destructive">*</span></Label>
            <Input
              id="p-company"
              value={companyName}
              onChange={(e) => { setCompanyName(e.target.value); setDuplicates([]); setConfirmOverride(false); }}
              placeholder="Ej: Tiendas Soriana"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="p-city">Ciudad <span className="text-destructive">*</span></Label>
              <Input
                id="p-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ciudad de México"
              />
            </div>
            <div>
              <Label htmlFor="p-state">Estado</Label>
              <Input
                id="p-state"
                value={stateInput}
                onChange={(e) => setStateInput(e.target.value)}
                placeholder="CDMX"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="p-website">Sitio web</Label>
            <Input
              id="p-website"
              value={website}
              onChange={(e) => { setWebsite(e.target.value); setDuplicates([]); setConfirmOverride(false); }}
              placeholder="https://soriana.com"
            />
          </div>

          <div>
            <Label htmlFor="p-industry">Industria</Label>
            <Input
              id="p-industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="Retail / Manufactura / Tecnología…"
            />
          </div>

          <div>
            <Label htmlFor="p-linkedin">LinkedIn (opcional)</Label>
            <Input
              id="p-linkedin"
              value={linkedinUrl}
              onChange={(e) => setLinkedinUrl(e.target.value)}
              placeholder="https://linkedin.com/company/…"
            />
          </div>

          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <input
              type="checkbox"
              checked={assignToMe}
              onChange={(e) => setAssignToMe(e.target.checked)}
              className="h-3.5 w-3.5 accent-primary"
            />
            Asignármelo
          </label>

          <div className="rounded-md border bg-muted/30 p-3 space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Contacto principal (opcional)</p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Nombre"
              />
              <Input
                value={contactRole}
                onChange={(e) => setContactRole(e.target.value)}
                placeholder="Cargo"
              />
            </div>
            <Input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="email@empresa.com"
            />
          </div>

          <div>
            <Label htmlFor="p-notes">Notas iniciales</Label>
            <Textarea
              id="p-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contexto inicial, contactos calientes, fuente del prospecto…"
              rows={3}
            />
          </div>

          {duplicates.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                <AlertTriangle className="h-4 w-4" />
                Posibles duplicados
              </div>
              <p className="text-xs text-amber-800/80">
                Ya existe uno o más prospectos parecidos. Confirma que es uno nuevo o abre el existente.
              </p>
              <ul className="space-y-1">
                {duplicates.map((c) => (
                  <li key={c.prospect.id} className="flex items-center justify-between gap-2 text-sm bg-white/60 rounded p-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{c.prospect.companyName}</div>
                      <div className="text-xs text-muted-foreground">
                        {c.reason === 'exact_name' && 'Mismo nombre normalizado'}
                        {c.reason === 'exact_website' && 'Mismo sitio web'}
                        {c.reason === 'similar_name' && `Nombre similar (${Math.round(c.similarity * 100)}%)`}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      onClick={() => {
                        if (c.prospect.id) {
                          onCreated(c.prospect.id);
                          onOpenChange(false);
                        }
                      }}
                    >
                      <ExternalLink className="h-3 w-3 mr-1" />
                      Abrir
                    </Button>
                  </li>
                ))}
              </ul>
              <label className="flex items-center gap-2 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmOverride}
                  onChange={(e) => setConfirmOverride(e.target.checked)}
                />
                Crear de todos modos (es un prospecto distinto)
              </label>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {submitting && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
            {duplicates.length > 0 && confirmOverride ? 'Crear de todos modos' : 'Crear prospecto'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
