import React, { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  Node,
  NodeTypes,
  EdgeTypes,
  BackgroundVariant,
  OnSelectionChangeParams,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import { useAuth } from '@/contexts/AuthContext';
import { LabeledEdge } from './edges/LabeledEdge';
import { isWorkflowLoopBackEdge, workflowEdgeStroke } from '@/lib/workflowEdgeDirection';
import { EdgeConfigModal } from './EdgeConfigModal';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  MANUAL_BUTTON_NAME_MESSAGE,
  PATH_NAME_MESSAGE,
  START_NEEDS_CONDITION_MESSAGE,
  startNodeNeedsCondition,
  workflowMissingManualButtonName,
  workflowMissingPathName,
  withDefaultPathNames,
} from '@/lib/workflowStartRules';
import '@xyflow/react/dist/style.css';
import { WorkflowNode, WorkflowConnection } from '@/types/workflow';
import { StartNode } from './nodes/StartNode';
import { ConditionNode } from './nodes/ConditionNode';
import {
  conditionPathLabel,
  conditionUsesNamedHandles,
  normalizeConditionConnections,
} from '@/lib/conditionPaths';
import { WaitNode } from './nodes/WaitNode';
import { EndNode } from './nodes/EndNode';
import { ActionNode } from './nodes/ActionNode';

import { NodePalette } from './NodePalette';
import { NodeConfigPanel } from './NodeConfigPanel';
import { useFormFields } from '@/hooks/useConditionFormData';
import { backend as supabase } from '@/services/api';

const nodeTypes: NodeTypes = {
  'start': StartNode,
  'action': ActionNode,
  'condition': ConditionNode,
  'wait': WaitNode,
  'end': EndNode,
};

const edgeTypes: EdgeTypes = {
  labeled: LabeledEdge,
};

// Helper function to generate valid UUIDs
function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

interface WorkflowDesignerProps {
  workflowId?: string;
  projectId?: string;
  initialNodes: WorkflowNode[];
  initialConnections: WorkflowConnection[];
  onSave: (nodes: WorkflowNode[], connections: WorkflowConnection[]) => void;
}

