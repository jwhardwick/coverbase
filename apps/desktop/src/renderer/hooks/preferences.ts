let query: MediaQueryList | null = null;

function reducedMotion(): MediaQueryList | null {
  if (typeof matchMedia !== 'function') return null;
  query ??= matchMedia('(prefers-reduced-motion: reduce)');
  return query;
}

export const isStill = (): boolean => reducedMotion()?.matches ?? false;

function apply(): void {
  const root = document.documentElement;
  root.toggleAttribute('data-still', isStill());
  root.toggleAttribute(
    'data-glass',
    new URLSearchParams(location.search).has('glass'),
  );
}

export function startPreferences(): void {
  reducedMotion()?.addEventListener('change', apply);
  apply();
}
