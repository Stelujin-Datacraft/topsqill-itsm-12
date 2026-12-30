import { useState } from 'react';
import { Database } from 'lucide-react';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { toast } from '@/hooks/use-toast';
import { notifyRecordsWritten } from '@/lib/calculations/runtime';
import {
  DUMMY_RECORD_DEFAULT,
  DUMMY_RECORD_MAX,
  DUMMY_RECORD_MIN,
  buildDummySubmissionData,
  clampDummyCount,
  crossReferenceTargetIds,
  type DummyLinkedRecord,
} from '@/lib/dummyFormData';
import type { Form, FormField } from '@/types/form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LoadDummyDataButtonProps {
  form: Form | null;
  disabled?: boolean;
  needsSave?: boolean;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function loadSavedFields(formId: string): Promise<FormField[]> {
  const { data, error } = await supabase
    .from('form_fields')
    .select('id, field_type, label, options, validation, custom_config, required')
    .eq('form_id', formId);
  if (error) throw error;
  return (data || []).map((field: any) => ({
    id: field.id,
    type: field.field_type,
    label: field.label,
    required: Boolean(field.required),
    options: parseJson(field.options, undefined),
    validation: parseJson(field.validation, undefined),
    customConfig: parseJson(field.custom_config, undefined),
  }));
}

async function loadLinkedRecords(formIds: string[]): Promise<Record<string, DummyLinkedRecord[]>> {
  const linked: Record<string, DummyLinkedRecord[]> = {};
  for (const formId of formIds) {
    const { data, error } = await supabase
      .from('form_submissions')
      .select('id, submission_ref_id, form_id')
      .eq('form_id', formId)
      .limit(20);
    if (error) throw error;
    linked[formId] = (data || []) as DummyLinkedRecord[];
  }
  return linked;
}

export function LoadDummyDataButton({ form, disabled, needsSave }: LoadDummyDataButtonProps) {
  const { userProfile } = useAuth();
  const { currentOrganization } = useOrganization();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(String(DUMMY_RECORD_DEFAULT));
  const [loading, setLoading] = useState(false);

  if (!form?.id) return null;

  const loadDummyData = async () => {
    if (needsSave) {
      toast({
        title: 'Save the form first',
        description: 'Dummy data uses the saved fields on this form.',
        variant: 'destructive',
      });
      return;
    }
    setLoading(true);
    try {
      const fields = await loadSavedFields(form.id);
      if (!fields.length) {
        toast({
          title: 'No fields to fill',
          description: 'Add fields to this form before loading dummy data.',
          variant: 'destructive',
        });
        return;
      }
      let groupId: string | null = null;
      if (fields.some((field) => (field.type as string) === 'group-picker') && currentOrganization?.id) {
        const { data } = await supabase
          .from('groups')
          .select('id')
          .eq('organization_id', currentOrganization.id)
          .limit(1);
        groupId = data?.[0]?.id || null;
      }

      const linkedRecords = await loadLinkedRecords(crossReferenceTargetIds(fields));
      const recordCount = clampDummyCount(Number(count));
      const token = Date.now().toString(36);
      const rows = Array.from({ length: recordCount }, (_, index) => ({
        form_id: form.id,
        submission_data: buildDummySubmissionData(fields, index, {
          currentUserId: userProfile?.id,
          groupId,
          linkedRecords,
          token,
        }),
        submitted_by: userProfile?.id || null,
        submitted_at: new Date().toISOString(),
      }));

      const { data, error } = await supabase.from('form_submissions').insert(rows).select();
      if (error) throw error;
      notifyRecordsWritten(data);
      setOpen(false);
      toast({
        title: 'Dummy data loaded',
        description: `${recordCount} sample ${recordCount === 1 ? 'record' : 'records'} added to ${form.name}.`,
      });
    } catch (error) {
      toast({
        title: 'Dummy data was not loaded',
        description: error instanceof Error ? error.message : 'The sample records could not be saved.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={disabled}>
        <Database className="h-3.5 w-3.5 mr-1" />
        Load dummy data
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Load dummy data</DialogTitle>
            <DialogDescription>
              Add sample records to {form.name}. Each field is filled from its type and options. Cross-reference fields link an existing record when the linked form already has records.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="dummy-record-count">Number of records</Label>
            <Input
              id="dummy-record-count"
              type="number"
              min={DUMMY_RECORD_MIN}
              max={DUMMY_RECORD_MAX}
              value={count}
              onChange={(event) => setCount(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Enter a number from {DUMMY_RECORD_MIN} to {DUMMY_RECORD_MAX}. File, image, and signature fields stay empty.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={loading}>Cancel</Button>
            <Button onClick={loadDummyData} disabled={loading || needsSave}>
              {loading ? 'Loading...' : 'Load dummy data'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
