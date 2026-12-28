/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import { backend as supabase } from '@/services/api';

export async function calculationsApi(operation: string, body: Record<string, any> = {}): Promise<any> {
  const { data, error } = await supabase.functions.invoke('form-calculations', { body: { ...body, operation } });
  if (error) throw new Error(error.message || 'Calculation request failed');
  if (!data) throw new Error('The calculation service returned no response');
  if ((data as any).success === false) throw new Error((data as any).error || 'Calculation request failed');
  return data;
}

let automatic: { at: number; p: Promise<boolean> } | null = null;

/** Whether the server recalculates records after any change, so the browser does not have to. */
export function serverRecalculates(): Promise<boolean> {
  if (automatic && Date.now() - automatic.at < 5 * 60_000) return automatic.p;
  const p = (async () => {
    const { data } = await supabase.auth.getSession();
    if (!data?.session) return false;
    return (await calculationsApi('capabilities')).automatic === true;
  })().catch(() => false);
  automatic = { at: Date.now(), p };
  void p.then(ok => { if (!ok) automatic = { at: Date.now() - 4 * 60_000, p }; });
  return p;
}
