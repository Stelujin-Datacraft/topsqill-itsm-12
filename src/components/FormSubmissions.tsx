import { notifyRecordsDeleted } from '@/lib/calculations/runtime';
import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Form } from '@/types/form';
import { backend as supabase } from '@/services/api';
import { Search, Filter, Download, Trash2, Calendar, User, FileText, CheckCircle, XCircle, Clock } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useSubmissionAccessFilter } from '@/hooks/useSubmissionAccessFilter';
import { SubmissionUpdateButton } from './submissions/SubmissionUpdateButton';
import { logFormAuditEvent } from '@/utils/formAuditLogger';
import { OpenLink } from '@/components/shared/OpenLink';

interface FormSubmission {
  id: string;
  formId: string;
  submittedBy: string;
  submittedByEmail: string;
  submittedAt: string;
  submissionData: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  approvalStatus?: string;
  approvedBy?: string;
  approvalTimestamp?: string;
  submissionRefId?: string;
  approvalNotes?: string;
}

interface FormSubmissionsProps {
  form: Form;
}

export function FormSubmissions({
  form
}: FormSubmissionsProps) {
  const navigate = useNavigate();
  const [submissions, setSubmissions] = useState<FormSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<string>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { userProfile } = useAuth();
  const {
    filterSubmissions: applyAccessFilter,
    canEditSubmission,
    canDeleteSubmission,
    loading: accessFilterLoading,
  } = useSubmissionAccessFilter(form, userProfile?.id);

  // Get all fields from all pages
  const getAllFields = () => {
    return form.fields;
  };

  // Load submissions from database
  const loadSubmissions = async () => {
    try {
      setLoading(true);
      
      // First, fetch submissions
      const { data, error } = await supabase
        .from('form_submissions')
        .select(`
          *,
          approver:user_profiles!form_submissions_approved_by_fkey(
            first_name,
            last_name,
            email
          )
        `)
        .eq('form_id', form.id)
        .order('submitted_at', { ascending: false });

      if (error) {
        throw error;
      }

      // Get unique submitter IDs to fetch their profiles
      const submitterIds = [...new Set((data || [])
        .map(s => s.submitted_by)
        .filter(Boolean))] as string[];

      // Fetch submitter profiles
      let submitterProfiles: Record<string, { first_name: string | null; last_name: string | null; email: string }> = {};
      if (submitterIds.length > 0) {
        const { data: profiles } = await supabase
          .from('user_profiles')
          .select('id, first_name, last_name, email')
          .in('id', submitterIds);
        
        if (profiles) {
          submitterProfiles = profiles.reduce((acc, p) => {
            acc[p.id] = { first_name: p.first_name, last_name: p.last_name, email: p.email };
            return acc;
          }, {} as Record<string, { first_name: string | null; last_name: string | null; email: string }>);
        }
      }

      const submissionsData = (data || []).map(submission => {
        const submitter = submission.submitted_by ? submitterProfiles[submission.submitted_by] : null;
        const submitterDisplay = submitter
          ? (submitter.first_name && submitter.last_name 
              ? `${submitter.first_name} ${submitter.last_name}` 
              : submitter.email)
          : 'Anonymous';
        
        return {
          id: submission.id,
          formId: submission.form_id,
          submittedBy: submission.submitted_by || 'Anonymous',
          submittedByEmail: submitterDisplay,
          submittedAt: submission.submitted_at,
          submissionData: submission.submission_data as Record<string, any>,
          ipAddress: submission.ip_address as string | undefined,
          userAgent: submission.user_agent || '',
          approvalStatus: submission.approval_status || 'pending',
          approvedBy: submission.approved_by,
          approvalTimestamp: submission.approval_timestamp,
          submissionRefId: submission.submission_ref_id,
          approvalNotes: submission.approval_notes,
          approverProfile: submission.approver
        };
      });
      setSubmissions(submissionsData);
    } catch (error) {
      toast({
        title: "Error loading submissions",
        description: "Failed to load form submissions.",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSubmissions();
  }, [form.id]);

  // Apply access control filter first, then other filters
  const accessFilteredSubmissions = useMemo(() => {
    return applyAccessFilter(submissions.map(s => ({ 
      ...s, 
      submission_data: s.submissionData 
    }))).map(s => ({
      ...s,
      submissionData: s.submission_data
    }));
  }, [submissions, applyAccessFilter]);

  const filteredSubmissions = accessFilteredSubmissions.filter(submission => {
    const matchesSearch = submission.submittedBy.toLowerCase().includes(searchTerm.toLowerCase()) || Object.values(submission.submissionData).some(value => String(value).toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesApprovalFilter = approvalFilter === 'all' || submission.approvalStatus === approvalFilter;
    return matchesSearch && matchesApprovalFilter;
  });
  const handleDeleteSubmission = async (submissionId: string) => {
    try {
      setDeletingId(submissionId);
      const { data, error } = await supabase.from('form_submissions').delete().eq('id', submissionId);
      if (error) throw error;
      notifyRecordsDeleted(data);
      setSubmissions(prev => prev.filter(sub => sub.id !== submissionId));
      toast({
        title: "Submission deleted",
        description: "The submission has been deleted successfully."
      });
    } catch (error) {
      console.error('Error deleting submission:', error);
      toast({
        title: "Error deleting submission",
        description: "Failed to delete the submission. Please try again.",
        variant: "destructive"
      });
    } finally {
      setDeletingId(null);
    }
  };
  const handleExportData = async () => {
    const allFields = getAllFields();
    
    // Helper to format field value for export
    const formatFieldValueForExport = (field: any, value: any) => {
      // Handle cross-reference fields
      if (field.fieldType === 'cross_reference' && Array.isArray(value)) {
        // Extract submission_ref_ids from cross-reference objects
        const refIds = value
          .map(item => item?.submission_ref_id)
          .filter(Boolean);
        // Return as JSON array string for CSV compatibility
        return JSON.stringify(refIds);
      }
      
      // Handle other field types
      if (typeof value === 'object' && value !== null) {
        return JSON.stringify(value);
      }
      
      return value || '';
    };
    
    // Create CSV data with Submission ID and approval status
    const headers = ['Submission ID', 'Submitted By', 'Submitted At', 'Approval Status', 'Approved By', 'Approval Date', 'Approval Notes', ...allFields.map(field => field.label)];
    const csvData = [
      headers.join(','), 
      ...filteredSubmissions.map(submission => [
        submission.id, 
        submission.submittedBy, 
        new Date(submission.submittedAt).toLocaleString(), 
        submission.approvalStatus || 'pending', 
        submission.approvedBy || '', 
        submission.approvalTimestamp ? new Date(submission.approvalTimestamp).toLocaleString() : '', 
        submission.approvalNotes || '', 
        ...allFields.map(field => formatFieldValueForExport(field, submission.submissionData[field.id]))
      ].join(','))
    ].join('\n');

    // Download CSV
    const blob = new Blob([csvData], {
      type: 'text/csv'
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${form.name}_submissions.csv`;
    a.click();
    window.URL.revokeObjectURL(url);

    // Log the export event
    if (userProfile?.id) {
      await logFormAuditEvent({
        userId: userProfile.id,
        eventType: 'form_exported',
        formId: form.id,
        formName: form.name,
        description: `Exported ${filteredSubmissions.length} submissions to CSV`,
        additionalMetadata: {
          exportFormat: 'csv',
          recordCount: filteredSubmissions.length
        }
      });
    }
  };
  const getFieldValue = (submission: FormSubmission, fieldId: string, field?: any) => {
    const value = submission.submissionData[fieldId];
    const displayValue = value || '-';
    
    // Check if field is configured as hyperlink
    if (field?.customConfig?.isHyperlink && value) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigate(`/submission/${submission.id}`);
          }}
          className="text-primary hover:text-primary/80 hover:underline font-medium cursor-pointer text-left"
        >
          {String(displayValue)}
        </button>
      );
    }
    
    return displayValue;
  };
  const getApprovalBadge = (status: string) => {
    switch (status) {
      case 'approved':
        return <Badge variant="default" className="bg-green-100 text-green-800 border-green-200">
            <CheckCircle className="h-3 w-3 mr-1" />
            Approved
          </Badge>;
      case 'disapproved':
        return <Badge variant="destructive" className="bg-red-100 text-red-800 border-red-200">
            <XCircle className="h-3 w-3 mr-1" />
            Disapproved
          </Badge>;
      default:
        return <Badge variant="secondary" className="bg-yellow-100 text-yellow-800 border-yellow-200">
            <Clock className="h-3 w-3 mr-1" />
            Pending
          </Badge>;
    }
  };
  if (loading || accessFilterLoading) {
    return <div className="flex items-center justify-center py-12">
        <div className="text-muted-foreground">Loading submissions...</div>
      </div>;
  }
  const allFields = getAllFields();
  return <div className="space-y-6 px-[15px] py-[10px]">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Form Submissions</h2>
          <p className="text-muted-foreground">
            Manage and review submissions for "{form.name}"
          </p>
        </div>
        <div className="flex gap-2">
          <SubmissionUpdateButton 
            formId={form.id}
            onUpdateComplete={loadSubmissions}
          />
          <Button onClick={handleExportData} disabled={submissions.length === 0}>
            <Download className="h-4 w-4 mr-2" />
            Export Data
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex gap-4 items-center">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input placeholder="Search submissions..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="pl-10" />
            </div>
            <Select value={approvalFilter} onValueChange={setApprovalFilter}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="Approval Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="disapproved">Disapproved</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Submissions Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Submissions ({filteredSubmissions.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filteredSubmissions.length > 0 ? <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Unique ID</TableHead>
                    <TableHead>Submitted By</TableHead>
                    <TableHead>Date</TableHead>
                    {allFields.slice(0, 3).map(field => <TableHead key={field.id}>{field.label}</TableHead>)}
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSubmissions.map(submission => <TableRow key={submission.id}>
                      <TableCell>
                        <OpenLink to={`/submission/${submission.id}`} className="font-mono text-sm">
                          {submission.submissionRefId || submission.id.slice(0, 8)}
                        </OpenLink>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          {submission.submittedByEmail}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-muted-foreground" />
                          {new Date(submission.submittedAt).toLocaleDateString()}
                        </div>
                      </TableCell>
                      {allFields.slice(0, 3).map(field => <TableCell key={field.id}>
                          {getFieldValue(submission, field.id, field)}
                        </TableCell>)}
                      <TableCell>
                        <div className="flex gap-2">
                          {canDeleteSubmission(submission.submissionData) && (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="ghost" title="Delete submission" disabled={deletingId === submission.id}>
                                <Trash2 className="h-4 w-4 text-module-compliance" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Submission</AlertDialogTitle>
                                <AlertDialogDescription>
                                  Are you sure you want to delete this submission? This action cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction 
                                  onClick={() => handleDeleteSubmission(submission.id)}
                                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                >
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>)}
                </TableBody>
              </Table>
            </div> : <div className="text-center py-12 text-muted-foreground">
              <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No submissions found</p>
              <p className="text-sm">Submissions will appear here once users submit the form</p>
            </div>}
        </CardContent>
      </Card>
    </div>;
}