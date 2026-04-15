'use client';

/**
 * Inline error fallback for Proveedores sub-sections.
 *
 * Used by ErrorBoundary wrappers around each tab's top-level content so a
 * runtime error in one tab doesn't nuke the whole Proveedores page.
 *
 * Pass a short `section` label (e.g. "las cotizaciones", "el catálogo") to
 * get a context-appropriate Spanish message. Omit it for a generic fallback.
 */
export function SectionErrorFallback({ section }: { section?: string }) {
  const target = section ?? 'esta sección';
  return (
    <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-8 text-center text-sm text-destructive">
      Ocurrió un error al cargar {target}. Recarga la página.
    </div>
  );
}
