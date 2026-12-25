import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { Project } from '@/types/project';

const NAME_MIN = 3;
const NAME_MAX = 60;
const DESC_MAX = 250;

interface RenameProjectDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RenameProjectDialog({ project, open, onOpenChange }: RenameProjectDialogProps) {
  const { updateProject } = useProject();
  const { userProfile } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    setName(project.name);
    setDescription(project.description || '');
  }, [open, project]);

  const trimmedName = name.trim();
  const nameLen = trimmedName.length;
  const nameError =
    nameLen === 0
      ? null
      : nameLen < NAME_MIN
        ? `Name must be at least ${NAME_MIN} characters`
        : nameLen > NAME_MAX
          ? `Name cannot exceed ${NAME_MAX} characters`
          : null;
  const descError = description.length > DESC_MAX ? `Description cannot exceed ${DESC_MAX} characters` : null;
  const isValid = nameLen >= NAME_MIN && nameLen <= NAME_MAX && !descError;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!project || !isValid) return;
    if (userProfile?.role !== 'admin') {
      toast.error('Only administrators can rename projects');
      return;
    }
    setSaving(true);
    try {
      await updateProject(project.id, {
        name: trimmedName,
        description: description.trim(),
      });
      toast.success(`Project renamed to "${trimmedName}"`);
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to rename project');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Rename project</DialogTitle>
          <DialogDescription>Update the project name and description.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rename-project-name">
                  Project Name <span className="text-destructive">*</span>
                </Label>
                <span className={cn('text-xs tabular-nums', nameLen > NAME_MAX ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                  {nameLen}/{NAME_MAX}
                </span>
              </div>
              <Input
                id="rename-project-name"
                value={name}
                onChange={(event) => setName(event.target.value.slice(0, NAME_MAX))}
                maxLength={NAME_MAX}
                aria-invalid={!!nameError}
                required
              />
              {nameError && <p className="text-xs text-destructive">{nameError}</p>}
            </div>
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="rename-project-description">Description (Optional)</Label>
                <span className={cn('text-xs tabular-nums', description.length > DESC_MAX ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                  {description.length}/{DESC_MAX}
                </span>
              </div>
              <Textarea
                id="rename-project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value.slice(0, DESC_MAX))}
                rows={3}
                maxLength={DESC_MAX}
              />
              {descError && <p className="text-xs text-destructive">{descError}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !isValid}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
