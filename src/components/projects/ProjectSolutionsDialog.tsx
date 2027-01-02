import { useCallback, useEffect, useState } from 'react';
import { Boxes, Trash2 } from 'lucide-react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DeleteSolutionDialog } from '@/components/solutions/DeleteSolutionDialog';
import { solutionColor, type Solution } from '@/lib/solutions/solutionBoard';
import { cn } from '@/lib/utils';
import type { Project } from '@/types/project';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { OpenLink } from '@/components/shared/OpenLink';
import { useNavigate } from 'react-router-dom';
import { useListReorder } from '@/hooks/useListReorder';
import { sortBySavedOrder } from '@/lib/savedOrder';

interface ProjectSolutionsDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type AvailableSolution = Solution & { projectName: string };

function mutationError(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    if (/solutions_project_name_key|duplicate key|already exists in this project/i.test(error.message)) {
      return 'A solution with this name already exists in this project.';
    }
    if (/row-level security|permission denied|Only administrators|No rows were/i.test(error.message)) {
      return 'Only administrators can select or remove solutions.';
    }
    return error.message;
  }
  return fallback;
}

export function ProjectSolutionsDialog({ project, open, onOpenChange }: ProjectSolutionsDialogProps) {
  const { userProfile } = useAuth();
  const navigate = useNavigate();
  const isAdmin = userProfile?.role === 'admin';
  const [solutions, setSolutions] = useState<Solution[]>([]);
  const [available, setAvailable] = useState<AvailableSolution[]>([]);
  const [formCounts, setFormCounts] = useState<Record<string, number>>({});
  const [selectedId, setSelectedId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Solution | null>(null);
  const { busy: reorderBusy, move: moveSolution } = useListReorder('solutions', () => load(true));

  const load = useCallback(async (silent = false) => {
    if (!project) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [{ data, error: solutionsError }, { data: projectRows, error: projectsError }] = await Promise.all([
        backend
          .from('solutions')
          .select('*')
          .eq('organization_id', project.organization_id)
          .order('name', { ascending: true }),
        backend
          .from('projects')
          .select('id, name')
          .eq('organization_id', project.organization_id),
      ]);
      if (solutionsError) throw solutionsError;
      if (projectsError) throw projectsError;

      const projectNames = new Map(
        ((projectRows || []) as { id: string; name: string }[]).map((row) => [row.id, row.name]),
      );
      const rows = (data || []) as Solution[];
      const inProject = rows.filter((row) => row.project_id === project.id);
      const elsewhere = rows
        .filter((row) => row.project_id !== project.id)
        .map((row) => ({ ...row, projectName: projectNames.get(row.project_id) || 'Another project' }));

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

      setSolutions(sortBySavedOrder(inProject, (left, right) => left.name.localeCompare(right.name)));
      setAvailable(elsewhere);
      setFormCounts(counts);
      setSelectedId((current) => (elsewhere.some((row) => row.id === current) ? current : ''));
    } catch (err) {
      setError(mutationError(err, 'Could not load solutions.'));
    } finally {
      setLoading(false);
    }
  }, [project]);

  useEffect(() => {
    if (!open || !project) return;
    setSelectedId('');
    void load();
  }, [open, project, load]);

  const requireAdmin = () => {
    if (isAdmin) return true;
    toast.error('Only administrators can select or remove solutions');
    return false;
  };

  const handleSelect = async () => {
    if (!project || !selectedId || !requireAdmin()) return;
    const chosen = available.find((row) => row.id === selectedId);
    if (!chosen) return;
    setAssigning(true);
    try {
      const { error: assignError } = await backend.rpc('assign_solution_to_project', {
        _solution_id: chosen.id,
        _project_id: project.id,
      });
      if (assignError) throw assignError;
      toast.success(`Solution "${chosen.name}" selected`);
      setSelectedId('');
      await load();
    } catch (err) {
      toast.error(mutationError(err, 'Could not select the solution.'));
    } finally {
      setAssigning(false);
    }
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
              {project
                ? `Select a solution from the existing list for ${project.name}.`
                : 'Select a solution from the existing list.'}
            </DialogDescription>
          </DialogHeader>
          {isAdmin && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Select value={selectedId || undefined} onValueChange={setSelectedId} disabled={loading || available.length === 0}>
                  <SelectTrigger className="h-9" aria-label="Select solution">
                    <SelectValue placeholder={available.length === 0 ? 'No other solutions to select' : 'Select solution'} />
                  </SelectTrigger>
                  <SelectContent>
                    {available.map((solution) => (
                      <SelectItem key={solution.id} value={solution.id}>
                        {solution.name} · {solution.projectName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={() => void handleSelect()} disabled={!selectedId || assigning}>
                  {assigning ? 'Selecting…' : 'Select solution'}
                </Button>
              </div>
              {available.length === 0 && !loading && (
                <p className="text-xs text-muted-foreground">
                  Solutions from another project in this organisation appear in this list.
                </p>
              )}
            </div>
          )}
          {loading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading solutions...</p>
          ) : error ? (
            <p className="py-8 text-center text-sm text-destructive">{error}</p>
          ) : solutions.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              <Boxes className="mx-auto mb-2 size-8 text-module-forms" />
              <p>No solutions in this project yet.</p>
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {solutions.map((solution, index) => (
                <div key={solution.id} className="flex items-center gap-2">
                  {isAdmin && solutions.length > 1 && (
                    <ReorderButtons
                      canMoveUp={index > 0}
                      canMoveDown={index < solutions.length - 1}
                      disabled={reorderBusy}
                      onMoveUp={() => void moveSolution(solutions.map((item) => item.id), index, -1)}
                      onMoveDown={() => void moveSolution(solutions.map((item) => item.id), index, 1)}
                    />
                  )}
                  <div
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/30"
                    role="link"
                    tabIndex={0}
                    onClick={() => {
                      onOpenChange(false);
                      navigate(`/form-solutions/${solution.id}`);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onOpenChange(false);
                        navigate(`/form-solutions/${solution.id}`);
                      }
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn('size-3 shrink-0 rounded-full', solutionColor(solution.color).dot)} />
                      <div className="min-w-0">
                        <OpenLink to={`/form-solutions/${solution.id}`} className="truncate">
                          {solution.name}
                        </OpenLink>
                        {solution.description && (
                          <div className="truncate text-sm text-muted-foreground">{solution.description}</div>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {formCounts[solution.id] || 0} {(formCounts[solution.id] || 0) === 1 ? 'form' : 'forms'}
                        </div>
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
                      <Trash2 className="icon-md text-module-compliance" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <DeleteSolutionDialog
        solution={deleteTarget}
        formCount={deleteTarget ? formCounts[deleteTarget.id] || 0 : 0}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}