// Inner component that can use useReactFlow
function WorkflowDesignerInner({ workflowId, projectId, initialNodes, initialConnections, onSave }: WorkflowDesignerProps) {
  const reactFlowInstance = useReactFlow();
  const [reactFlowNodes, setReactFlowNodes, onNodesChange] = useNodesState([]);
  const [reactFlowEdges, setReactFlowEdges, onEdgesChange] = useEdgesState([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [workflowNodes, setWorkflowNodes] = useState<WorkflowNode[]>([]);
  const [workflowConnections, setWorkflowConnections] = useState<WorkflowConnection[]>([]);
  
  // Edge config modal state
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [isEdgeModalOpen, setIsEdgeModalOpen] = useState(false);
  const [workflowAlert, setWorkflowAlert] = useState<string | null>(null);
  const [pendingPath, setPendingPath] = useState<Connection | null>(null);
  const [pendingPathName, setPendingPathName] = useState('');
  
  const isInitialized = useRef(false);
  
  // Store refs for stable callbacks
  const workflowNodesRef = useRef<WorkflowNode[]>([]);
  const workflowConnectionsRef = useRef<WorkflowConnection[]>([]);
  
  // Keep refs in sync
  useEffect(() => {
    workflowNodesRef.current = workflowNodes;
    workflowConnectionsRef.current = workflowConnections;
  }, [workflowNodes, workflowConnections]);
  
  // Stable node select handler using ref
  const handleNodeSelect = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
  }, []);
  
  // Create a stable ref for the handler that nodes can use
  const nodeSelectRef = useRef(handleNodeSelect);
  nodeSelectRef.current = handleNodeSelect;

  // Get selected node from workflowNodes
  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return workflowNodes.find(n => n.id === selectedNodeId) || null;
  }, [selectedNodeId, workflowNodes]);

  // Get trigger form ID from start node - check multiple possible locations
  // Also check ReactFlow nodes for the most up-to-date config
  const startNodeTriggerFormId = useMemo(() => {
    // First check workflowNodes (source of truth)
    const startNode = workflowNodes.find(n => n.type === 'start');
    const fromWorkflowNodes = startNode?.data?.config?.triggerFormId || 
           startNode?.data?.config?.formId ||
           startNode?.data?.config?.sourceFormId;
    
    if (fromWorkflowNodes) {
      return fromWorkflowNodes;
    }
    
    // Fallback: check ReactFlow nodes which may have more recent state
    const rfStartNode = reactFlowNodes.find(n => n.type === 'start');
    const rfNodeData = rfStartNode?.data as any;
    return rfNodeData?.config?.triggerFormId || 
           rfNodeData?.config?.formId ||
           rfNodeData?.config?.sourceFormId;
  }, [workflowNodes, reactFlowNodes]);

  // Get trigger form name from start node config
  const startNodeTriggerFormName = useMemo(() => {
    const startNode = workflowNodes.find(n => n.type === 'start');
    const fromWorkflowNodes = startNode?.data?.config?.triggerFormName;
    
    if (fromWorkflowNodes) {
      return fromWorkflowNodes;
    }
    
    // Fallback: check ReactFlow nodes
    const rfStartNode = reactFlowNodes.find(n => n.type === 'start');
    const rfNodeData = rfStartNode?.data as any;
    return rfNodeData?.config?.triggerFormName;
  }, [workflowNodes, reactFlowNodes]);

  // Fallback: fetch trigger form ID from workflow_triggers table if not in start node
  const [triggerFormIdFromDB, setTriggerFormIdFromDB] = useState<string | undefined>();
  
  useEffect(() => {
    const fetchTriggerFormId = async () => {
      // Only fetch from DB if we don't have a trigger form ID from nodes
      if (startNodeTriggerFormId) {
        // Clear DB fallback if we have a node-based ID
        if (triggerFormIdFromDB) {
          setTriggerFormIdFromDB(undefined);
        }
        return;
      }
      
      if (!workflowId) {
        return;
      }
      
      try {
        // Use .maybeSingle() or fetch array since there may be multiple triggers
        const { data, error } = await supabase
          .from('workflow_triggers')
          .select('source_form_id')
          .eq('target_workflow_id', workflowId)
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(1);
        
        if (!error && data && data.length > 0 && data[0].source_form_id) {
          console.log('📋 Fetched trigger form ID from DB:', data[0].source_form_id);
          setTriggerFormIdFromDB(data[0].source_form_id);
        }
      } catch (err) {
        console.error('Error fetching trigger form ID:', err);
      }
    };
    
    fetchTriggerFormId();
  }, [workflowId, startNodeTriggerFormId, triggerFormIdFromDB]);

  // Use start node config first, fallback to DB
  const triggerFormId = startNodeTriggerFormId || triggerFormIdFromDB;
  const hydratedStartFormRef = useRef<string | null>(null);
  
  // Debug logging for trigger form ID resolution
  useEffect(() => {
    console.log('🔍 Trigger Form ID Resolution:', {
      startNodeTriggerFormId,
      triggerFormIdFromDB,
      resolved: triggerFormId
    });
  }, [startNodeTriggerFormId, triggerFormIdFromDB, triggerFormId]);

  // Load form fields for the trigger form
  const { fields: formFields } = useFormFields(triggerFormId);

  // Convert workflow data to React Flow format
  const syncToReactFlow = useCallback((nodes: WorkflowNode[], connections: WorkflowConnection[]) => {
    setReactFlowNodes(currentNodes => {
      return nodes.map(node => {
        const existingNode = currentNodes.find(n => n.id === node.id);
        
        // Check if anything actually changed
        const positionChanged = !existingNode || 
          existingNode.position.x !== node.position.x ||
          existingNode.position.y !== node.position.y;
        const labelChanged = existingNode?.data?.label !== node.label;
        const configChanged = JSON.stringify(existingNode?.data?.config) !== JSON.stringify(node.data?.config);
        
        if (!positionChanged && !labelChanged && !configChanged && existingNode) {
          return existingNode;
        }
        
        const outgoingPaths = connections
          .filter((connection) => connection.source === node.id)
          .map((connection) => {
            const target = nodes.find((item) => item.id === connection.target);
            const fallback = target?.label || 'Path';
            const name = node.type === 'condition'
              ? conditionPathLabel(node.data?.config, connection.target, fallback)
              : fallback;
            const handleId = connection.sourceHandle || connection.target;
            return {
              targetNodeId: connection.target,
              name,
              handleId: String(handleId || connection.target),
            };
          });
        return {
          id: node.id,
          type: node.type,
          position: { x: node.position.x, y: node.position.y },
          data: {
            label: node.label,
            config: node.data?.config || {},
            nodeId: node.id,
            onSelect: nodeSelectRef,
            outgoingPaths,
            usesNamedHandles: node.type === 'condition' && conditionUsesNamedHandles(nodes, connections, node.id),
          },
        };
      });
    });

    setReactFlowEdges(currentEdges => {
      const edgeLabel = (conn: WorkflowConnection) => {
        const source = nodes.find((node) => node.id === conn.source);
        if (source?.type === 'condition') {
          const target = nodes.find((node) => node.id === conn.target);
          const fallback = conn.label === 'true' || conn.label === 'false' ? (target?.label || '') : (conn.label || target?.label || '');
          return conditionPathLabel(source.data?.config, conn.target, fallback);
        }
        return conn.label || '';
      };
      const loopBackFor = (conn: WorkflowConnection) => isWorkflowLoopBackEdge(conn.source, conn.target, connections, conn.id, nodes);
      const newEdgeData = connections.map((c) => `${c.id}:${edgeLabel(c)}:${loopBackFor(c)}`).sort().join(',');
      const currentEdgeData = currentEdges.map((e) => `${e.id}:${e.data?.label || ''}:${Boolean(e.data?.loopBack)}`).sort().join(',');
      
      if (newEdgeData === currentEdgeData) {
        return currentEdges;
      }
      
      return connections.map(conn => {
        const loopBack = loopBackFor(conn);
        return {
          id: conn.id,
          source: conn.source,
          target: conn.target,
          sourceHandle: conn.sourceHandle,
          targetHandle: conn.targetHandle,
          type: 'labeled',
          data: { label: edgeLabel(conn), loopBack },
          style: { stroke: workflowEdgeStroke(loopBack), strokeWidth: 2 },
        };
      });
    });
  }, [setReactFlowNodes, setReactFlowEdges]);

  // Hydrate Start node config from workflow_triggers when AI created the trigger
  // row but omitted triggerFormId on the start node (keeps FormSelector populated).
  useEffect(() => {
    if (!triggerFormIdFromDB) return;
    if (startNodeTriggerFormId) return;
    if (hydratedStartFormRef.current === triggerFormIdFromDB) return;

    const startNode = workflowNodes.find((n) => n.type === 'start');
    if (!startNode) return;

    let cancelled = false;
    (async () => {
      let formName = startNode.data?.config?.triggerFormName || '';
      try {
        const { data } = await supabase
          .from('forms')
          .select('name')
          .eq('id', triggerFormIdFromDB)
          .maybeSingle();
        if (data?.name) formName = data.name;
      } catch {
        /* non-fatal */
      }
      if (cancelled) return;

      hydratedStartFormRef.current = triggerFormIdFromDB;
      setWorkflowNodes((prev) => {
        const updatedNodes = prev.map((n) => {
          if (n.type !== 'start') return n;
          const config = {
            ...(n.data?.config || {}),
            triggerType: n.data?.config?.triggerType || 'form_submission',
            triggerFormId: triggerFormIdFromDB,
            triggerFormName: formName || n.data?.config?.triggerFormName,
            formId: n.data?.config?.formId || triggerFormIdFromDB,
          };
          return {
            ...n,
            data: { ...n.data, config },
          };
        });
        requestAnimationFrame(() => {
          syncToReactFlow(updatedNodes, workflowConnectionsRef.current);
        });
        return updatedNodes;
      });
    })();

    return () => { cancelled = true; };
  }, [triggerFormIdFromDB, startNodeTriggerFormId, workflowNodes, syncToReactFlow]);

  // Track previous props to detect external changes (e.g., AI suggestions)
  const prevInitialNodesRef = useRef<string>('');
  const prevInitialConnectionsRef = useRef<string>('');

  // Initialize only once from props OR sync when props change externally
  useEffect(() => {
    const currentNodesJson = JSON.stringify(initialNodes);
    const currentConnectionsJson = JSON.stringify(initialConnections);
    
    // Check if props have changed externally (e.g., AI workflow applied)
    const propsChanged = prevInitialNodesRef.current !== currentNodesJson || 
                         prevInitialConnectionsRef.current !== currentConnectionsJson;
    
    if (!isInitialized.current) {
      // First initialization
      if (initialNodes.length > 0 || initialConnections.length > 0) {
        console.log('Initializing WorkflowDesigner with data:', { nodes: initialNodes.length, connections: initialConnections.length });
        const namedNodes = withDefaultPathNames(initialNodes, initialConnections);
        const normalizedConnections = normalizeConditionConnections(namedNodes, initialConnections);
        setWorkflowNodes(namedNodes);
        setWorkflowConnections([...normalizedConnections]);
        syncToReactFlow(namedNodes, normalizedConnections);
      } else {
        console.log('Initializing WorkflowDesigner with empty state');
        setWorkflowNodes([]);
        setWorkflowConnections([]);
        setReactFlowNodes([]);
        setReactFlowEdges([]);
      }
      isInitialized.current = true;
      prevInitialNodesRef.current = currentNodesJson;
      prevInitialConnectionsRef.current = currentConnectionsJson;
    } else if (propsChanged && (initialNodes.length > 0 || initialConnections.length > 0)) {
      // Props changed after initialization (e.g., AI workflow applied)
      console.log('🔄 External props changed - syncing to canvas:', { nodes: initialNodes.length, connections: initialConnections.length });
      const namedNodes = withDefaultPathNames(initialNodes, initialConnections);
      const normalizedConnections = normalizeConditionConnections(namedNodes, initialConnections);
      setWorkflowNodes(namedNodes);
      setWorkflowConnections([...normalizedConnections]);
      syncToReactFlow(namedNodes, normalizedConnections);
      prevInitialNodesRef.current = currentNodesJson;
      prevInitialConnectionsRef.current = currentConnectionsJson;
    }
  }, [initialNodes, initialConnections, syncToReactFlow, setReactFlowNodes, setReactFlowEdges]);

  // Track last added node position for sequential placement
  const lastAddedPositionRef = useRef<{ x: number; y: number } | null>(null);

  // Add node
  const addNodeToWorkflow = useCallback((nodeType: string, position: { x: number; y: number }) => {
    let finalPosition = position;
    
    // First check if we have a tracked last position
    if (lastAddedPositionRef.current) {
      finalPosition = {
        x: lastAddedPositionRef.current.x + (Math.random() - 0.5) * 20, // Small horizontal offset
        y: lastAddedPositionRef.current.y + 100, // 100px below the last node
      };
    } else {
      // If no tracked position, find the bottommost node in the current workflow
      setWorkflowNodes(currentNodes => {
        if (currentNodes.length > 0) {
          // Find the node with the highest y position (bottommost)
          const bottomNode = currentNodes.reduce((bottom, node) => 
            node.position.y > bottom.position.y ? node : bottom
          , currentNodes[0]);
          
          finalPosition = {
            x: bottomNode.position.x + (Math.random() - 0.5) * 20, // Small horizontal offset
            y: bottomNode.position.y + 100, // 100px below the bottommost node
          };
        }
        return currentNodes; // Don't modify nodes, just read them
      });
    }
    
    // Update the last added position
    lastAddedPositionRef.current = finalPosition;

    const newNode: WorkflowNode = {
      id: generateUUID(),
      type: nodeType as any,
      label: `${nodeType.charAt(0).toUpperCase() + nodeType.slice(1).replace('-', ' ')} Node`,
      position: finalPosition,
      data: { config: {} },
    };

    console.log('Adding node:', newNode);
    
    setWorkflowNodes(prev => {
      const updatedNodes = [...prev, newNode];
      syncToReactFlow(updatedNodes, workflowConnectionsRef.current);
      return updatedNodes;
    });
  }, [syncToReactFlow]);

  const addWorkflowConnection = useCallback((params: Connection, pathName?: string) => {
    if (!params.source || !params.target) return;

    const sourceNode = workflowNodesRef.current.find((node) => node.id === params.source);
    const sourceHandle = sourceNode?.type === 'condition' && params.target
      ? params.target
      : (params.sourceHandle || undefined);

    const newConnection: WorkflowConnection = {
      id: generateUUID(),
      source: params.source,
      target: params.target,
      sourceHandle,
      targetHandle: params.targetHandle || undefined,
    };
    let nextNodes = workflowNodesRef.current;
    if (sourceNode?.type === 'condition' && pathName?.trim()) {
      nextNodes = workflowNodesRef.current.map((node) => {
        if (node.id !== sourceNode.id) return node;
        const existing = Array.isArray(node.data?.config?.conditionPaths) ? node.data.config.conditionPaths : [];
        const name = pathName.trim();
        const conditionPaths = existing.some((item: { targetNodeId: string }) => item.targetNodeId === params.target)
          ? existing.map((item: { targetNodeId: string; name: string }) => item.targetNodeId === params.target ? { ...item, name } : item)
          : [...existing, { targetNodeId: params.target, name }];
        return { ...node, data: { ...node.data, config: { ...node.data?.config, conditionPaths } } };
      });
      setWorkflowNodes(nextNodes);
    }

    const nextConnections = normalizeConditionConnections(nextNodes, [...workflowConnectionsRef.current, newConnection]);
    setWorkflowConnections(nextConnections);
    syncToReactFlow(nextNodes, nextConnections);
  }, [syncToReactFlow]);

  // Handle connections
  const onConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target) return;
      
      // Prevent self-connections
      if (params.source === params.target) {
        return;
      }

      const sourceNode = workflowNodesRef.current.find((node) => node.id === params.source);
      const targetNode = workflowNodesRef.current.find((node) => node.id === params.target);

      // Prevent duplicate connections
      const isDuplicate = workflowConnectionsRef.current.some((conn) => {
        if (conn.source !== params.source || conn.target !== params.target) return false;
        if (sourceNode?.type === 'condition') return true;
        return conn.sourceHandle === (params.sourceHandle || undefined);
      });
      
      if (isDuplicate) {
        return;
      }
      if (sourceNode?.type === 'start' && targetNode?.type !== 'condition') {
        setWorkflowAlert(START_NEEDS_CONDITION_MESSAGE);
        return;
      }

      if (sourceNode?.type === 'condition') {
        setPendingPath(params);
        setPendingPathName(targetNode?.label || '');
        return;
      }

      addWorkflowConnection(params);
    },
    [addWorkflowConnection]
  );

  const confirmPathName = useCallback(() => {
    if (!pendingPath || !pendingPathName.trim()) return;
    addWorkflowConnection(pendingPath, pendingPathName);
    setPendingPath(null);
    setPendingPathName('');
  }, [addWorkflowConnection, pendingPath, pendingPathName]);

  // Handle node position changes (drag)
  const onNodeDragStop = useCallback(
    (event: React.MouseEvent, node: Node) => {
      setWorkflowNodes(prev => prev.map(n => 
        n.id === node.id 
          ? { ...n, position: node.position }
          : n
      ));
    },
    []
  );

  // Handle drag and drop from palette
  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const type = event.dataTransfer.getData('application/reactflow');
      if (!type) return;

      const reactFlowBounds = (event.target as Element).closest('.react-flow')?.getBoundingClientRect();
      if (!reactFlowBounds) return;

      const position = {
        x: event.clientX - reactFlowBounds.left,
        y: event.clientY - reactFlowBounds.top,
      };

      addNodeToWorkflow(type, position);
    },
    [addNodeToWorkflow]
  );

  // Update node configuration - stable callback that uses refs
  const updateNodeConfig = useCallback((nodeId: string, config: any) => {
    console.log('🔧 WorkflowDesigner: Updating node config:', nodeId, config);
    
    setWorkflowNodes(prev => {
      const updatedNodes = prev.map(node =>
        node.id === nodeId
          ? { 
              ...node, 
              data: { ...node.data, config },
              label: config.label || node.label
            }
          : node
      );
      
      // Use requestAnimationFrame to batch the sync
      requestAnimationFrame(() => {
        syncToReactFlow(updatedNodes, workflowConnectionsRef.current);
      });
      
      return updatedNodes;
    });
  }, [syncToReactFlow]);

  // Delete node - stable callback
  const deleteNode = useCallback((nodeId: string) => {
    console.log('Deleting node:', nodeId);
    
    setWorkflowNodes(prev => {
      const updatedNodes = prev.filter(node => node.id !== nodeId);
      setWorkflowConnections(prevConns => {
        const updatedConnections = prevConns.filter(
          conn => conn.source !== nodeId && conn.target !== nodeId
        );
        syncToReactFlow(updatedNodes, updatedConnections);
        return updatedConnections;
      });
      return updatedNodes;
    });
    
    setSelectedNodeId(null);
  }, [syncToReactFlow]);

  // Handle edge deletion
  const onEdgesDelete = useCallback((edgesToDelete: Edge[]) => {
    console.log('Deleting edges:', edgesToDelete.map(e => e.id));
    setWorkflowConnections(prev => 
      prev.filter(conn => !edgesToDelete.some(edge => edge.id === conn.id))
    );
  }, []);

  // Show hint when edge is selected
  const onSelectionChange = useCallback(({ edges }: OnSelectionChangeParams) => {
    if (edges.length > 0) {
      toast.info('Click on connection to rename or delete it', { duration: 2000 });
    }
  }, []);

  // Handle edge click - open modal
  const onEdgeClick = useCallback((event: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id);
    setIsEdgeModalOpen(true);
  }, []);

  // Get selected edge name
  const selectedEdgeName = useMemo(() => {
    if (!selectedEdgeId) return '';
    const conn = workflowConnections.find(c => c.id === selectedEdgeId);
    if (!conn) return '';
    const source = workflowNodes.find((node) => node.id === conn.source);
    if (source?.type === 'condition') {
      return conditionPathLabel(source.data?.config, conn.target, conn.label || '');
    }
    return conn?.label || '';
  }, [selectedEdgeId, workflowConnections, workflowNodes]);

  // Save edge name
  const handleSaveEdgeName = useCallback((edgeId: string, name: string) => {
    const conn = workflowConnectionsRef.current.find((item) => item.id === edgeId);
    const source = workflowNodesRef.current.find((node) => node.id === conn?.source);
    if (conn && source?.type === 'condition') {
      const nextNodes = workflowNodesRef.current.map((node) => {
        if (node.id !== source.id) return node;
        const existing = Array.isArray(node.data?.config?.conditionPaths) ? node.data.config.conditionPaths : [];
        const conditionPaths = existing.some((item: { targetNodeId: string }) => item.targetNodeId === conn.target)
          ? existing.map((item: { targetNodeId: string; name: string }) => item.targetNodeId === conn.target ? { ...item, name } : item)
          : [...existing, { targetNodeId: conn.target, name }];
        return { ...node, data: { ...node.data, config: { ...node.data?.config, conditionPaths } } };
      });
      setWorkflowNodes(nextNodes);
      syncToReactFlow(nextNodes, workflowConnectionsRef.current);
      return;
    }
    setWorkflowConnections(prev => {
      const updated = prev.map(item =>
        item.id === edgeId ? { ...item, label: name } : item
      );
      syncToReactFlow(workflowNodesRef.current, updated);
      return updated;
    });
  }, [syncToReactFlow]);

  // Delete edge from modal
  const handleDeleteEdge = useCallback((edgeId: string) => {
    // Close modal first to prevent state conflicts
    setIsEdgeModalOpen(false);
    setSelectedEdgeId(null);
    
    // Then delete the edge
    setWorkflowConnections(prev => {
      const updated = prev.filter(conn => conn.id !== edgeId);
      return updated;
    });
    setReactFlowEdges(prev => prev.filter(edge => edge.id !== edgeId));
  }, [setReactFlowEdges]);

  // Close edge modal
  const handleCloseEdgeModal = useCallback(() => {
    setIsEdgeModalOpen(false);
    setSelectedEdgeId(null);
  }, []);

  const { userProfile } = useAuth();

  // Sync workflow trigger when saving
  const syncWorkflowTrigger = useCallback(async (nodes: WorkflowNode[]) => {
    if (!workflowId || !userProfile?.organization_id) return;

    const startNode = nodes.find(n => n.type === 'start');
    const startConfig = { ...(startNode?.data?.config || {}) };
    // Heal aliases → triggerFormId before sync/persist
    const resolvedFormId = startConfig.triggerFormId
      || startConfig.formId
      || startConfig.sourceFormId;
    if (resolvedFormId && !startConfig.triggerFormId) {
      startConfig.triggerFormId = resolvedFormId;
      startConfig.formId = startConfig.formId || resolvedFormId;
      if (startNode) {
        startNode.data = {
          ...startNode.data,
          config: startConfig,
        };
      }
    }
    
    // Manual triggers don't need to be synced to workflow_triggers table
    if (!startConfig?.triggerType || startConfig.triggerType === 'manual') {
      console.log('⚠️ Manual trigger or no trigger type - skipping sync');
      return;
    }

    // For rule triggers, we need both formId and ruleId
    if ((startConfig.triggerType === 'rule_success' || startConfig.triggerType === 'rule_failure') 
        && (!startConfig.triggerFormId || !startConfig.ruleId)) {
      console.log('⚠️ Rule trigger requires both form and rule to be selected');
      return;
    }

    // For form-based triggers, we need the formId
    if (!startConfig.triggerFormId && startConfig.triggerType !== 'manual') {
      console.log('⚠️ No trigger form configured in start node');
      return;
    }

    // Map frontend trigger types to database constraint values
    // DB constraint: CHECK ((trigger_type = ANY (ARRAY['onFormSubmit', 'onFormCompletion', 'onFormApproval', 'onFormRejection'])))
    const triggerTypeMap: Record<string, string> = {
      'form_submission': 'onFormSubmit',
      'form_completion': 'onFormCompletion',
      'form_approval': 'onFormApproval',
      'form_rejection': 'onFormRejection',
      // Rule triggers - skip syncing to workflow_triggers (handled via triggerService)
      'rule_success': null,
      'rule_failure': null
    } as Record<string, string | null>;

    const dbTriggerType = triggerTypeMap[startConfig.triggerType];
    if (!dbTriggerType) return;

    // Build trigger ID including rule ID for rule triggers
    const triggerId = startConfig.ruleId 
      ? `${workflowId}_${dbTriggerType}_${startConfig.triggerFormId}_${startConfig.ruleId}`
      : `${workflowId}_${dbTriggerType}_${startConfig.triggerFormId}`;

    // Check if trigger already exists
    const { data: existingTriggers } = await supabase
      .from('workflow_triggers')
      .select('id')
      .eq('target_workflow_id', workflowId)
      .eq('trigger_id', triggerId);

    if (existingTriggers && existingTriggers.length > 0) {
      console.log('✅ Trigger already exists');
      return;
    }

    // Create trigger with rule information in metadata
    const triggerPayload = {
      organization_id: userProfile.organization_id,
      trigger_id: triggerId,
      target_workflow_id: workflowId,
      trigger_type: dbTriggerType,
      source_form_id: startConfig.triggerFormId,
      metadata: { 
        nodeId: startNode?.id, 
        nodeType: startNode?.type,
        ruleId: startConfig.ruleId || null,
        ruleName: startConfig.ruleName || null
      },
      created_by: userProfile.id
    };

    const { error } = await supabase
      .from('workflow_triggers')
      .insert({ ...triggerPayload, is_active: true });

    if (error) {
      console.error('❌ Error creating trigger:', error);
      toast.error('Failed to create workflow trigger');
    } else {
      console.log('✅ Created workflow trigger:', { triggerType: dbTriggerType, ruleId: startConfig.ruleId });
      toast.success('Workflow trigger created');
    }
  }, [workflowId, userProfile?.organization_id, userProfile?.id]);

  // Save current state - use refs for latest values
  const handleSave = useCallback(async () => {
    console.log('Saving workflow state:', { nodes: workflowNodesRef.current.length, connections: workflowConnectionsRef.current.length });

    if (startNodeNeedsCondition(workflowNodesRef.current, workflowConnectionsRef.current)) {
      setWorkflowAlert(START_NEEDS_CONDITION_MESSAGE);
      return;
    }
    if (workflowMissingManualButtonName(workflowNodesRef.current)) {
      setWorkflowAlert(MANUAL_BUTTON_NAME_MESSAGE);
      return;
    }
    if (workflowMissingPathName(workflowNodesRef.current, workflowConnectionsRef.current)) {
      setWorkflowAlert(PATH_NAME_MESSAGE);
      return;
    }
    
    // Sync trigger first
    await syncWorkflowTrigger(workflowNodesRef.current);
    
    onSave(workflowNodesRef.current, workflowConnectionsRef.current);
  }, [onSave, syncWorkflowTrigger]);

  // Close panel handler - stable
  const handleClosePanel = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  // Memoize the config change handler for the selected node
  const handleConfigChange = useMemo(() => {
    if (!selectedNodeId) return () => {};
    return (config: any) => updateNodeConfig(selectedNodeId, config);
  }, [selectedNodeId, updateNodeConfig]);

  // Memoize the delete handler for the selected node
  const handleDeleteNode = useMemo(() => {
    if (!selectedNodeId) return () => {};
    return () => deleteNode(selectedNodeId);
  }, [selectedNodeId, deleteNode]);

  // Track if there are unsaved changes
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Mark changes when nodes or connections change after initialization
  useEffect(() => {
    if (isInitialized.current) {
      setHasUnsavedChanges(true);
    }
  }, [workflowNodes, workflowConnections]);

  // Save with feedback
  const handleSaveWithFeedback = useCallback(async () => {
    await handleSave();
    setHasUnsavedChanges(false);
  }, [handleSave]);

  // Get the center of the current viewport
  const getViewportCenter = useCallback(() => {
    const { x, y, zoom } = reactFlowInstance.getViewport();
    // Get the container dimensions
    const container = document.querySelector('.react-flow');
    const width = container?.clientWidth ?? 800;
    const height = container?.clientHeight ?? 600;
    
    // Calculate center in flow coordinates
    return {
      x: (-x + width / 2) / zoom,
      y: (-y + height / 2) / zoom,
    };
  }, [reactFlowInstance]);

  return (
    <div className="h-full flex">
      <NodePalette onAddNode={addNodeToWorkflow} getViewportCenter={getViewportCenter} />
      
      <div className="flex-1 relative">
        {/* Save Workflow Button */}
        <div className="absolute top-4 right-4 z-10">
          <button
            onClick={handleSaveWithFeedback}
            className={`flex items-center gap-2 px-4 py-2 rounded-md font-medium transition-colors ${ hasUnsavedChanges ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80' }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
              <polyline points="17 21 17 13 7 13 7 21"/>
              <polyline points="7 3 7 8 15 8"/>
            </svg>
            {hasUnsavedChanges ? 'Save Workflow*' : 'Save Workflow'}
          </button>
        </div>

        <ReactFlow
          nodes={reactFlowNodes}
          edges={reactFlowEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onEdgesDelete={onEdgesDelete}
          onSelectionChange={onSelectionChange}
          onConnect={onConnect}
          onNodeDragStop={onNodeDragStop}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onEdgeClick={onEdgeClick}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          className="bg-slate-50"
        >
          <Controls />
          <MiniMap />
          <Background variant={BackgroundVariant.Dots} gap={12} size={1} />
        </ReactFlow>
      </div>

      {selectedNode && (
        <NodeConfigPanel
          key={selectedNode.id}
          node={selectedNode}
          workflowNodes={workflowNodes}
          workflowConnections={workflowConnections}
          workflowId={workflowId}
          projectId={projectId}
          triggerFormId={triggerFormId}
          triggerFormName={startNodeTriggerFormName}
          formFields={formFields}
          onConfigChange={handleConfigChange}
          onDelete={handleDeleteNode}
          onClose={handleClosePanel}
          onSave={handleSave}
        />
      )}

      <EdgeConfigModal
        isOpen={isEdgeModalOpen}
        edgeId={selectedEdgeId}
        edgeName={selectedEdgeName}
        onClose={handleCloseEdgeModal}
        onSave={handleSaveEdgeName}
        onDelete={handleDeleteEdge}
      />

      <AlertDialog open={Boolean(workflowAlert)} onOpenChange={(open) => { if (!open) setWorkflowAlert(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{workflowAlert === MANUAL_BUTTON_NAME_MESSAGE ? 'Button name required' : workflowAlert === PATH_NAME_MESSAGE ? 'Path name required' : 'Condition node required'}</AlertDialogTitle>
            <AlertDialogDescription>{workflowAlert}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setWorkflowAlert(null)}>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={Boolean(pendingPath)} onOpenChange={(open) => { if (!open) { setPendingPath(null); setPendingPathName(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Name this path</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="path-name">Path name</Label>
            <Input
              id="path-name"
              value={pendingPathName}
              onChange={(event) => setPendingPathName(event.target.value)}
              placeholder="Enter a name for this path"
              maxLength={50}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setPendingPath(null); setPendingPathName(''); }}>Cancel</Button>
            <Button onClick={confirmPathName} disabled={!pendingPathName.trim()}>Create path</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Wrapper component with ReactFlowProvider
export function WorkflowDesigner(props: WorkflowDesignerProps) {
  return (
    <ReactFlowProvider>
      <WorkflowDesignerInner {...props} />
    </ReactFlowProvider>
  );
}
