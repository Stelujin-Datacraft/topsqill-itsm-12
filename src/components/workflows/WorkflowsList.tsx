
import React, { useState } from 'react';
import { useWorkflowData } from '@/hooks/useWorkflowData';
import { Workflow } from '@/types/workflow';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Plus, FileText, Calendar, User, Edit, Trash2, Play, Pause, Share2, Copy } from 'lucide-react';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { StatusKanban } from '@/components/shared/StatusKanban';
import { ViewModeToggle, type ViewMode } from '@/components/shared/ViewModeToggle';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { OpenLink } from '@/components/shared/OpenLink';
import { format } from 'date-fns';
import { CreateWorkflowDialog } from './CreateWorkflowDialog';
import { useToast } from '@/hooks/use-toast';
import { LoadingScreen } from '@/components/LoadingScreen';
import { useNavigate } from 'react-router-dom';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { backend as supabase } from '@/services/api';
import {
  parseWorkflowNodeConfig,
  resolveStartTriggerFormId,
} from '@/services/workflow/triggerMatch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/** Ensure Start node has triggerFormId before activate so form submit can match. */
async function healWorkflowStartTriggerForm(workflowId: string): Promise<void> {
  const { data: startNodes } = await supabase
    .from('workflow_nodes')
    .select('id, config')
    .eq('workflow_id', workflowId)
    .eq('node_type', 'start');

  if (!startNodes?.length) return;

  let fallbackFormId = '';
  const { data: triggers } = await supabase
    .from('workflow_triggers')
    .select('source_form_id')
    .eq('target_workflow_id', workflowId)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1);
  fallbackFormId = triggers?.[0]?.source_form_id || '';

  for (const node of startNodes) {
    const config = parseWorkflowNodeConfig(node.config);
    const resolved = resolveStartTriggerFormId(config) || fallbackFormId;
    if (!resolved) continue;

    const next = {
      ...config,
      triggerType: config.triggerType || 'form_submission',
      triggerFormId: resolved,
      formId: config.formId || resolved,
      sourceFormId: config.sourceFormId || resolved,
    };

    const alreadyOk = config.triggerFormId === resolved
      && config.formId === resolved;
    if (alreadyOk) continue;

    await supabase
      .from('workflow_nodes')
      .update({ config: next })
      .eq('id', node.id);
  }
}
export interface WorkflowsListProps {
  workflows: Workflow[];
  onView?: (workflow: Workflow) => void;
  onEdit: (workflow: Workflow) => void;
  onDelete: (workflowId: string) => void;
  getPermissions?: (workflow: Workflow) => { canEdit: boolean; canDelete: boolean; canView: boolean };
}

