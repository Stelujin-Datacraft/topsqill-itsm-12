import { useMemo, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Boxes, Calendar, Plus } from 'lucide-react';
import DashboardLayout from '@/components/DashboardLayout';
import { PageBackButton } from '@/components/PageBackButton';
import NoProjectSelected from '@/components/NoProjectSelected';
import { OpenLink } from '@/components/shared/OpenLink';
import { PagePanel } from '@/components/shared/PagePanel';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { ViewModeToggle } from '@/components/shared/ViewModeToggle';
import { copyText } from '@/lib/copyText';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SolutionDialog } from '@/components/solutions/SolutionDialog';
import { AddFormsDialog } from '@/components/solutions/AddFormsDialog';
import { DeleteSolutionDialog } from '@/components/solutions/DeleteSolutionDialog';
import { SolutionRowActions } from '@/components/solutions/SolutionRowActions';
import { useProject } from '@/contexts/ProjectContext';
import { useFormsData } from '@/hooks/useFormsData';
import { useSolutions } from '@/hooks/useSolutions';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { cn } from '@/lib/utils';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import {
  columnsVisibleToViewer,
  groupFormsBySolution,
  solutionColor,
  type Solution,
} from '@/lib/solutions/solutionBoard';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { useListReorder } from '@/hooks/useListReorder';
import { canManageInstalledSolution, isInstalledSolution } from '@/lib/solutions/solutionAccess';

type ViewMode = 'grid' | 'list';
const VIEW_STORAGE_KEY = 'solutions-view-mode';

function initialViewMode(): ViewMode {
  const saved = typeof window !== 'undefined' ? window.localStorage.getItem(VIEW_STORAGE_KEY) : null;
  return saved === 'grid' ? 'grid' : 'list';
}

