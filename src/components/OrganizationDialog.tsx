import { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Upload, X, Building2 } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { backend as supabase } from '@/services/api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ENVIRONMENT_PRESETS,
  environmentChoice,
  normalizeEnvironmentName,
} from '@/lib/organizationEnvironment';

interface OrganizationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingOrg?: {
    id: string;
    name: string;
    description: string;
    domain: string;
    admin_email: string;
    logo_url?: string;
    environment_name?: string | null;
  } | null;
  onSubmit: (data: {
    name: string;
    description: string;
    domain: string;
    admin_email: string;
    logo_url?: string;
    environment_name?: string | null;
  }) => void | Promise<void>;
}

export function OrganizationDialog({
  open,
  onOpenChange,
  editingOrg,
  onSubmit,
}: OrganizationDialogProps) {
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    domain: '',
    admin_email: '',
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [environmentChoiceValue, setEnvironmentChoiceValue] = useState<'none' | 'Dev' | 'QA' | 'Prod' | 'custom'>('none');
  const [customEnvironment, setCustomEnvironment] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  const applyEnvironment = (value?: string | null) => {
    const choice = environmentChoice(value);
    setEnvironmentChoiceValue(choice);
    setCustomEnvironment(choice === 'custom' ? (normalizeEnvironmentName(value) || '') : '');
  };
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync form data when editingOrg changes or dialog opens
  useEffect(() => {
    if (open) {
      setFormData({
        name: editingOrg?.name || '',
        description: editingOrg?.description || '',
        domain: editingOrg?.domain || '',
        admin_email: editingOrg?.admin_email || '',
      });
      setLogoPreview(editingOrg?.logo_url || null);
      setLogoFile(null);
      applyEnvironment(editingOrg?.environment_name);
    }
  }, [open, editingOrg]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        toast({
          title: "Invalid file type",
          description: "Please select an image file.",
          variant: "destructive",
        });
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast({
          title: "File too large",
          description: "Please select an image smaller than 5MB.",
          variant: "destructive",
        });
        return;
      }
      setLogoFile(file);
      const reader = new FileReader();
      reader.onload = () => setLogoPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveLogo = () => {
    setLogoFile(null);
    setLogoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const uploadLogo = async (file: File): Promise<string | null> => {
    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
    const filePath = `logos/${fileName}`;

    const { error } = await supabase.storage
      .from('organization-logos')
      .upload(filePath, file);

    if (error) {
      console.error('Error uploading logo:', error);
      toast({
        title: "Upload failed",
        description: "Failed to upload organization logo.",
        variant: "destructive",
      });
      return null;
    }

    const { data: { publicUrl } } = supabase.storage
      .from('organization-logos')
      .getPublicUrl(filePath);

    return publicUrl;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUploading(true);

    try {
      let logo_url = editingOrg?.logo_url;

      if (logoFile) {
        const uploadedUrl = await uploadLogo(logoFile);
        if (uploadedUrl) {
          logo_url = uploadedUrl;
        }
      } else if (!logoPreview && editingOrg?.logo_url) {
        // Logo was removed
        logo_url = undefined;
      }

      const environment_name = environmentChoiceValue === 'custom'
        ? normalizeEnvironmentName(customEnvironment)
        : environmentChoiceValue === 'none'
          ? null
          : environmentChoiceValue;

      await onSubmit({ ...formData, logo_url, environment_name });
    } catch (error) {
      console.error('Error submitting organization:', error);
      toast({
        title: "Error",
        description: "Failed to save organization.",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (newOpen) {
      setFormData({
        name: editingOrg?.name || '',
        description: editingOrg?.description || '',
        domain: editingOrg?.domain || '',
        admin_email: editingOrg?.admin_email || '',
      });
      setLogoPreview(editingOrg?.logo_url || null);
      setLogoFile(null);
      applyEnvironment(editingOrg?.environment_name);
    } else {
      setFormData({ name: '', description: '', domain: '', admin_email: '' });
      setLogoFile(null);
      setLogoPreview(null);
      applyEnvironment(null);
    }
    onOpenChange(newOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{editingOrg ? 'Edit Organization' : 'Create New Organization'}</DialogTitle>
          <DialogDescription>
            {editingOrg 
              ? 'Update the organization details.'
              : 'Create a new organization to manage forms and users.'
            }
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4">
            {/* Logo Upload Section */}
            <div>
              <Label>Organization Logo</Label>
              <div className="mt-2 flex items-center gap-4">
                <div className="relative w-20 h-20 border-2 border-dashed rounded-lg flex items-center justify-center bg-muted/50 overflow-hidden">
                  {logoPreview ? (
                    <>
                      <img 
                        src={logoPreview} 
                        alt="Logo preview" 
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground rounded-full p-1 hover:bg-destructive/90"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </>
                  ) : (
                    <Building2 className="h-8 w-8 text-muted-foreground" />
                  )}
                </div>
                <div className="flex-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileSelect}
                    className="hidden"
                    id="logo-upload"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4 mr-2 text-module-forms" />
                    Upload Logo
                  </Button>
                  <p className="text-xs text-muted-foreground mt-1">
                    PNG, JPG up to 5MB. Shown in the sidebar.
                  </p>
                </div>
              </div>
            </div>

            <div>
              <Label>Environment name</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={environmentChoiceValue === 'none' ? 'default' : 'outline'}
                  onClick={() => setEnvironmentChoiceValue('none')}
                >
                  Not set
                </Button>
                {ENVIRONMENT_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant={environmentChoiceValue === preset ? 'default' : 'outline'}
                    onClick={() => setEnvironmentChoiceValue(preset)}
                  >
                    {preset}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant={environmentChoiceValue === 'custom' ? 'default' : 'outline'}
                  onClick={() => setEnvironmentChoiceValue('custom')}
                >
                  Custom
                </Button>
              </div>
              {environmentChoiceValue === 'custom' ? (
                <Input
                  className="mt-2"
                  value={customEnvironment}
                  maxLength={24}
                  onChange={(e) => setCustomEnvironment(e.target.value)}
                  placeholder="UAT, Staging"
                />
              ) : null}
              <p className="text-xs text-muted-foreground mt-1">
                Dev, QA, Prod, or a custom name. Shown under the organization name.
              </p>
            </div>

            <div>
              <Label htmlFor="name">Organization Name</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Enter organization name"
                required
              />
            </div>
            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Enter organization description"
                rows={3}
              />
            </div>
            <div>
              <Label htmlFor="domain">Domain</Label>
              <Input
                id="domain"
                value={formData.domain}
                placeholder="Organization domain"
                readOnly
                disabled
                className="bg-muted cursor-not-allowed"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Domain cannot be changed
              </p>
            </div>
            <div>
              <Label htmlFor="admin_email">Admin Email</Label>
              <Input
                id="admin_email"
                type="email"
                value={formData.admin_email}
                placeholder="Admin email"
                readOnly
                disabled
                className="bg-muted cursor-not-allowed"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Admin email cannot be changed
              </p>
            </div>
          </div>
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isUploading}>
              {isUploading ? 'Saving...' : editingOrg ? 'Update Organization' : 'Create Organization'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