export function WorkflowsList({ workflows, onEdit, onDelete, getPermissions }: WorkflowsListProps) {
  const { createWorkflow, updateWorkflow } = useWorkflowData();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { getButtonState, checkPermissionWithAlert } = useUnifiedAccessControl();
  const [workflowToDelete, setWorkflowToDelete] = useState<Workflow | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [query, setQuery] = useState('');

  const handleCreateWorkflow = async (workflowId: string) => {
    try {
      // Workflow creation is handled by the dialog
      toast({
        title: "Success",
        description: "Workflow created successfully",
      });
    } catch (error) {
      console.error('Error creating workflow:', error);
      toast({
        title: "Error", 
        description: "Failed to create workflow",
        variant: "destructive",
      });
    }
  };

  const handleActivateWorkflow = async (workflow: Workflow) => {
    if (!checkPermissionWithAlert('workflows', 'update', workflow.id)) {
      return;
    }

    try {
      // Stamp Start.triggerFormId from aliases / workflow_triggers before going live
      await healWorkflowStartTriggerForm(workflow.id);

      await updateWorkflow({
        ...workflow,
        status: 'active'
      });
      toast({
        title: "Success",
        description: "Workflow activated successfully",
      });
    } catch (error) {
      console.error('Error activating workflow:', error);
      toast({
        title: "Error",
        description: "Failed to activate workflow",
        variant: "destructive",
      });
    }
  };

  const handleDeactivateWorkflow = async (workflow: Workflow) => {
    if (!checkPermissionWithAlert('workflows', 'update', workflow.id)) {
      return;
    }

    try {
      await updateWorkflow({
        ...workflow,
        status: 'inactive'
      });
      toast({
        title: "Workflow deactivated",
        description: "This workflow will no longer be triggered until reactivated.",
      });
    } catch (error) {
      console.error('Error deactivating workflow:', error);
      toast({
        title: "Error",
        description: "Failed to deactivate workflow",
        variant: "destructive",
      });
    }
  };


  const handleEditClick = (workflow: Workflow) => {
    if (!checkPermissionWithAlert('workflows', 'update', workflow.id)) {
      return;
    }
    onEdit(workflow);
  };

  const handleDeleteClick = (workflow: Workflow) => {
    if (!checkPermissionWithAlert('workflows', 'delete', workflow.id)) {
      return;
    }
    setWorkflowToDelete(workflow);
  };

  const handleConfirmDelete = () => {
    if (workflowToDelete) {
      onDelete(workflowToDelete.id);
      setWorkflowToDelete(null);
    }
  };

  const handleCopyId = (id: string) => {
    navigator.clipboard.writeText(id);
    toast({
      title: "Copied",
      description: "Workflow ID copied to clipboard",
    });
  };

  const createButtonState = getButtonState('workflows', 'create');

  if (!workflows) {
    return <LoadingScreen message="Loading workflows..." />;
  }

  const CreateWorkflowButton = () => (
    <Button 
      disabled={createButtonState.disabled}
      onClick={() => createButtonState.disabled ? checkPermissionWithAlert('workflows', 'create') : undefined}
    >
      <Plus className="h-4 w-4 mr-2" />
      Create Your First Workflow
    </Button>
  );

  const shownWorkflows = workflows.filter((workflow) => {
    const term = query.trim().toLowerCase();
    if (!term) return true;
    return workflow.name.toLowerCase().includes(term) || (workflow.description || '').toLowerCase().includes(term);
  });

  const renderWorkflowCard = (workflow: Workflow) => {
            const editButtonState = getButtonState('workflows', 'update', workflow.id);
            const deleteButtonState = getButtonState('workflows', 'delete', workflow.id);
            
            return (
              <Card key={workflow.id} className="min-w-0 overflow-hidden hover:shadow-md transition-shadow">
                <CardHeader className="space-y-3">
                  <div className="min-w-0 space-y-1">
                      <CardTitle className="text-lg leading-snug">
                        <OpenLink to={`/workflow-view/${workflow.id}`} className="break-words">{workflow.name}</OpenLink>
                      </CardTitle>
                      {workflow.description && (
                        <CardDescription className="line-clamp-2">{workflow.description}</CardDescription>
                      )}
                  </div>
                    <div className="flex flex-wrap items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0"
                        onClick={() => handleCopyId(workflow.id)}
                        title="Copy Workflow ID"
                      >
                        <Copy className="h-4 w-4 text-module-relationship" />
                      </Button>
                      <ShareLinkButton 
                        assetType="workflow" 
                        assetId={workflow.id} 
                        assetName={workflow.name}
                        className="h-8 w-8 p-0"
                      />
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0"
                              onClick={() => handleEditClick(workflow)}
                              disabled={editButtonState.disabled}
                            >
                              <Edit className="h-4 w-4 text-module-reports" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{editButtonState.disabled ? editButtonState.tooltip : "Edit Workflow"}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0"
                              onClick={() => handleDeleteClick(workflow)}
                              disabled={deleteButtonState.disabled}
                            >
                              <Trash2 className="h-4 w-4 text-module-compliance" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>{deleteButtonState.disabled ? deleteButtonState.tooltip : "Delete Workflow"}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between text-sm text-muted-foreground mb-3">
                    <div className="flex items-center space-x-1">
                      <Calendar className="h-3 w-3 text-module-workflows" />
                      <span>{format(new Date(workflow.createdAt), 'MMM d, yyyy')}</span>
                    </div>
                    <Badge 
                      variant={workflow.status === 'active' ? 'default' : 'secondary'}
                    >
                      {workflow.status}
                    </Badge>
                  </div>
                  
                  {workflow.status === 'draft' && !editButtonState.disabled && (
                    <Button
                      size="sm"
                      className="w-full"
                      onClick={() => handleActivateWorkflow(workflow)}
                    >
                      <Play className="h-4 w-4 mr-2 text-module-workflows" />
                      Activate Workflow
                    </Button>
                  )}

                  {workflow.status === 'active' && !editButtonState.disabled && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full"
                      onClick={() => handleDeactivateWorkflow(workflow)}
                    >
                      <Pause className="h-4 w-4 mr-2 text-module-performance" />
                      Deactivate Workflow
                    </Button>
                  )}

                  {workflow.status === 'inactive' && !editButtonState.disabled && (
                    <Button
                      size="sm"
                      className="w-full"
                      onClick={() => handleActivateWorkflow(workflow)}
                    >
                      <Play className="h-4 w-4 mr-2 text-module-workflows" />
                      Reactivate Workflow
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
  };


  return (
    <div className="space-y-6">

      {workflows.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="text-center space-y-4">
              <FileText className="h-12 w-12 text-module-forms mx-auto" />
              <div>
                <h3 className="text-lg font-semibold">No workflows yet</h3>
                <p className="text-muted-foreground">
                  Get started by creating your first workflow to automate your
                  processes.
                </p>
              </div>
              {createButtonState.disabled ? (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div>
                        <CreateWorkflowButton />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{createButtonState.tooltip}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <CreateWorkflowDialog onWorkflowCreated={handleCreateWorkflow} />
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <PageToolbar
            left={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
            right={<PageSearch value={query} onChange={setQuery} placeholder="Search workflows by name or description" />}
          />
          {shownWorkflows.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">No workflows match your search.</p>
          ) : viewMode === 'kanban' ? (
            <StatusKanban
              columns={[
                { key: 'draft', label: 'Draft', items: shownWorkflows.filter((workflow) => workflow.status === 'draft') },
                { key: 'active', label: 'Active', items: shownWorkflows.filter((workflow) => workflow.status === 'active') },
                { key: 'inactive', label: 'Inactive', items: shownWorkflows.filter((workflow) => workflow.status === 'inactive') },
              ]}
              renderItem={renderWorkflowCard}
            />
          ) : (
            <div className={viewMode === 'list' ? 'space-y-4' : 'grid gap-6 md:grid-cols-2 xl:grid-cols-3'}>
              {shownWorkflows.map((workflow) => renderWorkflowCard(workflow))}
            </div>
          )}
        </>
      )}

      <AlertDialog open={!!workflowToDelete} onOpenChange={(open) => !open && setWorkflowToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete workflow?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the workflow
              {workflowToDelete ? ` "${workflowToDelete.name}"` : ''} along with its nodes,
              connections, and execution history. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
