import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  ArrowRightLeft,
  Calendar,
  Copy,
  Database,
  FileText,
  Files,
  MinusCircle,
  MoreVertical,
  PackageOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import DashboardLayout from '@/components/DashboardLayout';
import { PagePanel } from '@/components/shared/PagePanel';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { ViewModeToggle } from '@/components/shared/ViewModeToggle';
import { PageBackButton } from '@/components/PageBackButton';
import NoProjectSelected from '@/components/NoProjectSelected';
import { OpenLink } from '@/components/shared/OpenLink';
import { ListActionButton } from '@/components/shared/ListActionButton';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { formOpenPath } from '@/lib/formOpenPath';
import { copyText } from '@/lib/copyText';
import { activeInactiveBadgeClass, formDisplayStatus } from '@/lib/statusBadge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AddFormsDialog } from '@/components/solutions/AddFormsDialog';
import { DeleteSolutionDialog } from '@/components/solutions/DeleteSolutionDialog';
import { ExportPackageDialog } from '@/components/solutions/ExportPackageDialog';
import { SolutionDialog } from '@/components/solutions/SolutionDialog';
import { useProject } from '@/contexts/ProjectContext';
import { useFormsData } from '@/hooks/useFormsData';
import { useSolutions } from '@/hooks/useSolutions';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { cn } from '@/lib/utils';
import { solutionColor } from '@/lib/solutions/solutionBoard';
import { canManageInstalledSolution, formReadOnlyByGrant, isInstalledSolution } from '@/lib/solutions/solutionAccess';
import type { Form } from '@/types/form';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { StatusDot } from '@/components/shared/StatusDot';
import { useListReorder } from '@/hooks/useListReorder';
import { sortBySavedOrder } from '@/lib/savedOrder';

type ViewMode = 'grid' | 'list';

