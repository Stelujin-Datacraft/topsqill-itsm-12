import React, { memo } from 'react';
import { Report } from '@/types/reports';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Calendar, Edit, Trash2, Copy } from 'lucide-react';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { OpenLink } from '@/components/shared/OpenLink';
import { format } from 'date-fns';

interface ReportCardProps {
  report: Report;
  editButtonState: { disabled: boolean; tooltip: string };
  deleteButtonState: { disabled: boolean; tooltip: string };
  loading: boolean;
  onView?: (report: Report) => void;
  onEdit: (report: Report) => void;
  onDelete: (report: Report) => void;
  onCopyId: (id: string, name: string) => void;
}

// Memoized component prevents re-renders when parent list changes but this report data is unchanged
export const ReportCard = memo(function ReportCard({
  report,
  editButtonState,
  deleteButtonState,
  loading,
  onEdit,
  onDelete,
  onCopyId,
}: ReportCardProps) {
  return (
    <Card className="min-w-0 overflow-hidden hover:shadow-md transition-shadow">
      <CardHeader className="space-y-3">
        <div className="min-w-0 space-y-1">
            <CardTitle className="text-lg leading-snug">
              <OpenLink to={`/report-view/${report.id}`} className="break-words">{report.name}</OpenLink>
            </CardTitle>
            {report.description && <CardDescription className="line-clamp-2">{report.description}</CardDescription>}
        </div>
          <div className="flex flex-wrap items-center gap-0.5">
            <Button 
              variant="ghost" 
              size="sm" 
              className="h-8 w-8 p-0"
              onClick={() => onCopyId(report.id, report.name)} 
              title="Copy Report ID"
            >
              <Copy className="icon-md text-module-relationship" />
            </Button>
            <ShareLinkButton 
              assetType="report" 
              assetId={report.id} 
              assetName={report.name}
              className="h-8 w-8 p-0"
            />
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="h-8 w-8 p-0"
                    onClick={() => onEdit(report)} 
                    disabled={editButtonState.disabled}
                  >
                    <Edit className="icon-md text-module-reports" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{editButtonState.disabled ? editButtonState.tooltip : "Edit Report"}</p>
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
                    onClick={() => onDelete(report)} 
                    disabled={deleteButtonState.disabled || loading}
                  >
                    <Trash2 className="icon-md text-module-compliance" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{deleteButtonState.disabled ? deleteButtonState.tooltip : "Delete Report"}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <div className="flex items-center space-x-1">
            <Calendar className="icon-xs text-module-workflows" />
            <span>{format(new Date(report.created_at), 'MMM d, yyyy')}</span>
          </div>
          {report.is_public && <Badge variant="secondary">Public</Badge>}
        </div>
      </CardContent>
    </Card>
  );
});
