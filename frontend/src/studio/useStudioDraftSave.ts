import { useLayoutEffect, useRef, useState } from 'react';

export function useStudioDraftSave(fallbackError: string) {
  const pending = useRef(false);
  const mounted = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (error) alert.current?.focus({ preventScroll: true });
  }, [error]);

  async function save(change: () => Promise<void>, onCommit: () => void) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await change();
      if (mounted.current) onCommit();
    } catch (issue) {
      if (mounted.current) setError(issue instanceof Error ? issue.message : fallbackError);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return { alert, error, clearError: () => setError(''), save, saving };
}