const SolutionDetail = () => {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const { forms, loading: formsLoading, loadForms } = useFormsData();
  const { busy: reorderBusy, move: moveFormOrder } = useListReorder('forms', () => loadForms(true));
  const { getVisibleResources, hasPermission, isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const { solutionGrants, solutionGrantsEnforced, readOnlyFormIds } = useEntitlements();
  const {
    solutions,
    formSolutionIds,
    loading,
    error,
    updateSolution,
    setSolutionStatus,
    duplicateSolution,
    deleteSolution,
    moveForm,
    moveForms,
  } = useSolutions();
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [query, setQuery] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadedSolution = solutions.find((item) => item.id === id) || null;
  const canManageBoard = isOrgAdmin || isProjectAdmin || hasPermission('forms', 'update');
  const canManage =
    canManageBoard &&
    (!loadedSolution || canManageInstalledSolution(loadedSolution, solutionGrants, solutionGrantsEnforced));
  const visibleForms = useMemo(() => getVisibleResources('forms', forms), [getVisibleResources, forms]);
  const solutionForms = useMemo(
    () =>
      sortBySavedOrder(
        visibleForms.filter((form) => formSolutionIds.get(form.id) === id),
        (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    [visibleForms, formSolutionIds, id],
  );
  const shownForms = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return solutionForms;
    return solutionForms.filter((form) => form.name.toLowerCase().includes(term) || (form.description || '').toLowerCase().includes(term));
  }, [solutionForms, query]);
  const solution = loadedSolution && (canManageBoard || solutionForms.length > 0) ? loadedSolution : null;
  const otherSolutions = sortBySavedOrder(
    solutions.filter((item) => item.id !== id),
    (a, b) => a.name.localeCompare(b.name),
  );
  const canReorderForms = isOrgAdmin && !query.trim() && solutionForms.length > 1;
  const solutionFormIds = solutionForms.map((form) => form.id);
  const projectFormIds = forms.map((form) => form.id);

  const statusLabel = (status: string) => {
    const displayStatus = formDisplayStatus(status);
    return t(`forms.status.${displayStatus}`, displayStatus === 'inactive' ? 'Inactive' : 'Active');
  };
  const formatDate = (value?: string) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? format(date, 'MMM d, yyyy') : '';
  };

  const move = (formId: string, toSolutionId: string | null, successMessage: string) => {
    moveForm(formId, toSolutionId)
      .then(() => toast.success(successMessage))
      .catch((err) => toast.error(err instanceof Error ? err.message : String(err)));
  };

  if (!currentProject) {
    return (
      <DashboardLayout title={t('solutions.title', 'Solutions')}>
        <NoProjectSelected />
      </DashboardLayout>
    );
  }

  if (loading || formsLoading) {
    return (
      <DashboardLayout title={t('solutions.title', 'Solutions')}>
        <LoadingScreen message={t('solutions.loading', 'Loading solutions…')} />
      </DashboardLayout>
    );
  }

  if (error || !solution) {
    return (
      <DashboardLayout title={t('solutions.title', 'Solutions')}>
        <div className="space-y-4 py-12 text-center">
          <h3 className="text-lg font-semibold">
            {error ? t('solutions.loadFailed', 'Solutions could not be loaded') : t('solutions.notFound', 'Solution not found')}
          </h3>
          <p className="text-muted-foreground">
            {error || t('solutions.notFoundDescription', 'It may have been deleted, or it belongs to another project.')}
          </p>
          <PageBackButton to="/form-solutions">
            {t('solutions.back', 'Back to solutions')}
          </PageBackButton>
        </div>
      </DashboardLayout>
    );
  }

  const copyFormId = (formId: string) => {
    void copyText(formId)
      .then(() => toast.success(t('forms.idCopied', 'Form ID copied to clipboard')))
      .catch(() => toast.error('Could not copy form ID'));
  };

  const formMenu = (form: Form, compact = false) => (
    <div className="flex items-center gap-2">
      <ListActionButton compact={compact} title="Copy Form ID" onClick={() => copyFormId(form.id)}>
        <Copy className="icon-md text-module-relationship" />
      </ListActionButton>
      {!formReadOnlyByGrant(form.id, readOnlyFormIds) && (
        <ListActionButton compact={compact} title={t('forms.addRecord', 'Add record')} onClick={() => navigate(`/form/${form.id}`)}>
          <Plus className="icon-md text-module-forms" />
        </ListActionButton>
      )}
      <ListActionButton compact={compact} title={t('forms.viewRecords', 'View records')} onClick={() => navigate(`/form-submissions?formId=${form.id}`)}>
        <Database className="icon-md text-module-query" />
      </ListActionButton>
      {hasPermission('forms', 'update', form.id) && (
        <ListActionButton compact={compact} title={t('forms.editForm', 'Edit form')} onClick={() => navigate(`/form-builder/${form.id}`)}>
          <Pencil className="icon-md text-module-reports" />
        </ListActionButton>
      )}
      {canManage && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant={compact ? 'ghost' : 'outline'} size="sm" className={compact ? 'h-8 px-2' : ''} aria-label={t('solutions.formActions', 'Form actions')}>
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={otherSolutions.length === 0}>
                <ArrowRightLeft className="h-4 w-4" />
                {t('solutions.moveTo', 'Move to solution')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                <DropdownMenuLabel>{t('solutions.moveTo', 'Move to solution')}</DropdownMenuLabel>
                {otherSolutions.map((other) => (
                  <DropdownMenuItem
                    key={other.id}
                    onClick={() =>
                      move(form.id, other.id, t('solutions.moved', '"{{form}}" moved to {{name}}', { form: form.name, name: other.name }))
                    }
                  >
                    <span className={cn('me-2 h-2.5 w-2.5 rounded-full', solutionColor(other.color).dot)} />
                    <span className="truncate">{other.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              onClick={() =>
                move(form.id, null, t('solutions.removed', '"{{form}}" removed from {{name}}', { form: form.name, name: solution.name }))
              }
            >
              <MinusCircle className="me-2 h-4 w-4" />
              {t('solutions.removeFromSolution', 'Remove from solution')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  const statusBadge = (form: Form) => (
    <Badge className={cn('capitalize', activeInactiveBadgeClass(formDisplayStatus(form.status)))}>
      {statusLabel(form.status)}
    </Badge>
  );

  const renderGrid = () => (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {shownForms.map((form) => (
        <Card key={form.id} className="min-w-0 cursor-pointer overflow-hidden transition-shadow hover:shadow-md" onClick={() => navigate(formOpenPath(form.id))}>
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start gap-2">
              {canReorderForms && (
                <ReorderButtons
                  canMoveUp={solutionFormIds.indexOf(form.id) > 0}
                  canMoveDown={solutionFormIds.indexOf(form.id) < solutionFormIds.length - 1}
                  disabled={reorderBusy}
                  onMoveUp={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), -1, projectFormIds)}
                  onMoveDown={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), 1, projectFormIds)}
                />
              )}
              <StatusDot status={formDisplayStatus(form.status)} className="mt-1.5" />
              <div className="min-w-0">
                <h3 className="text-lg font-semibold leading-snug">
                  <OpenLink to={formOpenPath(form.id)}>{form.name}</OpenLink>
                </h3>
                {form.description && <p className="line-clamp-2 text-sm text-muted-foreground">{form.description}</p>}
              </div>
            </div>
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" />
                {formatDate(form.createdAt)}
              </span>
              {statusBadge(form)}
            </div>
            <div className="flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
              {formMenu(form)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );

  const renderList = () => (
    <div>
      <div className="space-y-3 sm:hidden">
        {shownForms.map((form) => (
          <Card key={form.id} className="cursor-pointer transition-colors hover:bg-muted/30" onClick={() => navigate(formOpenPath(form.id))}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start gap-2">
                {canReorderForms && (
                  <ReorderButtons
                    canMoveUp={solutionFormIds.indexOf(form.id) > 0}
                    canMoveDown={solutionFormIds.indexOf(form.id) < solutionFormIds.length - 1}
                    disabled={reorderBusy}
                    onMoveUp={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), -1, projectFormIds)}
                    onMoveDown={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), 1, projectFormIds)}
                  />
                )}
                <StatusDot status={formDisplayStatus(form.status)} className="mt-1.5" />
                <div className="min-w-0">
                  <OpenLink to={formOpenPath(form.id)} className="font-medium">{form.name}</OpenLink>
                  {form.description && <p className="line-clamp-2 text-xs text-muted-foreground">{form.description}</p>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {statusBadge(form)}
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {formatDate(form.createdAt)}
                </span>
              </div>
              <div className="flex items-center gap-1 border-t pt-1" onClick={(event) => event.stopPropagation()}>
                {formMenu(form, true)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="hidden overflow-x-auto sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              {canReorderForms && <TableHead className="w-10" />}
              <TableHead>Form Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="whitespace-nowrap">Created Date</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shownForms.map((form) => (
              <TableRow key={form.id} className="cursor-pointer hover:bg-muted/50" onClick={() => navigate(formOpenPath(form.id))}>
                {canReorderForms && (
                  <TableCell className="w-10 pr-0">
                    <ReorderButtons
                      canMoveUp={solutionFormIds.indexOf(form.id) > 0}
                      canMoveDown={solutionFormIds.indexOf(form.id) < solutionFormIds.length - 1}
                      disabled={reorderBusy}
                      onMoveUp={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), -1, projectFormIds)}
                      onMoveDown={() => void moveFormOrder(solutionFormIds, solutionFormIds.indexOf(form.id), 1, projectFormIds)}
                    />
                  </TableCell>
                )}
                <TableCell>
                  <div className="flex items-start gap-2">
                    <StatusDot status={formDisplayStatus(form.status)} className="mt-1.5" />
                    <div>
                      <OpenLink to={formOpenPath(form.id)}>{form.name}</OpenLink>
                      {form.description && <div className="text-sm text-muted-foreground">{form.description}</div>}
                    </div>
                  </div>
                </TableCell>
                <TableCell>{statusBadge(form)}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Calendar className="icon-md text-muted-foreground" />
                    <span className="whitespace-nowrap text-sm">{formatDate(form.createdAt)}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-nowrap items-center" onClick={(event) => event.stopPropagation()}>
                    {formMenu(form)}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );

  const color = solutionColor(solution.color);
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        title="Copy Solution ID"
        onClick={() => {
          void copyText(solution.id)
            .then(() => toast.success('Solution ID copied to clipboard'))
            .catch(() => toast.error('Could not copy solution ID'));
        }}
      >
        <Copy className="icon-md me-2 text-module-relationship" />
        Copy Solution ID
      </Button>
      {isOrgAdmin && (
        <Button
          variant="outline"
          disabled={busy}
          title="Duplicate solution"
          onClick={() => {
            setBusy(true);
            void duplicateSolution(solution.id)
              .then((created) => {
                toast.success(`Solution "${created.name}" duplicated`);
                navigate(`/form-solutions/${created.id}`);
              })
              .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not duplicate the solution'))
              .finally(() => setBusy(false));
          }}
        >
          <Files className="icon-md me-2 text-module-knowledge" />
          Duplicate
        </Button>
      )}
      <ShareLinkButton
        assetType="solution"
        assetId={solution.id}
        assetName={solution.name}
        variant="outline"
        size="default"
      />
      {canManage && (
        <>
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="icon-md me-2" />
            {t('solutions.addForms', 'Add forms')}
          </Button>
          <Button variant="outline" onClick={() => setEditOpen(true)}>
            <Pencil className="me-2 h-4 w-4 text-module-reports" />
            {t('solutions.edit', 'Edit')}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            title={solution.status === 'inactive' ? 'Activate solution' : 'Inactive solution'}
            onClick={() => {
              const nextStatus = solution.status === 'inactive' ? 'active' : 'inactive';
              setBusy(true);
              void setSolutionStatus(solution.id, nextStatus)
                .then(() => toast.success(nextStatus === 'inactive' ? 'Solution marked inactive' : 'Solution activated'))
                .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not update the solution status'))
                .finally(() => setBusy(false));
            }}
          >
            {solution.status === 'inactive' ? <Play className="icon-md me-2 text-module-workflows" /> : <Pause className="icon-md me-2 text-module-performance" />}
            {solution.status === 'inactive' ? 'Activate' : 'Inactive'}
          </Button>
          {isOrgAdmin && !isInstalledSolution(solution) && (
            <Button variant="outline" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="me-2 h-4 w-4 text-module-compliance" />
              {t('solutions.delete', 'Delete')}
            </Button>
          )}
        </>
      )}
      {isOrgAdmin && (
        <Button variant="outline" onClick={() => setExportOpen(true)}>
          <PackageOpen className="me-2 h-4 w-4 text-module-knowledge" />
          {t('solutions.exportPackage', 'Export as package')}
        </Button>
      )}
    </div>
  );

  return (
    <DashboardLayout
      title={solution.name}
      description={solution.description || undefined}
      actions={actions}
      back={
        <PageBackButton to="/form-solutions">
          {t('solutions.back', 'Back to solutions')}
        </PageBackButton>
      }
    >
      <PagePanel>
        <PageToolbar
          left={(
            <ViewModeToggle
              value={viewMode}
              onChange={setViewMode}
              labels={{
                grid: t('forms.gridView', 'Grid'),
                list: t('forms.listView', 'List'),
              }}
            />
          )}
          right={(
            <>
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <span className={cn('h-3 w-3 rounded-full', color.dot)} />
                <Badge className={activeInactiveBadgeClass(solution.status || 'active')}>
                  {solution.status === 'inactive' ? 'Inactive' : 'Active'}
                </Badge>
                {isInstalledSolution(solution) && (
                  <Badge variant="secondary" className="font-normal">
                    {t('solutions.granted', 'Granted from Subscriptions')}
                  </Badge>
                )}
                {t('solutions.formCount', '{{count}} form(s)', { count: solutionForms.length })}
              </span>
              <PageSearch
                value={query}
                onChange={setQuery}
                placeholder={t('forms.search', 'Search forms')}
              />
            </>
          )}
        />
        {solutionForms.length === 0 ? (
          <div className="space-y-4 py-12 text-center">
            <FileText className="mx-auto h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">{t('solutions.emptyDetail', 'This solution has no forms yet. Use Add forms in the header.')}</p>
          </div>
        ) : shownForms.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{t('forms.noMatches', 'No forms match your search.')}</p>
        ) : viewMode === 'grid' ? (
          renderGrid()
        ) : (
          renderList()
        )}
      </PagePanel>

      <SolutionDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        solution={solution}
        solutions={solutions}
        onSave={async (input) => {
          await updateSolution(solution.id, input);
          toast.success(t('solutions.saved', 'Solution saved'));
        }}
      />
      <AddFormsDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        target={solution}
        forms={visibleForms}
        solutions={solutions}
        formSolutionIds={formSolutionIds}
        onAdd={(formIds) => moveForms(formIds, solution.id)}
      />
      <DeleteSolutionDialog
        solution={deleteOpen ? solution : null}
        formCount={solutionForms.length}
        onOpenChange={setDeleteOpen}
        onConfirm={async () => {
          await deleteSolution(solution.id);
          toast.success(t('solutions.deleted', 'Solution deleted'));
          navigate('/form-solutions');
        }}
      />
      {isOrgAdmin && exportOpen && (
        <ExportPackageDialog open={exportOpen} onOpenChange={setExportOpen} solution={solution} />
      )}
    </DashboardLayout>
  );
};

export default SolutionDetail;
