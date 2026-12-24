import React, { useState, useEffect } from 'react';
import { Responsive, WidthProvider } from 'react-grid-layout';
import { useReports } from '@/hooks/useReports';
import { ReportComponent } from '@/types/reports';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ComponentConfigDialog } from './ComponentConfigDialog';
import { ChartPropertiesPane } from './ChartPropertiesPane';
import { DynamicTable } from './DynamicTable';
import { EnhancedDynamicTable } from './EnhancedDynamicTable';
import { FormSubmissionsTable } from './FormSubmissionsTable';
import { ChartPreview } from './ChartPreview';
import { MetricCard } from './MetricCard';
import { QueryChartComponent } from './QueryChartComponent';
import { Plus, Save, BarChart3, Table as TableIcon, Hash, Type, FileText, Move, MousePointer, Edit2, Check, X, Image, Video, Link as LinkIcon, File, Database, ChevronDown, Sparkles } from 'lucide-react';
import { AIReportBuilder } from './AIReportBuilder';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AddMediaDialog } from './AddMediaDialog';
import { EditMediaDialog } from './EditMediaDialog';
import { MediaComponent } from './MediaComponent';
import { useDashboards } from '@/hooks/useDashboards';
import { ReportMedia } from '@/types/dashboard';
import { useToast } from '@/hooks/use-toast';
import { LoadingScreen } from '@/components/LoadingScreen';
import { useNavigate } from 'react-router-dom';
import { resolveDrilldownState } from './utils/drilldownState';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
const ResponsiveGridLayout = WidthProvider(Responsive);
interface ReportEditorProps {
  reportId: string;
  reportName: string;
  onSave: () => void;
}
export function ReportEditor({
  reportId,
  reportName,
  onSave
}: ReportEditorProps) {
  const [components, setComponents] = useState<ReportComponent[]>([]);
  const [isConfigDialogOpen, setIsConfigDialogOpen] = useState(false);
  const [editingComponent, setEditingComponent] = useState<ReportComponent | null>(null);
  const [newComponentType, setNewComponentType] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedComponent, setSelectedComponent] = useState<ReportComponent | null>(null);
  const [isPropertiesPaneOpen, setIsPropertiesPaneOpen] = useState(false);
  const [isPropertiesPaneExpanded, setIsPropertiesPaneExpanded] = useState(false);
  const [isDragEnabled, setIsDragEnabled] = useState(true);
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempReportName, setTempReportName] = useState(reportName);
  const [displayName, setDisplayName] = useState(reportName);
  const [isMediaDialogOpen, setIsMediaDialogOpen] = useState(false);
  const [isAIBuilderOpen, setIsAIBuilderOpen] = useState(false);
  const [isEditMediaDialogOpen, setIsEditMediaDialogOpen] = useState(false);
  const [editingMedia, setEditingMedia] = useState<ReportMedia | null>(null);
  const [mediaItems, setMediaItems] = useState<ReportMedia[]>([]);
  const [drilldownStates, setDrilldownStates] = useState<{
    [componentId: string]: {
      path: string[];
      values: string[];
    };
  }>({});
  const navigate = useNavigate();
  const {
    fetchReportComponents,
    saveReportComponent,
    updateReportComponent,
    deleteReportComponent,
    getFormFields,
    updateReport,
    forms
  } = useReports();
  const { fetchReportMedia, addReportMedia, deleteReportMedia, updateReportMedia } = useDashboards();
  const {
    toast
  } = useToast();
  const maxGridRows = Math.max(
    ...components.map(component => (component.layout?.y || 0) + (component.layout?.h || 0)),
    ...mediaItems.map(media => (media.layout?.y || 0) + (media.layout?.h || 0)),
    12
  ) + 6;

  useEffect(() => {
    loadComponents();
    loadMedia();
  }, [reportId]);

  useEffect(() => {
    setTempReportName(reportName);
    setDisplayName(reportName);
  }, [reportName]);

  const loadMedia = async () => {
    if (reportId === 'new') return;
    try {
      const media = await fetchReportMedia(reportId);
      setMediaItems(media);
    } catch (error) {
      console.error('Error loading media:', error);
    }
  };

  const handleAddMedia = async (mediaData: any) => {
    try {
      const newMedia = await addReportMedia({ ...mediaData, report_id: reportId });
      setMediaItems(prev => [...prev, newMedia]);
      setIsMediaDialogOpen(false);
      toast({
        title: "Success",
        description: "Media added successfully"
      });
    } catch (error) {
      console.error('Error adding media:', error);
      toast({
        title: "Error",
        description: "Failed to add media",
        variant: "destructive"
      });
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    try {
      await deleteReportMedia(mediaId);
      setMediaItems(prev => prev.filter(m => m.id !== mediaId));
      toast({
        title: "Success",
        description: "Media deleted successfully"
      });
    } catch (error) {
      console.error('Error deleting media:', error);
      toast({
        title: "Error",
        description: "Failed to delete media",
        variant: "destructive"
      });
    }
  };

  const handleEditMedia = (media: ReportMedia) => {
    setEditingMedia(media);
    setIsEditMediaDialogOpen(true);
  };

  const handleUpdateMedia = async (mediaId: string, updates: Partial<ReportMedia>) => {
    try {
      const updatedMedia = await updateReportMedia(mediaId, updates);
      setMediaItems(prev => prev.map(m => m.id === mediaId ? updatedMedia : m));
      setIsEditMediaDialogOpen(false);
      setEditingMedia(null);
      toast({
        title: "Success",
        description: "Media updated successfully"
      });
    } catch (error) {
      console.error('Error updating media:', error);
      toast({
        title: "Error",
        description: "Failed to update media",
        variant: "destructive"
      });
    }
  };
  const loadComponents = async () => {
    try {
      // Skip loading components for new reports
      if (reportId === 'new') {
        setComponents([]);
        setLoading(false);
        return;
      }
      const reportComponents = await fetchReportComponents(reportId);
      // Type the components properly
      const typedComponents: ReportComponent[] = reportComponents.map(comp => ({
        ...comp,
        type: comp.type as ReportComponent['type'],
        config: comp.config as any,
        layout: comp.layout as any
      }));
      setComponents(typedComponents);
    } catch (error) {
      console.error('Error loading components:', error);
      toast({
        title: "Error",
        description: "Failed to load report components",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStartEditingName = () => {
    setIsEditingName(true);
    setTempReportName(displayName);
  };

  const handleSaveReportName = async () => {
    const nextName = tempReportName.trim();
    if (!nextName) return;
    try {
      // Update the report name in the database
      await updateReport(reportId, { name: nextName });
      setDisplayName(nextName);
      setIsEditingName(false);
      toast({
        title: "Success",
        description: "Report name updated successfully"
      });
    } catch (error) {
      console.error('Error updating report name:', error);
      toast({
        title: "Error",
        description: "Failed to update report name",
        variant: "destructive"
      });
    }
  };

  const handleCancelEditingName = () => {
    setIsEditingName(false);
    setTempReportName(displayName);
  };
  const handleAddComponent = (type: string) => {
    setNewComponentType(type);
    setEditingComponent(null);
    setIsConfigDialogOpen(true);
  };
  const handleEditComponent = (component: ReportComponent) => {
    setEditingComponent(component);
    setNewComponentType('');
    setIsConfigDialogOpen(true);
  };
  const handleSaveComponent = async (componentData: any) => {
    try {
      console.log('Saving component:', componentData);

      // If this is a new report, we need to create it first
      if (reportId === 'new') {
        toast({
          title: "Error",
          description: "Please save the report first before adding components",
          variant: "destructive"
        });
        return;
      }
      if (editingComponent) {
        const updatedComponent = await updateReportComponent(editingComponent.id, {
          config: componentData.config,
          layout: componentData.layout
        });
        const typedUpdatedComponent: ReportComponent = {
          ...updatedComponent,
          type: updatedComponent.type as ReportComponent['type'],
          config: updatedComponent.config as any,
          layout: updatedComponent.layout as any
        };
        setComponents(prev => prev.map(comp => comp.id === editingComponent.id ? typedUpdatedComponent : comp));
        console.log('Component updated successfully');
      } else {
        const defaultLayout = {
          x: 0,
          y: Math.max(...components.map(c => c.layout.y + c.layout.h), 0),
          w: 6,
          h: 4
        };
        const newComponent = await saveReportComponent({
          report_id: reportId,
          type: newComponentType as ReportComponent['type'],
          config: componentData.config || {},
          layout: componentData.layout || defaultLayout
        });
        const typedNewComponent: ReportComponent = {
          ...newComponent,
          type: newComponent.type as ReportComponent['type'],
          config: newComponent.config as any,
          layout: newComponent.layout as any
        };
        setComponents(prev => [...prev, typedNewComponent]);
        console.log('Component created successfully');
      }
      setIsConfigDialogOpen(false);
      setEditingComponent(null);
      setNewComponentType('');
      toast({
        title: "Success",
        description: editingComponent ? "Component updated successfully" : "Component added successfully"
      });
    } catch (error) {
      console.error('Error saving component:', error);
      toast({
        title: "Error",
        description: "Failed to save component. Please try again.",
        variant: "destructive"
      });
    }
  };
  const handleDeleteComponent = async (componentId: string) => {
    try {
      await deleteReportComponent(componentId);
      setComponents(prev => prev.filter(comp => comp.id !== componentId));
      toast({
        title: "Success",
        description: "Component deleted successfully"
      });
    } catch (error) {
      console.error('Error deleting component:', error);
      toast({
        title: "Error",
        description: "Failed to delete component",
        variant: "destructive"
      });
    }
  };
  const handleLayoutChange = async (layout: any[], allLayouts: any) => {
    // Update components layout
    const updatedComponents = components.map(component => {
      const layoutItem = layout.find(item => item.i === component.id);
      if (layoutItem) {
        return {
          ...component,
          layout: {
            x: layoutItem.x,
            y: layoutItem.y,
            w: layoutItem.w,
            h: layoutItem.h
          }
        };
      }
      return component;
    });
    setComponents(updatedComponents);

    // Update media layout
    const updatedMedia = mediaItems.map(media => {
      const layoutItem = layout.find(item => item.i === `media-${media.id}`);
      if (layoutItem) {
        return {
          ...media,
          layout: {
            x: layoutItem.x,
            y: layoutItem.y,
            w: layoutItem.w,
            h: layoutItem.h
          }
        };
      }
      return media;
    });
    setMediaItems(updatedMedia);

    // Save component layout changes to database
    for (const component of updatedComponents) {
      try {
        await updateReportComponent(component.id, {
          layout: component.layout
        });
      } catch (error) {
        console.error('Error updating component layout:', error);
      }
    }

    // Save media layout changes to database
    for (const media of updatedMedia) {
      const layoutItem = layout.find(item => item.i === `media-${media.id}`);
      if (layoutItem) {
        try {
          await updateReportMedia(media.id, {
            layout: media.layout
          });
        } catch (error) {
          console.error('Error updating media layout:', error);
        }
      }
    }
  };
  const handleComponentClick = (component: ReportComponent, event: React.MouseEvent) => {
    // Only allow component selection when dragging is disabled
    if (!isDragEnabled) {
      const target = event.target as HTMLElement;
      
      // Check if the click originated from within a chart that supports drilldown
      const isChartDrilldownClick = target.closest('.recharts-wrapper, .recharts-surface, .recharts-bar, .recharts-pie-sector, .recharts-line, .recharts-area, .recharts-dot, .recharts-scatter-symbol, .recharts-rectangle, .recharts-sector') ||
                                   target.classList.contains('recharts-bar') ||
                                   target.classList.contains('recharts-pie-sector') ||
                                   target.classList.contains('recharts-line') ||
                                   target.classList.contains('recharts-area') ||
                                   target.classList.contains('recharts-dot') ||
                                   target.classList.contains('recharts-rectangle') ||
                                   target.classList.contains('recharts-sector');
      
      // Check if the click originated from a button (for table drilldown, sorting, filtering)
      const isButtonClick = target.closest('button') || target.tagName === 'BUTTON';
      
      // Check if the click originated from an input (for search)
      const isInputClick = target.closest('input') || target.tagName === 'INPUT';
      
      // Check if the click originated from a badge (drilldown active indicators)
      const isBadgeClick = target.closest('[data-slot="badge"]') || target.classList.contains('badge');
      
      // If it's a chart drilldown click and the component supports drilldown, don't open properties
      if (isChartDrilldownClick && component.config && (component.config as any).drilldownConfig?.enabled) {
        return; // Let the chart handle the drilldown
      }
      
      // If it's a button, input, or badge click within a table component, don't open properties
      if ((isButtonClick || isInputClick || isBadgeClick) && component.type === 'table') {
        return; // Let the table handle the interaction
      }
      
      event.stopPropagation();
      setSelectedComponent(component);
      setIsPropertiesPaneOpen(true);
    }
  };
  const handlePropertiesPaneClose = () => {
    setIsPropertiesPaneOpen(false);
    setSelectedComponent(null);
    setIsPropertiesPaneExpanded(false);
  };
  const toggleDragMode = () => {
    setIsDragEnabled(!isDragEnabled);
    // Close properties pane when switching to drag mode
    if (!isDragEnabled) {
      setIsPropertiesPaneOpen(false);
      setSelectedComponent(null);
    }
  };
  const handleComponentRename = async (componentId: string, newName: string) => {
    try {
      const component = components.find(c => c.id === componentId);
      if (!component) return;
      const updatedConfig = {
        ...component.config,
        name: newName
      };
      await updateReportComponent(componentId, {
        config: updatedConfig
      });
      setComponents(prev => prev.map(comp => comp.id === componentId ? {
        ...comp,
        config: updatedConfig
      } : comp));
      toast({
        title: "Success",
        description: "Component renamed successfully"
      });
    } catch (error) {
      console.error('Error renaming component:', error);
      toast({
        title: "Error",
        description: "Failed to rename component",
        variant: "destructive"
      });
    }
  };
  const handleApplyFilter = (componentId: string) => {
    const component = components.find(c => c.id === componentId);
    if (component) {
      handleEditComponent(component);
      setIsPropertiesPaneOpen(false);
    }
  };
  const handleChangeTheme = async (componentId: string, theme: any) => {
    try {
      const component = components.find(c => c.id === componentId);
      if (!component) return;
      const updatedConfig = {
        ...component.config,
        colorTheme: theme
      };
      await updateReportComponent(componentId, {
        config: updatedConfig
      });
      setComponents(prev => prev.map(comp => comp.id === componentId ? {
        ...comp,
        config: updatedConfig
      } : comp));
      toast({
        title: "Success",
        description: "Theme applied successfully"
      });
    } catch (error) {
      console.error('Error updating theme:', error);
      toast({
        title: "Error",
        description: "Failed to apply theme",
        variant: "destructive"
      });
    }
  };
  const handleDrilldown = (componentId: string, drilldownLevel: string, drilldownValue: string) => {
    setDrilldownStates(prev => {
      const currentState = prev[componentId] || {
        path: [],
        values: []
      };
      const component = components.find(c => c.id === componentId);
      const config = component?.config as any;
      
      // Support both drilldownConfig and crossRefConfig drilldown levels
      // Check for non-empty arrays, not just existence (empty array is truthy!)
      const drilldownLevels = 
        (config?.drilldownConfig?.drilldownLevels?.length > 0 ? config.drilldownConfig.drilldownLevels : null) ||
        (config?.drilldownConfig?.levels?.length > 0 ? config.drilldownConfig.levels : null) ||
        (config?.crossRefConfig?.drilldownLevels?.length > 0 ? config.crossRefConfig.drilldownLevels : null) ||
        [];
      
      // For cross-ref charts, the first value is always parentRefId (drilldownLevel might be empty)
      // So we allow adding values even if drilldownLevels is technically empty for the first click
      const isCrossRef = config?.crossRefConfig?.enabled && config?.crossRefConfig?.crossRefFieldId;
      const nextState = resolveDrilldownState({
        currentState,
        drilldownLevel,
        drilldownValue,
        drilldownLevels,
        isCrossRef,
      });
      
      const newState = {
        ...prev,
        [componentId]: {
          path: nextState.path,
          values: nextState.values
        }
      };
      
      console.log('📊 Updated drilldownState:', newState[componentId]);
      
      return newState;
    });
  };
  const renderComponent = (component: ReportComponent) => {
    // Create a config hash to force re-render when config changes
    const configKey = JSON.stringify(component.config);
    
    switch (component.type) {
      case 'chart':
        return <ChartPreview key={`${component.id}-${configKey}`} config={component.config as any} hideControls={true} onDrilldown={(level, value) => handleDrilldown(component.id, level, value)} drilldownState={drilldownStates[component.id]} />;
      case 'table':
        return <EnhancedDynamicTable key={`${component.id}-${configKey}`} config={component.config as any} hideTitle onDrilldown={(level, value) => handleDrilldown(component.id, level, value)} drilldownState={drilldownStates[component.id]} />;
      case 'form-submissions':
        return <FormSubmissionsTable key={`${component.id}-${configKey}`} config={component.config as any} hideTitle />;
      case 'metric-card':
        return <MetricCard config={component.config as any} />;
      case 'query-chart':
        return <QueryChartComponent key={`${component.id}-${configKey}`} config={component.config as any} />;
      case 'text':
        return <div className="h-full" style={{
          fontSize: (component.config as any).fontSize || 'medium',
          fontWeight: (component.config as any).fontWeight || 'normal',
          textAlign: (component.config as any).textAlign || 'left',
          color: (component.config as any).color || 'inherit',
          backgroundColor: (component.config as any).backgroundColor || 'transparent',
          padding: (component.config as any).padding || 'medium'
        }} dangerouslySetInnerHTML={{
          __html: (component.config as any).content || 'Text content'
        }} />;
      default:
        return <div className="h-full flex items-center justify-center text-muted-foreground">
            Unknown component type: {component.type}
          </div>;
    }
  };
  if (loading) {
    return <LoadingScreen message="Loading report editor..." />;
  }
  // Combine components and media items into a single grid layout
  const componentGridItems = components.map(component => ({
    i: component.id,
    x: component.layout.x,
    y: component.layout.y,
    w: component.layout.w,
    h: component.layout.h,
    minW: component.type === 'chart' || component.type === 'query-chart' ? 1 : 2,
    minH: 2
  }));

  const mediaGridItems = mediaItems.map(media => ({
    i: `media-${media.id}`,
    x: media.layout?.x ?? 0,
    y: media.layout?.y ?? Math.max(...components.map(c => c.layout.y + c.layout.h), ...mediaItems.map(m => (m.layout?.y ?? 0) + (m.layout?.h ?? 3)), 0),
    w: media.layout?.w ?? 6,
    h: media.layout?.h ?? 3,
    minW: 2,
    minH: 2
  }));

  const gridItems = [...componentGridItems, ...mediaGridItems];
  return (
    <div className="space-y-6">
      {/* Action Buttons - Consolidated */}
      <div className="flex items-center justify-end gap-2">
          {/* Drag Mode Toggle */}
          <Button variant={isDragEnabled ? "default" : "outline"} size="sm" onClick={toggleDragMode} className="flex items-center gap-2">
            {isDragEnabled ? <Move className="h-4" /> : <MousePointer className="icon-md " />}
            <span className="hidden sm:inline">{isDragEnabled ? 'Drag' : 'Select'}</span>
          </Button>

          {/* AI Report Builder Button */}
          <Button variant="outline" size="sm" onClick={() => setIsAIBuilderOpen(true)} className="gap-2">
            <Sparkles className="icon-md text-module-query" />
            <span className="hidden sm:inline">AI Builder</span>
          </Button>
          
          {/* Add Component Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Plus className="icon-md mr-2 text-module-query " />
                Add Component
                <ChevronDown className="icon-xs ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => handleAddComponent('chart')}>
                <BarChart3 className="icon-md mr-2 text-module-forms" />
                Chart
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleAddComponent('query-chart')}>
                <Database className="icon-md mr-2 text-module-forms" />
                Query Chart
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleAddComponent('table')}>
                <TableIcon className="icon-md mr-2 text-module-forms" />
                Table
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleAddComponent('form-submissions')}>
                <FileText className="icon-md mr-2 text-module-forms " />
                Form Submissions
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleAddComponent('metric-card')}>
                <Hash className="icon-md mr-2 text-module-forms" />
                Metric Card
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleAddComponent('text')}>
                <Type className="icon-md mr-2 text-module-forms" />
                Text Block
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setIsMediaDialogOpen(true)}>
                <Image className="icon-md mr-2 text-module-forms" />
                Media
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button size="sm" onClick={onSave}>
            <Save className="icon-md mr-2" />
            Save
          </Button>
        </div>

      {/* AI Report Builder Dialog */}
      <AIReportBuilder
        open={isAIBuilderOpen}
        onOpenChange={setIsAIBuilderOpen}
        reportId={reportId}
        onComponentGenerated={async (componentData) => {
          try {
            if (reportId === 'new') {
              toast({ title: "Error", description: "Please save the report first", variant: "destructive" });
              return;
            }
            const defaultLayout = {
              x: 0,
              y: Math.max(...components.map(c => c.layout.y + c.layout.h), 0),
              w: 6,
              h: 4
            };
            const newComponent = await saveReportComponent({
              report_id: reportId,
              type: componentData.type as any,
              config: componentData.config || {},
              layout: defaultLayout
            });
            const typedNew = {
              ...newComponent,
              type: newComponent.type as any,
              config: newComponent.config as any,
              layout: newComponent.layout as any
            };
            setComponents(prev => [...prev, typedNew]);
            toast({ title: "Success", description: "AI-generated component added" });
            setIsAIBuilderOpen(false);
          } catch (error) {
            console.error('Error adding AI component:', error);
            toast({ title: "Error", description: "Failed to add component", variant: "destructive" });
          }
        }}
      />

      {/* Mode Indicator */}
      {!isDragEnabled && <div className="bg-blue-100 dark:bg-blue-900 border border-blue-200 dark:border-blue-800 rounded-lg p-3 mb-4">
          <p className="text-sm text-blue-800 dark:text-blue-200 flex items-center gap-2">
            <MousePointer className="icon-md" />
            <span><strong>Select Mode:</strong> Click a chart or table to open properties, then use Edit Configuration. Switch to Drag Mode to rearrange components.</span>
          </p>
        </div>}

      {/* Grid Layout */}
      <div className={`transition-all duration-300 ${isPropertiesPaneOpen ? (isPropertiesPaneExpanded ? 'mr-[50vw]' : 'mr-80') : 'mr-0'}`}>
        {(components.length > 0 || mediaItems.length > 0) ? <ResponsiveGridLayout 
        className="layout" 
        layouts={{
          lg: gridItems
        }} 
        breakpoints={{
          lg: 1200,
          md: 996,
          sm: 768,
          xs: 480,
          xxs: 0
        }} 
        cols={{
          lg: 12,
          md: 10,
          sm: 6,
          xs: 4,
          xxs: 2
        }} 
        maxRows={maxGridRows}
        isBounded={true}
        compactType="vertical"
        rowHeight={60} 
        isDraggable={isDragEnabled} 
        isResizable={isDragEnabled} 
        draggableCancel="button, input, select, textarea, a, td, th, table, [role='button'], .recharts-wrapper, .no-drag"
        onLayoutChange={isDragEnabled ? handleLayoutChange : undefined}>
            {/* Render report components */}
            {components.map(component => <div key={component.id} className="relative group">
                <Card className={`flex h-full flex-col overflow-hidden transition-all ${!isDragEnabled ? 'cursor-pointer' : 'cursor-move'} ${selectedComponent?.id === component.id ? 'ring-2 ring-primary shadow-lg' : !isDragEnabled ? 'hover:shadow-md hover:ring-1 hover:ring-muted-foreground/20' : ''}`} onClick={e => handleComponentClick(component, e)}>
                  <div className="flex items-center gap-2 border-b px-2 py-1">
                    {isEditingName ? (
                      <input
                        type="text"
                        value={tempReportName}
                        onChange={(e) => setTempReportName(e.target.value)}
                        className="h-7 min-w-0 flex-1 rounded border px-2 text-sm"
                        onClick={(e) => e.stopPropagation()}
                        onFocus={(e) => e.currentTarget.select()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveReportName();
                          if (e.key === 'Escape') handleCancelEditingName();
                        }}
                        autoFocus
                      />
                    ) : (
                      <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-semibold" onClick={(e) => { e.stopPropagation(); handleStartEditingName(); }}>
                        {displayName}
                      </button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditComponent(component);
                      }}
                    >
                      Configure
                    </Button>
                  </div>
                  <CardContent className={`${component.type === 'chart' || component.type === 'query-chart' ? 'p-1' : 'p-4'} min-h-0 flex-1 relative`}>
                    {renderComponent(component)}
                  </CardContent>
                </Card>
              </div>)}
            {/* Render media items */}
            {mediaItems.map(media => (
              <div key={`media-${media.id}`} className="relative group h-full">
                <Card className={`h-full overflow-hidden transition-all ${isDragEnabled ? 'cursor-move' : ''}`}>
                  <CardContent className="p-2 h-full relative">
                    <MediaComponent
                      media={media}
                      isEditing={true}
                      onEdit={handleEditMedia}
                      onDelete={() => handleDeleteMedia(media.id)}
                    />
                  </CardContent>
                </Card>
              </div>
            ))}
          </ResponsiveGridLayout> : <Card className="h-64 flex items-center justify-center">
            <div className="text-center">
              {isEditingName ? (
                <input
                  type="text"
                  value={tempReportName}
                  onChange={(e) => setTempReportName(e.target.value)}
                  className="mb-3 h-8 rounded border px-2 text-sm"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveReportName();
                    if (e.key === 'Escape') handleCancelEditingName();
                  }}
                  autoFocus
                />
              ) : (
                <button type="button" className="mb-3 text-sm font-semibold" onClick={handleStartEditingName}>
                  {displayName}
                </button>
              )}
              <Plus className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-lg font-medium mb-2">Start building your report</p>
              <p className="text-muted-foreground mb-4">Add charts, tables, metrics, text, or media components</p>
              <div className="flex gap-2 justify-center">
                <Button variant="outline" onClick={() => handleAddComponent('chart')}>
                  Add Chart
                </Button>
                <Button variant="outline" onClick={() => handleAddComponent('form-submissions')}>
                  Add Form Submissions
                </Button>
                <Button variant="outline" onClick={() => setIsMediaDialogOpen(true)}>
                  Add Media
                </Button>
              </div>
            </div>
          </Card>}
      </div>

      {/* Properties Pane */}
      <ChartPropertiesPane 
        component={selectedComponent} 
        isOpen={isPropertiesPaneOpen} 
        onClose={handlePropertiesPaneClose} 
        onEdit={handleEditComponent} 
        onDelete={handleDeleteComponent} 
        onRename={handleComponentRename} 
        onApplyFilter={handleApplyFilter} 
        onChangeTheme={handleChangeTheme} 
        onExpandedChange={setIsPropertiesPaneExpanded}
        onUpdateComponent={async (componentId, updates) => {
          try {
            const component = components.find(c => c.id === componentId);
            if (!component) return;
            
            const updatedConfig = { ...component.config, ...updates.config };
            await updateReportComponent(componentId, { config: updatedConfig });
            
            setComponents(prev => prev.map(comp => 
              comp.id === componentId 
                ? { ...comp, config: updatedConfig }
                : comp
            ));
            
            // Update selected component to reflect changes immediately
            if (selectedComponent?.id === componentId) {
              setSelectedComponent({ ...component, config: updatedConfig });
            }
          } catch (error) {
            console.error('Error updating component:', error);
          }
        }} 
        forms={forms}
      />

      {/* Component Configuration Dialog */}
      <ComponentConfigDialog open={isConfigDialogOpen} onOpenChange={setIsConfigDialogOpen} componentType={newComponentType || editingComponent?.type || ''} initialConfig={editingComponent?.config} onSave={handleSaveComponent} />

      {/* Add Media Dialog */}
      <AddMediaDialog
        isOpen={isMediaDialogOpen}
        onClose={() => setIsMediaDialogOpen(false)}
        onAdd={handleAddMedia}
        reportId={reportId}
      />


      {/* Edit Media Dialog */}
      <EditMediaDialog
        isOpen={isEditMediaDialogOpen}
        onClose={() => {
          setIsEditMediaDialogOpen(false);
          setEditingMedia(null);
        }}
        onSave={handleUpdateMedia}
        media={editingMedia}
      />
    </div>
  );
}