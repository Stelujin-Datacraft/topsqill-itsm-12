import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, FileText, BarChart3, CalendarClock, AlertTriangle, LayoutTemplate, Trash2, Eye, Edit } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { TiptapEditor } from '@/components/ui/tiptap-editor';
import { Select as SelectUI, SelectContent as SelectContentUI, SelectItem as SelectItemUI, SelectTrigger as SelectTriggerUI, SelectValue as SelectValueUI } from '@/components/ui/select';
import { usePolicies } from '@/hooks/usePolicies';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { POLICY_CATEGORIES, POLICY_STATUSES, POLICY_PRIORITIES } from '@/types/policy';
import { PolicyDashboard } from '@/components/policies/PolicyDashboard';
import type { PolicyTemplate } from '@/types/policy';
import { format, isPast } from 'date-fns';
import { OpenLink } from '@/components/shared/OpenLink';

const Policies = () => {
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const { userProfile } = useAuth();
  const { policies, isLoading, templates, templatesLoading, deleteTemplate, updateTemplate } = usePolicies();
  const isAdmin = userProfile?.role === 'admin';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState('list');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [viewTemplate, setViewTemplate] = useState<PolicyTemplate | null>(null);
  const [editTemplate, setEditTemplate] = useState<PolicyTemplate | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editContentHtml, setEditContentHtml] = useState('');

  const filtered = useMemo(() => {
    return policies.filter(p => {
      const matchSearch = !search || p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.description?.toLowerCase().includes(search.toLowerCase()) ||
        p.policy_number?.toLowerCase().includes(search.toLowerCase());
      const matchStatus = statusFilter === 'all' || p.status === statusFilter;
      const matchCategory = categoryFilter === 'all' || p.category === categoryFilter;
      const matchPriority = priorityFilter === 'all' || (p.priority || 'medium') === priorityFilter;
      return matchSearch && matchStatus && matchCategory && matchPriority;
    });
  }, [policies, search, statusFilter, categoryFilter, priorityFilter]);

  const getStatusBadge = (status: string) => {
    const s = POLICY_STATUSES.find(st => st.value === status);
    return <Badge className={s?.color || ''}>{s?.label || status}</Badge>;
  };

  const getPriorityBadge = (priority: string) => {
    const p = POLICY_PRIORITIES.find(pr => pr.value === priority);
    return <Badge className={p?.color || ''} variant="outline">{p?.label || priority}</Badge>;
  };

  if (!currentProject) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center space-y-2">
          <FileText className="h-12 w-12 text-muted-foreground mx-auto" />
          <h3 className="text-lg font-medium">No Project Selected</h3>
          <p className="text-sm text-muted-foreground">Select a project to manage policies.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Policies</h1>
          <p className="text-sm text-muted-foreground">Manage organizational policies, compliance, and governance</p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => navigate('/policies/create-template')} className="gap-2">
              <LayoutTemplate className="icon-md" />
              Create Template
            </Button>
            <Button onClick={() => navigate('/policies/create')} className="gap-2">
              <Plus className="icon-md" />
              Create Policy
            </Button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="list" className="gap-2">
            <FileText className="icon-md" />
            All Policies
          </TabsTrigger>
          <TabsTrigger value="templates" className="gap-2">
            <LayoutTemplate className="icon-md" />
            Templates
          </TabsTrigger>
          <TabsTrigger value="dashboard" className="gap-2">
            <BarChart3 className="icon-md" />
            Dashboard
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[280px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by name, description, or policy number..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {POLICY_STATUSES.map(s => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {POLICY_CATEGORIES.map(c => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={priorityFilter} onValueChange={setPriorityFilter}>
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Priorities</SelectItem>
                {POLICY_PRIORITIES.map(p => (
                  <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Policy List */}
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <Card key={i} className="animate-pulse">
                  <CardContent className="p-4 h-20" />
                </Card>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <FileText className="h-12 w-12 text-muted-foreground mb-3" />
                <h3 className="text-lg font-medium">No policies found</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {policies.length === 0 ? 'Create your first policy to get started.' : 'Try adjusting your filters.'}
                </p>
                {policies.length === 0 && (
                  <Button onClick={() => navigate('/policies/create')} className="mt-4 gap-2">
                    <Plus className="icon-md" />
                    Create Policy
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {filtered.map(policy => {
                const isOverdueReview = policy.next_review_date && isPast(new Date(policy.next_review_date));
                return (
                  <Card
                    key={policy.id}
                    className={`cursor-pointer hover:border-primary/50 transition-colors ${isOverdueReview ? 'border-destructive/30' : ''}`}
                    onClick={() => navigate(`/policy/${policy.id}`)}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {policy.policy_number && (
                              <span className="text-xs font-mono text-muted-foreground">{policy.policy_number}</span>
                            )}
                            <h3 className="truncate font-medium">
                              <OpenLink to={`/policy/${policy.id}`}>{policy.name}</OpenLink>
                            </h3>
                            {getStatusBadge(policy.status)}
                            <Badge variant="outline">{policy.category}</Badge>
                            {getPriorityBadge(policy.priority || 'medium')}
                            {policy.department && (
                              <Badge variant="secondary">{policy.department}</Badge>
                            )}
                            {isOverdueReview && (
                              <Badge variant="destructive" className="gap-1 text-xs">
                                <CalendarClock className="icon-xs" />
                                Review Overdue
                              </Badge>
                            )}
                            {policy.acknowledgment_required && (
                              <Badge variant="outline" className="text-xs border-blue-300 text-info dark:text-blue-300">
                                ACK Required
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground line-clamp-1">
                            {policy.description || 'No description'}
                          </p>
                        </div>
                        <div className="text-right text-xs text-muted-foreground ml-4 shrink-0 space-y-0.5">
                          <div>v{policy.current_version}</div>
                          <div>{format(new Date(policy.updated_at), 'MMM d, yyyy')}</div>
                          {policy.compliance_standard && (
                            <div className="text-primary">{policy.compliance_standard}</div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="templates" className="space-y-4">
          {templatesLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <Card key={i} className="animate-pulse">
                  <CardContent className="p-4 h-16" />
                </Card>
              ))}
            </div>
          ) : templates.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <LayoutTemplate className="h-12 w-12 text-muted-foreground mb-3" />
                <h3 className="text-lg font-medium">No templates yet</h3>
                <p className="text-sm text-muted-foreground mt-1">Create your first policy template.</p>
                <Button onClick={() => navigate('/policies/create-template')} className="mt-4 gap-2">
                  <Plus className="icon-md" /> Create Template
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {templates.map(t => (
                <Card key={t.id} className="hover:border-primary/30 transition-colors">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <h3 className="font-medium text-foreground">{t.name}</h3>
                        <Badge variant="outline">{t.category}</Badge>
                        {t.is_system_template && <Badge variant="secondary" className="text-xs">System</Badge>}
                      </div>
                      {t.description && (
                        <p className="text-sm text-muted-foreground line-clamp-1">{t.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 ml-4">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => setViewTemplate(t)}
                        title="View"
                      >
                        <Eye className="icon-md" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => {
                          setEditTemplate(t);
                          setEditName(t.name);
                          setEditDescription(t.description || '');
                          setEditCategory(t.category);
                          setEditContentHtml(t.content_structure?.html || '');
                        }}
                        disabled={t.is_system_template}
                        title="Edit"
                      >
                        <Edit className="icon-md" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        onClick={() => setDeleteConfirmId(t.id)}
                        disabled={t.is_system_template}
                        title="Delete"
                      >
                        <Trash2 className="icon-md" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="dashboard">
          <PolicyDashboard policies={policies} />
        </TabsContent>
      </Tabs>

      {/* Delete template confirmation */}
      <AlertDialog open={!!deleteConfirmId} onOpenChange={open => !open && setDeleteConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Template</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this template? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteConfirmId) {
                  deleteTemplate.mutate(deleteConfirmId);
                  setDeleteConfirmId(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* View Template Dialog */}
      <Dialog open={!!viewTemplate} onOpenChange={open => !open && setViewTemplate(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {viewTemplate?.name}
              <Badge variant="outline">{viewTemplate?.category}</Badge>
            </DialogTitle>
          </DialogHeader>
          {viewTemplate?.description && (
            <p className="text-sm text-muted-foreground">{viewTemplate.description}</p>
          )}
          <ScrollArea className="max-h-[400px] border rounded-md p-4">
            {viewTemplate?.content_structure?.html ? (
              <div
                className="prose prose-sm dark:prose-invert max-w-none"
                dangerouslySetInnerHTML={{ __html: viewTemplate.content_structure.html }}
              />
            ) : (
              <p className="text-sm text-muted-foreground text-center py-6">No content in this template.</p>
            )}
          </ScrollArea>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewTemplate(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Template Dialog */}
      <Dialog open={!!editTemplate} onOpenChange={open => !open && setEditTemplate(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Template</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Template Name *</Label>
              <Input value={editName} onChange={e => setEditName(e.target.value)} />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea value={editDescription} onChange={e => setEditDescription(e.target.value)} rows={2} />
            </div>
            <div>
              <Label>Category</Label>
              <Select value={editCategory} onValueChange={setEditCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POLICY_CATEGORIES.map(c => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Content</Label>
              <TiptapEditor
                content={editContentHtml}
                onChange={setEditContentHtml}
                placeholder="Template content..."
                className="min-h-[200px] mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTemplate(null)}>Cancel</Button>
            <Button
              disabled={!editName.trim() || updateTemplate.isPending}
              onClick={() => {
                if (editTemplate) {
                  updateTemplate.mutate({
                    id: editTemplate.id,
                    name: editName,
                    description: editDescription || undefined,
                    category: editCategory,
                    content_structure: editContentHtml ? { html: editContentHtml } : {},
                  } as any);
                  setEditTemplate(null);
                }
              }}
            >
              {updateTemplate.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
};

export default Policies;
