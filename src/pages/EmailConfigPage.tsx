import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import { Trash2, Plus, Mail, Server, TestTube, ChevronDown, BarChart2, CheckCircle, XCircle } from 'lucide-react';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import DashboardLayout from '@/components/DashboardLayout';
import { TestEmailDialog } from '@/components/email/TestEmailDialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface SMTPConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  password: string;
  from_email: string;
  from_name: string;
  use_tls: boolean;
  is_default: boolean;
  is_active: boolean;
}

export default function EmailConfigPage() {
  const { userProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const [configs, setConfigs] = useState<SMTPConfig[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [editingConfig, setEditingConfig] = useState<SMTPConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingConfig, setTestingConfig] = useState<string | null>(null);
  const [testDialogOpen, setTestDialogOpen] = useState(false);
  const [configToTest, setConfigToTest] = useState<SMTPConfig | null>(null);

  const loadConfigs = async () => {
    if (!userProfile?.organization_id) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('smtp_configs')
        .select('*')
        .eq('organization_id', userProfile.organization_id)
        .order('is_default', { ascending: false });

      if (error) throw error;
      setConfigs(data || []);
    } catch (error) {
      console.error('Error loading SMTP configs:', error);
      toast({
        title: "Error",
        description: "Failed to load SMTP configurations",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfigs();
  }, [userProfile?.organization_id]);

  useEffect(() => {
    if (searchParams.get('create') === '1') setIsCreating(true);
  }, [searchParams]);

  const createNewConfig = (): SMTPConfig => ({
    id: '',
    name: '',
    host: '',
    port: 587,
    username: '',
    password: '',
    from_email: '',
    from_name: '',
    use_tls: true,
    is_default: false,
    is_active: true,
  });

  const saveConfig = async (config: SMTPConfig) => {
    if (!userProfile?.organization_id) return;

    try {
      setLoading(true);
      
      // If setting as default, unset other defaults first
      if (config.is_default) {
        await supabase
          .from('smtp_configs')
          .update({ is_default: false })
          .eq('organization_id', userProfile.organization_id)
          .eq('is_default', true);
      }

      if (config.id) {
        const { id: _id, ...updateData } = config;
        const { error } = await supabase
          .from('smtp_configs')
          .update({ ...updateData, organization_id: userProfile.organization_id, created_by: userProfile.id })
          .eq('id', config.id);
        if (error) throw error;
      } else {
        const { id: _id, ...insertData } = config;
        const { error } = await supabase
          .from('smtp_configs')
          .insert([{ ...insertData, organization_id: userProfile.organization_id, created_by: userProfile.id }]);
        if (error) throw error;
      }

      toast({
        title: "Success",
        description: `SMTP configuration ${config.id ? 'updated' : 'created'} successfully`,
      });

      await loadConfigs();
      setEditingConfig(null);
      setIsCreating(false);
    } catch (error: any) {
      console.error('Error saving SMTP config:', error);
      toast({
        title: "Error",
        description: `Failed to save SMTP configuration: ${error.message}`,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const deleteConfig = async (configId: string) => {
    try {
      const { error } = await supabase
        .from('smtp_configs')
        .delete()
        .eq('id', configId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "SMTP configuration deleted successfully",
      });

      await loadConfigs();
    } catch (error: any) {
      console.error('Error deleting SMTP config:', error);
      toast({
        title: "Error",
        description: `Failed to delete SMTP configuration: ${error.message}`,
        variant: "destructive",
      });
    }
  };

  const openTestDialog = (config: SMTPConfig) => {
    setConfigToTest(config);
    setTestDialogOpen(true);
  };

  const testConfig = async (testEmail: string) => {
    if (!configToTest) return;
    
    setTestingConfig(configToTest.id);
    
    try {
      const { data, error } = await supabase.functions.invoke('test-smtp-connection', {
        body: { 
          configId: configToTest.id,
          testEmail: testEmail
        }
      });

      if (error) throw error;

      if (data?.success) {
        toast({
          title: "Test Email Sent",
          description: `Test email sent successfully to ${testEmail}`,
        });
      } else {
        throw new Error(data?.message || 'Test failed');
      }
    } catch (error: any) {
      console.error('Error testing SMTP config:', error);
      toast({
        title: "Test Failed",
        description: error.message || 'Failed to send test email',
        variant: "destructive",
      });
    } finally {
      setTestingConfig(null);
      setConfigToTest(null);
    }
  };

  if (loading) {
    return (
      <DashboardLayout title="Email Configuration" description="Configure SMTP settings for outgoing mail">
        <div className="flex items-center justify-center p-8">
          <div className="text-muted-foreground">Loading...</div>
        </div>
      </DashboardLayout>
    );
  }

  // Stats for dropdown
  const totalConfigs = configs.length;
  const activeConfigs = configs.filter(c => c.is_active).length;
  const inactiveConfigs = configs.filter(c => !c.is_active).length;
  const defaultConfigs = configs.filter(c => c.is_default).length;

  return (
    <DashboardLayout 
      title="Email Configuration"
      description="Configure SMTP settings for outgoing mail"
      actions={
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <BarChart2 className="icon-md mr-2 text-module-reports" />
                Data Analytics
                <ChevronDown className="icon-md ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 bg-background border border-border shadow-lg z-50">
              <div className="px-3 py-2 border-b border-border">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">SMTP Statistics</p>
              </div>
              <div className="p-2 space-y-1">
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Server className="icon-md text-muted-foreground" />
                    <span className="text-sm">Total Configs</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold">{totalConfigs}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <CheckCircle className="icon-md text-module-knowledge" />
                    <span className="text-sm">Active</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold bg-primary/10 text-primary">{activeConfigs}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <XCircle className="icon-md text-muted-foreground" />
                    <span className="text-sm">Inactive</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold">{inactiveConfigs}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Mail className="icon-md text-module-email" />
                    <span className="text-sm">Default</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold bg-primary/10 text-primary">{defaultConfigs}</Badge>
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" onClick={() => window.location.href = '/email-templates'}>
            <Mail className="icon-md mr-2 text-module-email" />
            Templates
          </Button>
          <Button onClick={() => setIsCreating(true)}>
            <Plus className="icon-md mr-2" />
            Add SMTP Config
          </Button>
        </div>
      }
    >
      <div className="space-y-6 w-full">

        {/* Existing Configurations */}
        {configs.length === 0 && !isCreating && !editingConfig ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Server className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
              <h3 className="text-lg font-semibold">No SMTP servers configured</h3>
              <p className="mt-1 text-sm text-muted-foreground">Add an SMTP server from the header so the organisation can send email.</p>
            </CardContent>
          </Card>
        ) : (
        <div className="grid grid-cols-1 gap-4 w-full">
          {configs.map((config) => (
            <Card key={config.id}>
              <CardHeader>
                <div className="flex justify-between items-start">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      {config.name}
                      {config.is_default && (
                        <Badge variant="default">Default</Badge>
                      )}
                      <Badge className={activeInactiveBadgeClass(config.is_active ? 'active' : 'inactive')}>
                        {config.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </CardTitle>
                    <CardDescription>
                      {config.host}:{config.port} • {config.from_email}
                    </CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openTestDialog(config)}
                      disabled={testingConfig === config.id}
                    >
                      <TestTube className="icon-md mr-1" />
                      {testingConfig === config.id ? 'Testing...' : 'Test'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingConfig(config)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (config.is_default) {
                          const confirmDelete = window.confirm(
                            '⚠️ This is a default SMTP configuration. Deleting it may affect email templates using it.\n\nAre you sure you want to delete this default configuration?'
                          );
                          if (!confirmDelete) return;
                        }
                        deleteConfig(config.id);
                      }}
                    >
                      <Trash2 className="icon-md text-module-compliance" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
        )}

        {/* Create/Edit Form */}
        {(isCreating || editingConfig) && (
          <Card>
            <CardHeader>
              <CardTitle>
                {editingConfig ? 'Edit SMTP Configuration' : 'Create SMTP Configuration'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <SMTPConfigForm
                config={editingConfig || createNewConfig()}
                onSave={saveConfig}
                onCancel={() => {
                  setEditingConfig(null);
                  setIsCreating(false);
                }}
              />
            </CardContent>
          </Card>
        )}

        {/* Test Email Dialog */}
        <TestEmailDialog
          open={testDialogOpen}
          onOpenChange={setTestDialogOpen}
          onConfirm={testConfig}
          configName={configToTest?.name || ''}
          defaultEmail={userProfile?.email || ''}
        />
      </div>
    </DashboardLayout>
  );
}

interface SMTPConfigFormProps {
  config: SMTPConfig;
  onSave: (config: SMTPConfig) => void;
  onCancel: () => void;
}

function SMTPConfigForm({ config, onSave, onCancel }: SMTPConfigFormProps) {
  const [formData, setFormData] = useState<SMTPConfig>(config);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="name">Configuration Name</Label>
          <Input
            id="name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="e.g., Gmail SMTP"
            required
          />
        </div>
        <div>
          <Label htmlFor="host">SMTP Host</Label>
          <Input
            id="host"
            value={formData.host}
            onChange={(e) => setFormData({ ...formData, host: e.target.value })}
            placeholder="e.g., smtp.gmail.com"
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="port">Port</Label>
          <Input
            id="port"
            type="number"
            value={formData.port}
            onChange={(e) => setFormData({ ...formData, port: parseInt(e.target.value) || 587 })}
            placeholder="587"
            required
          />
        </div>
        <div>
          <Label htmlFor="username">Username</Label>
          <Input
            id="username"
            value={formData.username}
            onChange={(e) => setFormData({ ...formData, username: e.target.value })}
            placeholder="your-email@domain.com"
            required
          />
        </div>
      </div>

      <div>
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          value={formData.password}
          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
          placeholder="Your app password"
          required
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="from_email">From Email</Label>
          <Input
            id="from_email"
            type="email"
            value={formData.from_email}
            onChange={(e) => setFormData({ ...formData, from_email: e.target.value })}
            placeholder="noreply@yourdomain.com"
            required
          />
        </div>
        <div>
          <Label htmlFor="from_name">From Name</Label>
          <Input
            id="from_name"
            value={formData.from_name}
            onChange={(e) => setFormData({ ...formData, from_name: e.target.value })}
            placeholder="Your Company Name"
            required
          />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2">
            <Switch
              checked={formData.use_tls}
              onCheckedChange={(checked) => setFormData({ ...formData, use_tls: checked })}
            />
            <Label>Use TLS</Label>
          </div>
          <div className="flex items-center space-x-2">
            <Switch
              checked={formData.is_default}
              onCheckedChange={(checked) => setFormData({ ...formData, is_default: checked })}
            />
            <Label>Set as Default</Label>
          </div>
          <div className="flex items-center space-x-2">
            <Switch
              checked={formData.is_active}
              onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
            />
            <Label>Active</Label>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit">
          Save Configuration
        </Button>
      </div>
    </form>
  );
}
