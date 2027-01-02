import React from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Share2, Copy, ExternalLink } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface ShareLinkButtonProps {
  assetType: 'workflow' | 'report' | 'form' | 'dashboard' | 'project' | 'solution';
  assetId: string;
  assetName: string;
  variant?: 'ghost' | 'outline' | 'default';
  size?: 'sm' | 'default' | 'icon';
  className?: string;
}

export function ShareLinkButton({ 
  assetType, 
  assetId, 
  assetName,
  variant = 'ghost',
  size = 'sm',
  className,
}: ShareLinkButtonProps) {
  const { toast } = useToast();

  const getViewUrl = () => {
    const baseUrl = window.location.origin;
    switch (assetType) {
      case 'workflow':
        return `${baseUrl}/workflow-view/${assetId}`;
      case 'report':
        return `${baseUrl}/report-view/${assetId}`;
      case 'form':
        return `${baseUrl}/form/${assetId}`;
      case 'dashboard':
        return `${baseUrl}/dashboard-view/${assetId}`;
      case 'project':
        return `${baseUrl}/projects/${assetId}/overview`;
      case 'solution':
        return `${baseUrl}/form-solutions/${assetId}`;
      default:
        return `${baseUrl}/${assetType}/${assetId}`;
    }
  };

  const handleCopyLink = () => {
    const url = getViewUrl();
    navigator.clipboard.writeText(url);
    toast({
      title: "Link copied",
      description: `${assetType.charAt(0).toUpperCase() + assetType.slice(1)} link copied to clipboard`,
    });
  };

  const handleOpenInNewTab = () => {
    const url = getViewUrl();
    window.open(url, '_blank');
  };

  const handleCopyId = () => {
    navigator.clipboard.writeText(assetId);
    toast({
      title: 'ID copied',
      description: `${assetType.charAt(0).toUpperCase() + assetType.slice(1)} ID copied to clipboard`,
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size={size}
          className={className}
          title={`Share ${assetName}`}
          onClick={(event) => event.stopPropagation()}
        >
          <Share2 className="icon-md text-module-relationship" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={handleCopyId}>
          <Copy className="h-4 w-4 mr-2 text-module-reports" />
          Copy ID
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleCopyLink}>
          <Copy className="h-4 w-4 mr-2 text-module-relationship" />
          Copy share URL
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleOpenInNewTab}>
          <ExternalLink className="h-4 w-4 mr-2 text-module-relationship" />
          Open in New Tab
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
