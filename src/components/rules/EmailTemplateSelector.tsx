import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Plus, Mail, Trash2, Settings, Eye } from 'lucide-react';
import { useEmailTemplates, EmailTemplate } from '@/hooks/useEmailTemplates';
import { useParams, useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { EmailPreview } from '@/components/email/EmailPreview';

interface EmailTemplateConfig {
  templateId?: string;
  recipients: {
    type: 'static' | 'form_field' | 'form_creator' | 'custom';
    value: string;
  }[];
  templateData: {
    key: string;
    type: 'static' | 'form_field';
    value: string;
  }[];
  emailTemplate?: EmailTemplate; // Include full template for SMTP config
}

interface EmailTemplateSelectorProps {
  value?: EmailTemplateConfig;
  onChange: (config: EmailTemplateConfig) => void;
  formFields: Array<{ id: string; label: string; type: string }>;
  projectId?: string;
}

export function EmailTemplateSelector({ value, onChange, formFields, projectId: propProjectId }: EmailTemplateSelectorProps) {
  const { projectId: urlProjectId } = useParams();
  const projectId = propProjectId || urlProjectId;
  const navigate = useNavigate();
  const { getTemplatesForProject, getSMTPConfigs } = useEmailTemplates();
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplate | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [smtpConfigs, setSmtpConfigs] = useState<any[]>([]);

  const config = value || {
    recipients: [],
    templateData: []
  };

  useEffect(() => {
    if (projectId) {
      console.log('Loading templates for projectId:', projectId);
      loadTemplates();
      loadSMTPConfigs();
    } else {
      console.log('No projectId available');
    }
  }, [projectId]);

  useEffect(() => {
    if (config.templateId) {
      const template = templates.find(t => t.id === config.templateId);
      setSelectedTemplate(template || null);
      if (template) {
        // Update config to include full template object
        if (!config.emailTemplate || config.emailTemplate.id !== template.id) {
          onChange({
            ...config,
            emailTemplate: template
          });
        }
        // Initialize template data with available variables if empty
        if (config.templateData.length === 0) {
          const initialData = template.template_variables.map(variable => ({
            key: variable,
            type: 'static' as const,
            value: ''
          }));
          onChange({
            ...config,
            emailTemplate: template,
            templateData: initialData
          });
        }
      }
    }
  }, [config.templateId, templates]);

  const loadTemplates = async () => {
    try {
      console.log('Fetching templates for projectId:', projectId);
      const data = await getTemplatesForProject(projectId!);
      console.log('Templates loaded:', data);
      setTemplates(data);
    } catch (error) {
      console.error('Error loading templates:', error);
    }
  };

  const loadSMTPConfigs = async () => {
    try {
      const data = await getSMTPConfigs();
      setSmtpConfigs(data);
    } catch (error) {
      console.error('Error loading SMTP configs:', error);
    }
  };

  const addRecipient = () => {
    onChange({
      ...config,
      recipients: [...config.recipients, { type: 'static', value: '' }]
    });
  };

  const updateRecipient = (index: number, updates: Partial<typeof config.recipients[0]>) => {
    const newRecipients = [...config.recipients];
    newRecipients[index] = { ...newRecipients[index], ...updates };
    onChange({
      ...config,
      recipients: newRecipients
    });
  };

  const removeRecipient = (index: number) => {
    onChange({
      ...config,
      recipients: config.recipients.filter((_, i) => i !== index)
    });
  };

  const updateTemplateData = (index: number, updates: Partial<typeof config.templateData[0]>) => {
    const newData = [...config.templateData];
    newData[index] = { ...newData[index], ...updates };
    onChange({
      ...config,
      templateData: newData
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Label>Email Template</Label>
        <Dialog>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline">
              <Plus className="h-3 w-3 mr-1 text-module-forms" />
              New Template
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create New Template</DialogTitle>
            </DialogHeader>
            <div className="p-4">
              <p className="text-sm text-muted-foreground mb-4">
                Click the button below to navigate to the email templates page where you can create a new template.
              </p>
              <Button 
                onClick={() => {
                  navigate('/email-templates?create=1');
                }}
                className="w-full"
              >
                <Mail className="h-4 w-4 mr-2" />
                Go to Email Templates
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <Select
        value={config.templateId || ''}
        onValueChange={(templateId) => {
          onChange({ ...config, templateId });
          setShowConfig(!!templateId);
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder="Select an email template" />
        </SelectTrigger>
        <SelectContent>
          {templates.map((template) => (
            <SelectItem key={template.id} value={template.id}>
              <div className="flex items-center justify-between w-full">
                <span>{template.name}</span>
                <Badge variant="outline" className="ml-2">
                  {template.template_variables.length} vars
                </Badge>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {selectedTemplate && showConfig && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">Email Configuration</CardTitle>
              <div className="flex items-center gap-2">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button size="sm" variant="outline">
                      <Eye className="h-3 w-3 mr-1 text-module-overview" />
                      Preview
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-4xl">
                    <DialogHeader>
                      <DialogTitle>Email Preview</DialogTitle>
                    </DialogHeader>
                    <EmailPreview
                      subject={selectedTemplate.subject}
                      htmlContent={selectedTemplate.html_content}
                      textContent={selectedTemplate.text_content}
                      templateVariables={config.templateData.map(data => ({
                        name: data.key,
                        value: data.type === 'static' ? data.value : `[${data.key}]`
                      }))}
                      isHtmlMode={true}
                    />
                  </DialogContent>
                </Dialog>
              </div>
            </div>
            {/* SMTP Config Info */}
            {selectedTemplate.custom_params?.smtp_config_id ? (
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Mail className="h-3 w-3 text-module-email" />
                <span>
                  Emails will be sent from:{' '}
                  <strong className="text-foreground">
                    {smtpConfigs.find(c => c.id === selectedTemplate.custom_params?.smtp_config_id)?.from_email || 'Unknown'}
                  </strong>
                  {' '}({smtpConfigs.find(c => c.id === selectedTemplate.custom_params?.smtp_config_id)?.name})
                </span>
              </div>
            ) : (
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <Mail className="h-3 w-3 text-module-email" />
                <span>Using <Badge variant="secondary" className="text-xs ml-1">Default SMTP</Badge> configuration</span>
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Recipients Configuration */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <Label className="text-sm">Recipients</Label>
                <Button size="sm" variant="outline" onClick={addRecipient}>
                  <Plus className="h-3 w-3 mr-1 text-module-forms" />
                  Add Recipient
                </Button>
              </div>
              
              {config.recipients.map((recipient, index) => (
                <div key={index} className="flex items-center gap-2 mb-2">
                  <Select
                    value={recipient.type}
                    onValueChange={(type) => updateRecipient(index, { type: type as any })}
                  >
                    <SelectTrigger className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="static">Static Email</SelectItem>
                      <SelectItem value="form_field">Form Field</SelectItem>
                      <SelectItem value="form_creator">Form Creator</SelectItem>
                      <SelectItem value="custom">Custom</SelectItem>
                    </SelectContent>
                  </Select>
                  
                  {recipient.type === 'form_field' ? (
                    <Select
                      value={recipient.value}
                      onValueChange={(value) => updateRecipient(index, { value })}
                    >
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Select field" />
                      </SelectTrigger>
                      <SelectContent>
                        {formFields
                          .filter(field => field.type === 'email' || field.type === 'text')
                          .map(field => (
                            <SelectItem key={field.id} value={field.id}>
                              {field.label}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      placeholder={
                        recipient.type === 'static' ? 'Enter email address' :
                        recipient.type === 'custom' ? 'Enter custom value' :
                        'Form creator email will be used'
                      }
                      value={recipient.value}
                      onChange={(e) => updateRecipient(index, { value: e.target.value })}
                      disabled={recipient.type === 'form_creator'}
                      className="flex-1"
                    />
                  )}
                  
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => removeRecipient(index)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>

            {/* Template Variables Configuration */}
            {selectedTemplate.template_variables.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-sm">Template Variables</Label>
                  <Badge variant="secondary" className="text-xs">
                    {selectedTemplate.template_variables.length} parameters required
                  </Badge>
                </div>
                <div className="space-y-3 mt-2">
                  {config.templateData.map((data, index) => (
                    <div key={index} className="border rounded-lg p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="min-w-fit font-mono">
                          {data.key}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          This variable will be replaced in the email content
                        </span>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <Select
                          value={data.type}
                          onValueChange={(type) => updateTemplateData(index, { type: type as any })}
                        >
                          <SelectTrigger className="w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="static">Static Value</SelectItem>
                            <SelectItem value="form_field">Form Field</SelectItem>
                          </SelectContent>
                        </Select>
                        
                        {data.type === 'form_field' ? (
                          <Select
                            value={data.value}
                            onValueChange={(value) => updateTemplateData(index, { value })}
                          >
                            <SelectTrigger className="flex-1">
                              <SelectValue placeholder="Select form field" />
                            </SelectTrigger>
                            <SelectContent>
                              {formFields.map(field => (
                                <SelectItem key={field.id} value={field.id}>
                                  <div className="flex items-center justify-between w-full">
                                    <span>{field.label}</span>
                                    <Badge variant="outline" className="ml-2 text-xs">
                                      {field.type}
                                    </Badge>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            placeholder={`Enter value for ${data.key}`}
                            value={data.value}
                            onChange={(e) => updateTemplateData(index, { value: e.target.value })}
                            className="flex-1"
                          />
                        )}
                      </div>
                      
                      {data.type === 'static' && data.value && (
                        <div className="text-xs text-muted-foreground bg-muted p-2 rounded">
                          Preview: <span className="font-mono">{data.value}</span>
                        </div>
                      )}
                      
                      {data.type === 'form_field' && data.value && (
                        <div className="text-xs text-muted-foreground bg-muted p-2 rounded">
                          Will use value from: <span className="font-mono">{formFields.find(f => f.id === data.value)?.label}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}