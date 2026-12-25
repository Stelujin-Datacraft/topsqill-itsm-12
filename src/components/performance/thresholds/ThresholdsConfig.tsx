import React, { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { type PerformanceThreshold } from '@/hooks/usePerformanceMonitoring';
import { getSeverityColorClass } from '@/components/performance/utils/severityUtils';
import { useProject } from '@/contexts/ProjectContext';
import { backend as supabase } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { UseMutationResult } from '@tanstack/react-query';
import { Plus, Trash2, Loader2, Settings2, Users } from 'lucide-react';

interface FormFieldOption {
  id: string;
  label: string;
  field_type: string;
}

interface DataSourceLink {
  id: string;
  source_form_id: string;
  source_form_name: string;
}

const PERFORMANCE_ROLES: { value: string; label: string; icon: string }[] = [
  { value: 'senior_management', label: 'Senior Management', icon: '👔' },
  { value: 'project_manager', label: 'Project Manager', icon: '📋' },
  { value: 'discipline_engineer', label: 'Discipline Engineer', icon: '🔧' },
  { value: 'finance_contract', label: 'Finance / Contract', icon: '💰' },
  { value: 'risk_governance', label: 'Risk / Governance', icon: '🛡️' },
];

interface Props {
  perfProjectId?: string;
  thresholds: PerformanceThreshold[];
  loading: boolean;
  createThreshold: UseMutationResult<any, Error, Partial<PerformanceThreshold>, unknown>;
  deleteThreshold: UseMutationResult<void, Error, string, unknown>;
}

export function ThresholdsConfig({ perfProjectId, thresholds, loading, createThreshold, deleteThreshold }: Props) {
  const { currentProject } = useProject();
  const projectId = currentProject?.id;

  const [open, setOpen] = useState(false);
  const [selectedFormId, setSelectedFormId] = useState('');
  const [selectedFormName, setSelectedFormName] = useState('');
  const [selectedDataSourceId, setSelectedDataSourceId] = useState<string | null>(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [formData, setFormData] = useState({
    operator: '>',
    threshold_value: 0,
    severity: 'medium',
    send_email: false,
    form_field_id: '',
    form_field_label: '',
    data_limit: 100,
  });

  // Fetch data sources linked to this performance project
  const { data: dataSources = [] } = useQuery({
    queryKey: ['perf-data-sources-for-thresholds', perfProjectId, projectId],
    queryFn: async () => {
      if (!perfProjectId || !projectId) return [];
      const { data, error } = await supabase
        .from('performance_data_sources')
        .select('id, source_form_id, source_form_name')
        .eq('performance_project_id', perfProjectId)
        .eq('project_id', projectId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as DataSourceLink[];
    },
    enabled: !!perfProjectId && !!projectId,
  });

  // Fetch numeric fields for the selected form
  const { data: formFields = [] } = useQuery({
    queryKey: ['form-fields-for-thresholds', selectedFormId],
    queryFn: async () => {
      if (!selectedFormId) return [];
      const { data, error } = await supabase
        .from('form_fields')
        .select('id, label, field_type')
        .eq('form_id', selectedFormId)
        .in('field_type', ['number', 'slider', 'calculated', 'currency'])
        .order('field_order');
      if (error) throw error;
      return data as FormFieldOption[];
    },
    enabled: !!selectedFormId,
  });

  const getRoleLabel = (roleValue: string) => {
    return PERFORMANCE_ROLES.find(r => r.value === roleValue)?.label || roleValue;
  };

  const getRoleLabels = (roleIds: string[] | undefined) => {
    if (!roleIds || roleIds.length === 0) return [];
    return roleIds.map(id => getRoleLabel(id));
  };

  const toggleRole = (roleValue: string) => {
    setSelectedRoleIds(prev =>
      prev.includes(roleValue) ? prev.filter(id => id !== roleValue) : [...prev, roleValue]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.form_field_id) return;

    await createThreshold.mutateAsync({
      metric_name: `${selectedFormName || 'Form'} → ${formData.form_field_label}`,
      operator: formData.operator,
      threshold_value: formData.threshold_value,
      severity: formData.severity,
      send_email: formData.send_email,
      data_source_id: selectedDataSourceId || undefined,
      form_field_id: formData.form_field_id,
      form_field_label: formData.form_field_label,
      data_limit: formData.data_limit,
      notify_role_ids: formData.send_email ? selectedRoleIds : [],
    });
    setOpen(false);
    resetForm();
  };

  const resetForm = () => {
    setFormData({
      operator: '>', threshold_value: 0, severity: 'medium',
      send_email: false, form_field_id: '', form_field_label: '', data_limit: 100,
    });
    setSelectedFormId('');
    setSelectedFormName('');
    setSelectedDataSourceId(null);
    setSelectedRoleIds([]);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Alert Thresholds</h2>
          <p className="text-sm text-muted-foreground">
            Configure automatic alert triggers for numeric form fields
          </p>
        </div>
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetForm(); }}>
          <DialogTrigger asChild>
            <Button disabled={dataSources.length === 0}>
              <Plus className="mr-2 h-4 w-4" />Add Threshold
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create Alert Threshold</DialogTitle>
              <DialogDescription>
                Select a data source form and numeric field to set up an alert threshold.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Form Selection */}
              <div>
                <Label>Source Form (from Data Sources)</Label>
                <Select
                  value={selectedFormId}
                  onValueChange={v => {
                    const ds = dataSources.find(d => d.source_form_id === v);
                    setSelectedFormId(v);
                    setSelectedFormName(ds?.source_form_name || '');
                    setSelectedDataSourceId(ds?.id || null);
                    setFormData(p => ({ ...p, form_field_id: '', form_field_label: '' }));
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Select a data source form..." /></SelectTrigger>
                  <SelectContent>
                    {dataSources.map(ds => (
                      <SelectItem key={ds.id} value={ds.source_form_id}>
                        {ds.source_form_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {dataSources.length === 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    No data sources configured. Add a data source in the Data Sources tab first.
                  </p>
                )}
              </div>

              {/* Field Selection */}
              {selectedFormId && (
                <div>
                  <Label>Numeric Field</Label>
                  {formFields.length > 0 ? (
                    <Select
                      value={formData.form_field_id}
                      onValueChange={v => {
                        const field = formFields.find(f => f.id === v);
                        setFormData(p => ({
                          ...p,
                          form_field_id: v,
                          form_field_label: field?.label || '',
                        }));
                      }}
                    >
                      <SelectTrigger><SelectValue placeholder="Select field..." /></SelectTrigger>
                      <SelectContent>
                        {formFields.map(f => (
                          <SelectItem key={f.id} value={f.id}>
                            {f.label} <span className="text-muted-foreground ml-1">({f.field_type})</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-1">
                      No numeric fields found in this form.
                    </p>
                  )}
                </div>
              )}

              {/* Operator & Value */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Operator</Label>
                  <Select value={formData.operator} onValueChange={v => setFormData(p => ({ ...p, operator: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value=">">Greater than (&gt;)</SelectItem>
                      <SelectItem value="<">Less than (&lt;)</SelectItem>
                      <SelectItem value=">=">Greater or equal (≥)</SelectItem>
                      <SelectItem value="<=">Less or equal (≤)</SelectItem>
                      <SelectItem value="==">Equals (=)</SelectItem>
                      <SelectItem value="!=">Not equals (≠)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Value</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={formData.threshold_value}
                    onChange={e => setFormData(p => ({ ...p, threshold_value: parseFloat(e.target.value) || 0 }))}
                  />
                </div>
              </div>

              {/* Data Limit */}
              <div>
                <Label>Data Limit</Label>
                <Input
                  type="number"
                  min={10}
                  max={1000}
                  value={formData.data_limit}
                  onChange={e => setFormData(p => ({ ...p, data_limit: parseInt(e.target.value) || 100 }))}
                />
                <p className="text-xs text-muted-foreground mt-1">Max submissions to evaluate (10-1000)</p>
              </div>

              {/* Severity */}
              <div>
                <Label>Severity</Label>
                <Select value={formData.severity} onValueChange={v => setFormData(p => ({ ...p, severity: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="critical">Critical</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Email */}
              <div className="flex items-center justify-between">
                <Label>Send Email Notification</Label>
                <Switch
                  checked={formData.send_email}
                  onCheckedChange={v => {
                    setFormData(p => ({ ...p, send_email: v }));
                    if (!v) setSelectedRoleIds([]);
                  }}
                />
              </div>

              {/* Performance Role Selection */}
              {formData.send_email && (
                <div className="space-y-3 p-3 border border-border rounded-lg bg-muted/30">
                  <div className="flex items-center gap-2">
                    <Users className="icon-md text-module-access" />
                    <Label className="font-medium">Notify Performance Roles</Label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Select which performance roles should receive email notifications. Users assigned to these roles in this project will be notified when the threshold is triggered.
                  </p>
                  <div className="space-y-2">
                    {PERFORMANCE_ROLES.map(role => (
                      <div key={role.value} className="flex items-center gap-2">
                        <Checkbox
                          id={`role-${role.value}`}
                          checked={selectedRoleIds.includes(role.value)}
                          onCheckedChange={() => toggleRole(role.value)}
                        />
                        <Label htmlFor={`role-${role.value}`} className="text-sm cursor-pointer flex items-center gap-1.5">
                          <span>{role.icon}</span>
                          <span>{role.label}</span>
                        </Label>
                      </div>
                    ))}
                  </div>
                  {selectedRoleIds.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {selectedRoleIds.map(rv => (
                        <Badge key={rv} variant="secondary" className="text-xs">{getRoleLabel(rv)}</Badge>
                      ))}
                    </div>
                  )}
                  {selectedRoleIds.length === 0 && (
                    <p className="text-xs text-warning">
                      ⚠ No roles selected — no email notifications will be sent.
                    </p>
                  )}
                </div>
              )}

              <Button
                type="submit"
                className="w-full"
                disabled={createThreshold.isPending || !formData.form_field_id}
              >
                {createThreshold.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Create Threshold
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Thresholds List */}
      <div className="space-y-3">
        {thresholds.map(threshold => (
          <Card key={threshold.id}>
            <CardContent className="py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Settings2 className="icon-lg text-module-overview" />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {threshold.form_field_label || threshold.metric_name} {threshold.operator} {Number(threshold.threshold_value).toLocaleString()}
                  </p>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <Badge className={getSeverityColorClass(threshold.severity)}>{threshold.severity}</Badge>
                    {threshold.send_email && <Badge variant="outline" className="text-xs">📧 Email</Badge>}
                    {threshold.notify_role_ids && threshold.notify_role_ids.length > 0 && (
                      <Badge variant="outline" className="text-xs">
                        <Users className="icon-xs mr-1 text-module-access" />
                        {getRoleLabels(threshold.notify_role_ids).join(', ')}
                      </Badge>
                    )}
                    <Badge className={`text-xs ${activeInactiveBadgeClass(threshold.is_active ? 'active' : 'inactive')}`}>
                      {threshold.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                    {threshold.data_limit && (
                      <Badge variant="outline" className="text-xs">
                        Limit: {threshold.data_limit}
                      </Badge>
                    )}
                  </div>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive"
                onClick={() => deleteThreshold.mutate(threshold.id)}
              >
                <Trash2 className="icon-md text-module-compliance" />
              </Button>
            </CardContent>
          </Card>
        ))}
        {thresholds.length === 0 && !loading && (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-8">
              <p className="text-sm text-muted-foreground">
                No thresholds configured. Add thresholds to trigger automatic alerts when field values exceed limits.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
