import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useFormsData } from '@/hooks/useFormsData';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { FileText, Calendar } from 'lucide-react';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { ViewModeToggle } from '@/components/shared/ViewModeToggle';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { LoadingScreen } from '@/components/LoadingScreen';
import NoProjectSelected from '@/components/NoProjectSelected';
import { OpenLink } from '@/components/shared/OpenLink';
import { FormRowActions } from '@/components/forms/FormRowActions';
import { copyText } from '@/lib/copyText';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formOpenPath } from '@/lib/formOpenPath';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import { grcFoundationSortIndex, GRC_FOUNDATION_REFERENCE_IDS } from '@/lib/grc/foundationCatalog';
import { REGULATORY_REGISTERS, regulatoryRegisterSortIndex } from '@/lib/regulatory/regulatoryFormAccess';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { StatusDot } from '@/components/shared/StatusDot';
import { useListReorder } from '@/hooks/useListReorder';
import { sortBySavedOrder } from '@/lib/savedOrder';
export function FormsList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    forms,
    loading,
    deleteForm,
    createForm,
    addField,
    updateForm,
    loadForms,
  } = useFormsData();
  const { busy: reorderBusy, move: moveForm } = useListReorder('forms', () => loadForms(true));
  const { userProfile } = useAuth();
  const {
    currentProject
  } = useProject();
  const {
    getButtonState,
    checkPermissionWithAlert,
    hasPermission,
    getVisibleResources
  } = useUnifiedAccessControl();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [query, setQuery] = useState('');
  const [copyingFormId, setCopyingFormId] = useState<string | null>(null);
  const getStatusLabel = (status: string) =>
    t(`forms.status.${status}`, status.replace('_', ' '));

  const formatFormDate = (value: string | undefined, pattern: string) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return format(date, pattern);
  };

  if (!currentProject) {
    return <NoProjectSelected />;
  }
  if (loading) {
    return <LoadingScreen message={t('forms.loading')} />;
  }

  // Filter forms based on user's permissions
  const visibleForms = sortBySavedOrder([...getVisibleResources('forms', forms)], (a, b) => {
    const libraryIndex = (referenceId: unknown) => {
      const regulatoryIndex = regulatoryRegisterSortIndex(referenceId);
      if (regulatoryIndex < REGULATORY_REGISTERS.length) return regulatoryIndex;
      const foundationIndex = grcFoundationSortIndex(referenceId);
      if (foundationIndex < GRC_FOUNDATION_REFERENCE_IDS.length) return REGULATORY_REGISTERS.length + foundationIndex;
      return 100;
    };
    return libraryIndex(a.reference_id) - libraryIndex(b.reference_id);
  });
  const canReorder = userProfile?.role === 'admin' && !query.trim() && visibleForms.length > 1;
  const formIds = visibleForms.map((form) => form.id);
  const shownForms = visibleForms.filter((form) => {
    const term = query.trim().toLowerCase();
    if (!term) return true;
    return form.name.toLowerCase().includes(term) || (form.description || '').toLowerCase().includes(term);
  });
  const handleEditForm = (formId: string) => {
    if (!checkPermissionWithAlert('forms', 'update', formId)) {
      return;
    }
    navigate(`/form-builder/${formId}`);
  };
  const handleDeleteForm = async (formId: string) => {
    if (!checkPermissionWithAlert('forms', 'delete', formId)) {
      return;
    }
    if (window.confirm(t('forms.deleteConfirm'))) {
      try {
        await deleteForm(formId);
      } catch (error) {
        console.error('❌ Error deleting form:', error);
      }
    }
  };
  const handleFormAccess = (formId: string) => {
    navigate(`/form-builder/${formId}?tab=access`);
  };
  const handleFormShare = (formId: string) => {
    navigate(`/form-builder/${formId}?tab=share`);
  };
  const handleFormSettings = (formId: string) => {
    if (!checkPermissionWithAlert('forms', 'update', formId)) {
      return;
    }
    navigate(`/form/${formId}/settings`);
  };
  const handleToggleStatus = async (form: typeof forms[0]) => {
    if (!checkPermissionWithAlert('forms', 'update', form.id)) {
      return;
    }
    const nextStatus = form.status === 'inactive' ? 'active' : 'inactive';
    try {
      await updateForm(form.id, { status: nextStatus });
      toast.success(nextStatus === 'inactive' ? 'Form marked inactive' : 'Form activated');
    } catch (error) {
      console.error('Error updating form status:', error);
      toast.error('Could not update form status');
    }
  };
  const handleCopyId = (event: { stopPropagation: () => void }, formId: string) => {
    event.stopPropagation();
    void copyText(formId)
      .then(() => toast.success(t('forms.idCopied')))
      .catch(() => toast.error('Could not copy form ID'));
  };

  

  const handleCopyForm = async (form: typeof forms[0]) => {
    if (!checkPermissionWithAlert('forms', 'create')) return;
    if (!userProfile?.id || !userProfile?.organization_id || !currentProject?.id) return;

    setCopyingFormId(form.id);
    try {
      const newForm = await createForm({
        name: t('forms.copyOf', { name: form.name }),
        description: form.description,
        projectId: currentProject.id,
        organizationId: userProfile.organization_id,
        createdBy: userProfile.id,
        status: 'draft',
        isPublic: form.isPublic,
        layout: form.layout,
        pages: form.pages,
        fieldRules: form.fieldRules,
        formRules: form.formRules,
        permissions: form.permissions,
        shareSettings: form.shareSettings,
      });

      if (newForm && form.fields.length > 0) {
        for (const field of form.fields) {
          // System Status is auto-created on the new form — don't duplicate it
          if (field.customConfig?.isSystemField) continue;
          await addField(newForm.id, {
            label: field.label,
            type: field.type,
            required: field.required,
            placeholder: field.placeholder,
            options: field.options,
            validation: field.validation,
            defaultValue: field.defaultValue,
            permissions: field.permissions,
            triggers: field.triggers,
            tooltip: field.tooltip,
            customConfig: field.customConfig,
            pageId: field.pageId,
          });
        }
      }

      if (newForm) {
        toast.success(t('forms.createdSuccess', { name: newForm.name }));
        navigate(`/form-builder/${newForm.id}?tab=builder`);
      }
    } catch (error) {
      console.error('Error copying form:', error);
      toast.error(t('forms.copyFailed'));
    } finally {
      setCopyingFormId(null);
    }
  };
  const getStatusBadgeProps = (status: string) => {
    switch (status) {
      case 'active':
        return {
          variant: 'default' as const,
          className: activeInactiveBadgeClass('active')
        };
      case 'draft':
        return {
          variant: 'secondary' as const,
          className: 'bg-amber-500 hover:bg-amber-600 text-white border-amber-400'
        };
      case 'completed':
        return {
          variant: 'default' as const,
          className: 'bg-blue-500 hover:bg-blue-600 text-white border-blue-400'
        };
      case 'approved':
        return {
          variant: 'default' as const,
          className: 'bg-green-500 hover:bg-green-600 text-white border-green-400'
        };
      case 'rejected':
        return {
          variant: 'destructive' as const,
          className: 'bg-red-500 hover:bg-red-600 text-white border-red-400'
        };
      case 'pending_review':
        return {
          variant: 'secondary' as const,
          className: 'bg-orange-500 hover:bg-orange-600 text-white border-orange-400'
        };
      case 'in_progress':
        return {
          variant: 'secondary' as const,
          className: 'bg-purple-500 hover:bg-purple-600 text-white border-purple-400'
        };
      case 'inactive':
        return {
          variant: 'destructive' as const,
          className: activeInactiveBadgeClass('inactive')
        };
      case 'archived':
        return {
          variant: 'outline' as const,
          className: 'bg-gray-500 hover:bg-gray-600 text-white border-gray-400'
        };
      default:
        return {
          variant: 'secondary' as const,
          className: 'bg-slate-500 hover:bg-slate-600 text-white border-slate-400'
        };
    }
  };
  if (visibleForms.length === 0) {
    return <div className="space-y-6">
      <Card>
        <CardContent className="py-12">
          <div className="text-center space-y-4">
            <FileText className="h-12 w-12 text-muted-foreground mx-auto" />
            <div>
              <h3 className="text-lg font-semibold">{t('forms.noFormsTitle')}</h3>
              <p className="text-muted-foreground">
                {forms.length === 0 ? t('forms.noFormsCreated') : t('forms.noFormsPermission')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>;
  }
  const actionsFor = (form: typeof forms[0], compact = false) => {
    const editButtonState = getButtonState('forms', 'update', form.id);
    const deleteButtonState = getButtonState('forms', 'delete', form.id);
    return (
      <FormRowActions
        formId={form.id}
        formName={form.name}
        inactive={form.status === 'inactive'}
        compact={compact}
        copying={copyingFormId === form.id}
        editDisabled={editButtonState.disabled}
        editTitle={editButtonState.disabled ? editButtonState.tooltip || t('forms.editForm') : t('forms.editForm')}
        deleteDisabled={deleteButtonState.disabled}
        deleteTitle={deleteButtonState.disabled ? deleteButtonState.tooltip || t('forms.deleteForm') : t('forms.deleteForm')}
        duplicateTitle={t('forms.duplicateForm')}
        statusDisabled={editButtonState.disabled}
        onCopyId={handleCopyId}
        onDuplicate={(event) => {
          event.stopPropagation();
          void handleCopyForm(form);
        }}
        onEdit={(event) => {
          event.stopPropagation();
          handleEditForm(form.id);
        }}
        onToggleStatus={(event) => {
          event.stopPropagation();
          void handleToggleStatus(form);
        }}
        onDelete={(event) => {
          event.stopPropagation();
          void handleDeleteForm(form.id);
        }}
      />
    );
  };
  const renderGridView = () => <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {shownForms.map(form => {
      const statusBadgeProps = getStatusBadgeProps(form.status);
      return <Card key={form.id} className="min-w-0 cursor-pointer overflow-hidden transition-shadow hover:shadow-md" onClick={() => navigate(formOpenPath(form.id))}>
            <CardHeader className="space-y-2">
              <CardTitle className="flex items-center gap-2 text-lg leading-snug">
                {canReorder && (
                  <ReorderButtons
                    canMoveUp={formIds.indexOf(form.id) > 0}
                    canMoveDown={formIds.indexOf(form.id) < formIds.length - 1}
                    disabled={reorderBusy}
                    onMoveUp={() => void moveForm(formIds, formIds.indexOf(form.id), -1)}
                    onMoveDown={() => void moveForm(formIds, formIds.indexOf(form.id), 1)}
                  />
                )}
                <StatusDot status={form.status} />
                <OpenLink to={formOpenPath(form.id)} className="break-words">{form.name}</OpenLink>
              </CardTitle>
              {form.description && <p className="line-clamp-2 text-sm text-muted-foreground">{form.description}</p>}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {formatFormDate(form.createdAt, 'MMM d, yyyy')}
                </span>
                <div className="flex items-center gap-2">
                  <Badge {...statusBadgeProps}>
                    {getStatusLabel(form.status)}
                  </Badge>
                  {form.isPublic && (
                    <Badge variant="default" className="bg-cyan-500 hover:bg-cyan-600 text-white border-cyan-400">
                      {t('forms.public')}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="flex flex-nowrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                {actionsFor(form)}
              </div>
            </CardContent>
          </Card>;
    })}
    </div>;
  const renderListView = () => <div>
      <div className="space-y-3 sm:hidden">
        {shownForms.map(form => {
          const statusBadgeProps = getStatusBadgeProps(form.status);
          return <Card key={form.id} className="cursor-pointer transition-colors hover:bg-muted/30" onClick={() => navigate(formOpenPath(form.id))}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start gap-2">
                {canReorder && (
                  <ReorderButtons
                    canMoveUp={formIds.indexOf(form.id) > 0}
                    canMoveDown={formIds.indexOf(form.id) < formIds.length - 1}
                    disabled={reorderBusy}
                    onMoveUp={() => void moveForm(formIds, formIds.indexOf(form.id), -1)}
                    onMoveDown={() => void moveForm(formIds, formIds.indexOf(form.id), 1)}
                  />
                )}
                <StatusDot status={form.status} className="mt-1.5" />
                <div className="min-w-0">
                  <OpenLink to={formOpenPath(form.id)} className="font-medium">{form.name}</OpenLink>
                  {form.description && (
                    <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{form.description}</div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge {...statusBadgeProps}>{getStatusLabel(form.status)}</Badge>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <Calendar className="icon-xs" />
                  {formatFormDate(form.createdAt, 'MMM d, yyyy')}
                </span>
              </div>
              <div className="flex items-center gap-1 border-t pt-1" onClick={(event) => event.stopPropagation()}>
                {actionsFor(form, true)}
              </div>
            </CardContent>
          </Card>;
        })}
      </div>
      <div className="hidden overflow-x-auto sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              {canReorder && <TableHead className="w-10" />}
              <TableHead>Form Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="whitespace-nowrap">Created Date</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shownForms.map(form => {
              const statusBadgeProps = getStatusBadgeProps(form.status);
              return (
                <TableRow key={form.id} className="cursor-pointer hover:bg-muted/50" onClick={() => navigate(formOpenPath(form.id))}>
                  {canReorder && (
                    <TableCell className="w-10 pr-0">
                      <ReorderButtons
                        canMoveUp={formIds.indexOf(form.id) > 0}
                        canMoveDown={formIds.indexOf(form.id) < formIds.length - 1}
                        disabled={reorderBusy}
                        onMoveUp={() => void moveForm(formIds, formIds.indexOf(form.id), -1)}
                        onMoveDown={() => void moveForm(formIds, formIds.indexOf(form.id), 1)}
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex items-start gap-2">
                      <StatusDot status={form.status} className="mt-1.5" />
                      <div>
                        <OpenLink to={formOpenPath(form.id)}>{form.name}</OpenLink>
                        {form.description && (
                          <div className="text-sm text-muted-foreground">{form.description}</div>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Badge {...statusBadgeProps}>{getStatusLabel(form.status)}</Badge>
                      {form.isPublic && (
                        <Badge variant="default" className="bg-cyan-500 hover:bg-cyan-600 text-white border-cyan-400">
                          {t('forms.public')}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Calendar className="icon-md text-muted-foreground" />
                      <span className="whitespace-nowrap text-sm">{formatFormDate(form.createdAt, 'MMM d, yyyy')}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-nowrap items-center" onClick={(event) => event.stopPropagation()}>
                      {actionsFor(form)}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>;
  return <div className="space-y-5">
      <PageToolbar
        left={(
          <ViewModeToggle
            value={viewMode}
            onChange={setViewMode}
            labels={{
              grid: t('forms.gridView'),
              list: t('forms.listView'),
            }}
          />
        )}
        right={(
          <>
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {shownForms.length} {shownForms.length === 1 ? 'form' : 'forms'}
            </span>
            <PageSearch
              value={query}
              onChange={setQuery}
              placeholder={t('forms.search', 'Search forms')}
            />
          </>
        )}
      />

      {shownForms.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{t('forms.noMatches', 'No forms match your search.')}</p>
      ) : (
        <>
          {viewMode === 'grid' && renderGridView()}
          {viewMode === 'list' && renderListView()}
        </>
      )}
    </div>;
}