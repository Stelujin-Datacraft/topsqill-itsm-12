import { useCallback, useEffect, useState } from 'react';
import { Boxes, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { backend } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SolutionDialog } from '@/components/solutions/SolutionDialog';
import { DeleteSolutionDialog } from '@/components/solutions/DeleteSolutionDialog';
import { solutionColor, solutionNameError, type Solution } from '@/lib/solutions/solutionBoard';
import { cn } from '@/lib/utils';
import type { Project } from '@/types/project';
import type { SolutionInput } from '@/hooks/useSolutions';

interface ProjectSolutionsDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function mutationError(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    if (/solutions_project_name_key|duplicate key/i.test(error.message)) {
      return 'A solution with this name already exists in this project.';
    }
    if (/row-level security|permission denied|No rows were/i.test(error.message)) {
      return 'Only administrators can add or remove solutions.';
    }
    return error.message;
  }
  return fallback;
}

export function ProjectSolutionsDialog({ project, open, onOpenChange }: ProjectSolutionsDialogProps) {
  const { userProfile } = useAuth();
  const isAdmin = userProfile?.role === 'admin';
  const [solutions, setSolutions] = useState<Solution[]>([]);
  const [formCounts, setFormCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Solution | null>(null);

  const load = useCallback(async () => {
    if (!project) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: solutionsError } = await backend
        .from('solutions')
        .select('*')
        .eq('project_id', project.id)
        .order('name', { ascending: true });
      if (solutionsError) throw solutionsError;
      const rows = (data || []) as Solution[];
      const counts: Record<string, number> = {};
      if (rows.length > 0) {
        const { data: links, error: linksError } = await backend
          .from('solution_forms')
          .select('solution_id')
          .in('solution_id', rows.map((row) => row.id));
        if (linksError) throw linksError;
        for (const link of (links || []) as { solution_id: string }[]) {
          counts[link.solution_id] = (counts[link.solution_id] || 0) + 1;
        }
      }
      setSolutions(rows);
      setFormCounts(counts);
    } catch (err) {
      setError(mutationError(err, 'Could not load solutions.'));
    } finally {
      setLoading(false);
    }
  }, [project]);

  useEffect(() => {
    if (!open || !project) return;
    void load();
  }, [open, project, load]);

  const requireAdmin = () => {
    if (isAdmin) return true;
    toast.error('Only administrators can add or remove solutions');
    return false;
  };

  const handleCreate = async (input: SolutionInput) => {
    if (!project || !requireAdmin()) return;
    const problem = solutionNameError(input.name, solutions);
    if (problem) throw new Error(problem);
    const { data, error: insertError } = await backend
      .from('solutions')
      .insert({
        organization_id: project.organization_id,
        project_id: project.id,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        color: input.color,
      })
      .select()
      .single();
    if (insertError || !data) throw new Error(mutationError(insertError, 'Could not create the solution.'));
    toast.success(`Solution "${(data as Solution).name}" added`);
    await load();
  };

  const handleDelete = async () => {
    if (!deleteTarget || !requireAdmin()) return;
    const { error: deleteError } = await backend.from('solutions').delete().eq('id', deleteTarget.id);
    if (deleteError) throw new Error(mutationError(deleteError, 'Could not remove the solution.'));
    toast.success(`Solution "${deleteTarget.name}" removed`);
    setDeleteTarget(null);
    await load();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Solutions</DialogTitle>
            <DialogDescription>
              {project ? `Add or remove solutions in ${project.name}.` : 'Add or remove solutions in this project.'}
            </DialogDescription>
          </DialogHeader>
          {isAdmin && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="icon-md mr-2" />
                Add solution
              </Button>
            </div>
          )}
          {loading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading solutions...</p>
          ) : error ? (
            <p className="py-8 text-center text-sm text-destructive">{error}</p>
          ) : solutions.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              <Boxes className="mx-auto mb-2 size-8 text-muted-foreground/50" />
              <p>No solutions in this project yet.</p>
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {solutions.map((solution) => (
                <div key={solution.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={cn('size-3 shrink-0 rounded-full', solutionColor(solution.color).dot)} />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{solution.name}</div>
                      {solution.description && (
                        <div className="truncate text-sm text-muted-foreground">{solution.description}</div>
                      )}
                      <div className="text-xs text-muted-foreground">
                        {formCounts[solution.id] || 0} {(formCounts[solution.id] || 0) === 1 ? 'form' : 'forms'}
                      </div>
                    </div>
                  </div>
                  {isAdmin && (
                    <Button
                      size="sm"
                      variant="outline"
                      title="Remove solution"
                      onClick={() => setDeleteTarget(solution)}
                    >
                      <Trash2 className="icon-md" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <SolutionDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        solutions={solutions}
        onSave={handleCreate}
      />
      <DeleteSolutionDialog
        solution={deleteTarget}
        formCount={deleteTarget ? formCounts[deleteTarget.id] || 0 : 0}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}