const Solutions = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const { forms, loading: formsLoading } = useFormsData();
  const { getVisibleResources, hasPermission, isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const { solutionGrants, solutionGrantsEnforced } = useEntitlements();
  const {
    solutions,
    links,
    formSolutionIds,
    loading,
    error,
    createSolution,
    updateSolution,
    setSolutionStatus,
    duplicateSolution,
    deleteSolution,
    moveForms,
    reload,
  } = useSolutions();
  const { busy: reorderBusy, move: moveSolution } = useListReorder('solutions', () => reload(true));
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Solution | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<Solution | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Solution | null>(null);
  const [busySolutionId, setBusySolutionId] = useState<string | null>(null);

  const canManage = isOrgAdmin || isProjectAdmin || hasPermission('forms', 'update');
  const canAdminSolutions = isOrgAdmin;
  const canChangeSolution = (solution: Solution) =>
    canManage && canManageInstalledSolution(solution, solutionGrants, solutionGrantsEnforced);
  const visibleForms = useMemo(() => getVisibleResources('forms', forms), [getVisibleResources, forms]);
  const columns = useMemo(
    () => columnsVisibleToViewer(groupFormsBySolution(solutions, links, visibleForms), canManage),
    [solutions, links, visibleForms, canManage],
  );
  const hasSolutions = columns.some((column) => column.solution);
  const term = query.trim().toLowerCase();
  const solutionColumns = columns.filter(
    (column) =>
      column.solution &&
      (!term ||
        column.solution.name.toLowerCase().includes(term) ||
        (column.solution.description || '').toLowerCase().includes(term)),
  );
  const solutionIds = solutions.map((solution) => solution.id);
  const canReorder = canAdminSolutions && !term && solutionIds.length > 1;
  const changeView = (mode: ViewMode) => {
    setViewMode(mode);
    window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
  };

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (solution: Solution) => {
    setEditing(solution);
    setDialogOpen(true);
  };

  const handleCopyId = (event: MouseEvent<HTMLButtonElement>, solutionId: string) => {
    event.stopPropagation();
    void copyText(solutionId)
      .then(() => toast.success('Solution ID copied to clipboard'))
      .catch(() => toast.error('Could not copy solution ID'));
  };
  const handleAddForms = (event: MouseEvent<HTMLButtonElement>, solution: Solution) => {
    event.stopPropagation();
    setAddTarget(solution);
  };
  const handleEdit = (event: MouseEvent<HTMLButtonElement>, solution: Solution) => {
    event.stopPropagation();
    openEdit(solution);
  };
  const handleDelete = (event: MouseEvent<HTMLButtonElement>, solution: Solution) => {
    event.stopPropagation();
    setDeleteTarget(solution);
  };
  const handleDuplicate = (event: MouseEvent<HTMLButtonElement>, solution: Solution) => {
    event.stopPropagation();
    setBusySolutionId(solution.id);
    void duplicateSolution(solution.id)
      .then((created) => toast.success(`Solution "${created.name}" duplicated`))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not duplicate the solution'))
      .finally(() => setBusySolutionId(null));
  };
  const handleToggleStatus = (event: MouseEvent<HTMLButtonElement>, solution: Solution) => {
    event.stopPropagation();
    const nextStatus = solution.status === 'inactive' ? 'active' : 'inactive';
    setBusySolutionId(solution.id);
    void setSolutionStatus(solution.id, nextStatus)
      .then(() => toast.success(nextStatus === 'inactive' ? 'Solution marked inactive' : 'Solution activated'))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not update the solution status'))
      .finally(() => setBusySolutionId(null));
  };

  const actionsFor = (solution: Solution, compact = false) => (
    <SolutionRowActions
      solution={solution}
      canManage={canChangeSolution(solution)}
      canDelete={canAdminSolutions && !isInstalledSolution(solution)}
      canDuplicate={canAdminSolutions}
      compact={compact}
      busy={busySolutionId === solution.id}
      onCopyId={handleCopyId}
      onDuplicate={handleDuplicate}
      onAddForms={handleAddForms}
      onEdit={handleEdit}
      onToggleStatus={handleToggleStatus}
      onDelete={handleDelete}
    />
  );

  const solutionStatus = (solution: Solution) => solution.status === 'inactive' ? 'Inactive' : 'Active';

  if (!currentProject) {
    return (
      <DashboardLayout
        title={t('solutions.title', 'Solutions')}
        back={<PageBackButton to="/projects" />}
      >
        <NoProjectSelected />
      </DashboardLayout>
    );
  }

  const actions = canAdminSolutions ? (
    <Button onClick={openCreate}>
      <Plus className="icon-md me-2" />
      {t('solutions.create', 'Create solution')}
    </Button>
  ) : null;

  const formatSolutionDate = (value?: string) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? format(date, 'MMM d, yyyy') : '';
  };

  const renderGrid = () => (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {solutionColumns.map(({ solution }) => (
        <Card
          key={solution!.id}
          className="min-w-0 cursor-pointer overflow-hidden transition-shadow hover:shadow-md"
          onClick={() => navigate(`/form-solutions/${solution!.id}`)}
        >
          <CardHeader className="space-y-2">
            <CardTitle className="flex items-center gap-2 text-lg leading-snug">
              {canReorder && (
                <ReorderButtons
                  canMoveUp={solutionIds.indexOf(solution!.id) > 0}
                  canMoveDown={solutionIds.indexOf(solution!.id) < solutionIds.length - 1}
                  disabled={reorderBusy}
                  onMoveUp={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), -1)}
                  onMoveDown={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), 1)}
                />
              )}
              <span className={cn('h-3 w-3 shrink-0 rounded-full', solutionColor(solution!.color).dot)} />
              <OpenLink to={`/form-solutions/${solution!.id}`}>{solution!.name}</OpenLink>
            </CardTitle>
            {solution!.description && <p className="line-clamp-2 text-sm text-muted-foreground">{solution!.description}</p>}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" />
                {formatSolutionDate(solution!.created_at)}
              </span>
              <div className="flex items-center gap-1">
                {isInstalledSolution(solution!) && (
                  <Badge variant="secondary" className="font-normal">{t('solutions.granted', 'Granted')}</Badge>
                )}
                <Badge className={activeInactiveBadgeClass(solutionStatus(solution!))}>{solutionStatus(solution!)}</Badge>
              </div>
            </div>
            <div className="flex flex-nowrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
              {actionsFor(solution!)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );

  const renderList = () => (
    <div>
      <div className="space-y-3 sm:hidden">
        {solutionColumns.map(({ solution }) => (
          <Card
            key={solution!.id}
            className="cursor-pointer transition-colors hover:bg-muted/30"
            onClick={() => navigate(`/form-solutions/${solution!.id}`)}
          >
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start gap-2">
                {canReorder && (
                  <ReorderButtons
                    canMoveUp={solutionIds.indexOf(solution!.id) > 0}
                    canMoveDown={solutionIds.indexOf(solution!.id) < solutionIds.length - 1}
                    disabled={reorderBusy}
                    onMoveUp={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), -1)}
                    onMoveDown={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), 1)}
                  />
                )}
                <span className={cn('mt-1.5 h-3 w-3 shrink-0 rounded-full', solutionColor(solution!.color).dot)} />
                <div className="min-w-0">
                  <OpenLink to={`/form-solutions/${solution!.id}`} className="font-medium">{solution!.name}</OpenLink>
                  {solution!.description && (
                    <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{solution!.description}</div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge className={cn('text-xs', activeInactiveBadgeClass(solutionStatus(solution!)))}>{solutionStatus(solution!)}</Badge>
                {isInstalledSolution(solution!) && (
                  <Badge variant="secondary" className="font-normal">{t('solutions.granted', 'Granted')}</Badge>
                )}
                {formatSolutionDate(solution!.created_at) && (
                  <span className="flex items-center gap-1">
                    <Calendar className="icon-xs" />
                    {formatSolutionDate(solution!.created_at)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 border-t pt-1" onClick={(event) => event.stopPropagation()}>
                {actionsFor(solution!, true)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              {canReorder && <TableHead className="w-10" />}
              <TableHead>Solution Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="whitespace-nowrap">Created Date</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {solutionColumns.map(({ solution }) => (
              <TableRow
                key={solution!.id}
                className="cursor-pointer hover:bg-muted/50"
                onClick={() => navigate(`/form-solutions/${solution!.id}`)}
              >
                {canReorder && (
                  <TableCell className="w-10 pr-0">
                    <ReorderButtons
                      canMoveUp={solutionIds.indexOf(solution!.id) > 0}
                      canMoveDown={solutionIds.indexOf(solution!.id) < solutionIds.length - 1}
                      disabled={reorderBusy}
                      onMoveUp={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), -1)}
                      onMoveDown={() => void moveSolution(solutionIds, solutionIds.indexOf(solution!.id), 1)}
                    />
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex items-start gap-2">
                    <span className={cn('mt-1.5 h-3 w-3 shrink-0 rounded-full', solutionColor(solution!.color).dot)} />
                    <div>
                      <OpenLink to={`/form-solutions/${solution!.id}`}>{solution!.name}</OpenLink>
                      {solution!.description && (
                        <div className="text-sm text-muted-foreground">{solution!.description}</div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge className={activeInactiveBadgeClass(solutionStatus(solution!))}>{solutionStatus(solution!)}</Badge>
                    {isInstalledSolution(solution!) && (
                      <Badge variant="secondary" className="font-normal">{t('solutions.granted', 'Granted')}</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Calendar className="icon-md text-muted-foreground" />
                    <span className="whitespace-nowrap text-sm">{formatSolutionDate(solution!.created_at)}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-nowrap items-center" onClick={(event) => event.stopPropagation()}>
                    {actionsFor(solution!)}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  const renderBody = () => {
    if (loading || formsLoading) return <LoadingScreen message={t('solutions.loading', 'Loading solutions…')} />;
    if (error) {
      return (
        <div className="py-12 text-center">
          <h3 className="mb-2 text-lg font-semibold">{t('solutions.loadFailed', 'Solutions could not be loaded')}</h3>
          <p className="text-muted-foreground">{error}</p>
        </div>
      );
    }
    if (!hasSolutions) {
      return (
        <div className="space-y-4 py-12 text-center">
          <Boxes className="mx-auto h-12 w-12 text-module-forms" />
          <div>
            <h3 className="text-lg font-semibold">{t('solutions.noneTitle', 'No solutions yet')}</h3>
            <p className="mx-auto max-w-md text-muted-foreground">
              {canAdminSolutions
                ? t('solutions.noneDescription', 'Create a solution to group related forms, then add forms to it.')
                : t('solutions.noneVisibleDescription', 'You will see a solution here once your role gives you access to one of its forms.')}
            </p>
          </div>
          {canAdminSolutions && (
            <p className="text-sm text-muted-foreground">
              {t('solutions.noneCreateHint', 'Use Create solution in the header to get started.')}
            </p>
          )}
        </div>
      );
    }
    if (solutionColumns.length === 0) {
      return <p className="py-12 text-center text-muted-foreground">{t('solutions.noMatches', 'No solutions match your search.')}</p>;
    }
    return viewMode === 'grid' ? renderGrid() : renderList();
  };

  return (
    <DashboardLayout
      title={t('solutions.title', 'Solutions')}
      description={t('solutions.description', 'Group related forms into solutions and move forms between them.')}
      actions={actions}
      back={<PageBackButton to={`/projects/${currentProject.id}/overview`} />}
    >
      <PagePanel>
        <PageToolbar
          left={(
            <ViewModeToggle
              value={viewMode}
              onChange={changeView}
              labels={{
                grid: t('forms.gridView', 'Grid'),
                list: t('forms.listView', 'List'),
              }}
            />
          )}
          right={(
            <>
              <span className="whitespace-nowrap text-sm text-muted-foreground">
                {solutionColumns.length} {solutionColumns.length === 1 ? 'solution' : 'solutions'}
              </span>
              <PageSearch
                value={query}
                onChange={setQuery}
                placeholder={t('solutions.search', 'Search solutions')}
              />
            </>
          )}
        />
        {renderBody()}
      </PagePanel>

      <SolutionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        solution={editing}
        solutions={solutions}
        onSave={async (input) => {
          if (editing) {
            await updateSolution(editing.id, input);
            toast.success(t('solutions.saved', 'Solution saved'));
          } else {
            const created = await createSolution(input);
            toast.success(t('solutions.created', 'Solution "{{name}}" created', { name: created.name }));
          }
        }}
      />
      {addTarget && (
        <AddFormsDialog
          open={!!addTarget}
          onOpenChange={(open) => !open && setAddTarget(null)}
          target={addTarget}
          forms={visibleForms}
          solutions={solutions}
          formSolutionIds={formSolutionIds}
          onAdd={(formIds) => moveForms(formIds, addTarget.id)}
        />
      )}
      <DeleteSolutionDialog
        solution={deleteTarget}
        formCount={deleteTarget ? links.filter((link) => link.solution_id === deleteTarget.id).length : 0}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteSolution(deleteTarget.id);
          toast.success(t('solutions.deleted', 'Solution deleted'));
        }}
      />
    </DashboardLayout>
  );
};

export default Solutions;
