import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { backend as supabase } from '@/services/api';
import { toast } from '@/hooks/use-toast';
import { WorkflowExecutionService } from '@/services/workflow/workflowTrigger';
import { useAuth } from '@/contexts/AuthContext';
import { parseNodeConfig } from '@/services/workflow/utils';
import { conditionStartsWithButton, workflowButtonName } from '@/lib/workflowStartRules';
import { resolveStartTriggerFormId } from '@/services/workflow/triggerMatch';

interface RecordWorkflowButtonsProps {
  formId: string;
  submissionId: string;
  submissionData: Record<string, any>;
  submissionRefId?: string;
  compact?: boolean;
}

interface RecordWorkflowButton {
  workflowId: string;
  buttonName: string;
}

export function RecordWorkflowButtons({
  formId,
  submissionId,
  submissionData,
  submissionRefId,
  compact = false,
}: RecordWorkflowButtonsProps) {
  const { userProfile } = useAuth();
  const [runningId, setRunningId] = useState<string | null>(null);

  const { data: buttons = [] } = useQuery<RecordWorkflowButton[]>({
    queryKey: ['record-workflow-buttons', formId],
    enabled: Boolean(formId),
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data: workflows, error } = await supabase
        .from('workflows')
        .select('id')
        .eq('status', 'active')
        .limit(500);
      if (error || !workflows?.length) return [];

      const workflowIds = workflows.map((workflow) => workflow.id);
      const { data: nodes, error: nodesError } = await supabase
        .from('workflow_nodes')
        .select('workflow_id, node_type, config')
        .in('workflow_id', workflowIds)
        .in('node_type', ['start', 'condition']);
      if (nodesError || !nodes?.length) return [];

      const nodesByWorkflow = new Map<string, typeof nodes>();
      for (const node of nodes) {
        const list = nodesByWorkflow.get(node.workflow_id) || [];
        list.push(node);
        nodesByWorkflow.set(node.workflow_id, list);
      }

      const available: RecordWorkflowButton[] = [];
      for (const workflow of workflows) {
        const workflowNodes = nodesByWorkflow.get(workflow.id) || [];
        const start = workflowNodes.find((node) => node.node_type === 'start');
        const startConfig = parseNodeConfig(start?.config);
        const boundFormId = resolveStartTriggerFormId(startConfig);
        if (boundFormId && boundFormId !== formId) continue;
        if (!boundFormId) continue;
        const buttonName = workflowButtonName(workflowNodes.map((node) => ({
          node_type: node.node_type,
          config: parseNodeConfig(node.config),
        })));
        if (!buttonName || !workflowNodes.some((node) => node.node_type === 'condition' && conditionStartsWithButton(parseNodeConfig(node.config)))) {
          continue;
        }
        available.push({ workflowId: workflow.id, buttonName });
      }
      return available;
    },
  });

  const runButton = async (button: RecordWorkflowButton) => {
    setRunningId(button.workflowId);
    try {
      const result = await WorkflowExecutionService.startWorkflowForRecord(
        button.workflowId,
        formId,
        submissionId,
        {
          ...submissionData,
          userEmail: userProfile?.email || submissionData.email,
          submittedBy: userProfile?.id,
          submissionRefId,
          manualTrigger: true,
        },
        userProfile?.id || '',
      );
      if (result.success) {
        toast({ title: 'Workflow started', description: `"${button.buttonName}" started for this record.` });
      } else {
        toast({
          title: 'Workflow failed',
          description: result.error || 'Could not start the workflow.',
          variant: 'destructive',
        });
      }
    } catch (error) {
      toast({
        title: 'Workflow failed',
        description: error instanceof Error ? error.message : 'Could not start the workflow.',
        variant: 'destructive',
      });
    } finally {
      setRunningId(null);
    }
  };

  if (buttons.length === 0) return null;

  return (
    <>
      {buttons.map((button) => (
        <Button
          key={button.workflowId}
          type="button"
          variant={compact ? 'ghost' : 'outline'}
          size="sm"
          disabled={runningId === button.workflowId}
          title={button.buttonName}
          className={compact ? 'h-6 max-w-[88px] px-1 text-[10px]' : ''}
          onClick={(event) => {
            event.stopPropagation();
            runButton(button);
          }}
        >
          {runningId === button.workflowId ? <Loader2 className="h-3 w-3 animate-spin" /> : button.buttonName}
        </Button>
      ))}
    </>
  );
}
