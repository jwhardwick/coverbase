export function isTyping(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return true;
  const el = e.target instanceof HTMLElement ? e.target : null;
  return (
    el !== null &&
    (el.isContentEditable ||
      el.matches(
        'textarea, select, input:not([type=checkbox], [type=radio], [type=button])',
      ))
  );
}

export function isBack(e: KeyboardEvent): boolean {
  if ((e.metaKey && e.key === '[') || (e.altKey && e.key === 'ArrowLeft'))
    return true;
  return (e.key === 'Escape' || e.key === 'ArrowLeft') && !isTyping(e);
}
