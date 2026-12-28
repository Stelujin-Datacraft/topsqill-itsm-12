import React from 'react';
import { ReportMedia } from '@/types/dashboard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Trash2, Edit, ExternalLink, Image, Video, FileText, Link2 } from 'lucide-react';

interface MediaComponentProps {
  media: ReportMedia;
  onEdit?: (media: ReportMedia) => void;
  onDelete?: (mediaId: string) => void;
  isEditing?: boolean;
}

export function MediaComponent({ media, onEdit, onDelete, isEditing = false }: MediaComponentProps) {
  const renderContent = () => {
    switch (media.media_type) {
      case 'image':
        return <ImageMedia media={media} />;
      case 'video':
        return <VideoMedia media={media} />;
      case 'link':
        return <LinkMedia media={media} />;
      case 'document':
        return <DocumentMedia media={media} />;
      default:
        return <div className="text-muted-foreground">Unknown media type</div>;
    }
  };

  const getIcon = () => {
    switch (media.media_type) {
      case 'image': return <Image className="icon-md" />;
      case 'video': return <Video className="icon-md" />;
      case 'link': return <Link2 className="icon-md text-module-relationship" />;
      case 'document': return <FileText className="icon-md" />;
      default: return null;
    }
  };

  return (
    <Card className="h-full overflow-hidden">
      {(media.title || isEditing) && (
        <CardHeader className="py-2 px-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {getIcon()}
              <CardTitle className="text-sm font-medium truncate">
                {media.title || `${media.media_type} media`}
              </CardTitle>
            </div>
            {isEditing && (
              <div className="flex gap-1">
                {onEdit && (
                  <Button variant="ghost" size="sm" onClick={() => onEdit(media)}>
                    <Edit className="icon-xs text-module-reports" />
                  </Button>
                )}
                {onDelete && (
                  <Button variant="ghost" size="sm" onClick={() => onDelete(media.id)}>
                    <Trash2 className="icon-xs text-module-compliance" />
                  </Button>
                )}
              </div>
            )}
          </div>
        </CardHeader>
      )}
      <CardContent className={media.title || isEditing ? "p-2" : "p-0"}>
        {renderContent()}
      </CardContent>
    </Card>
  );
}

function ImageMedia({ media }: { media: ReportMedia }) {
  const src = media.url || media.file_path;
  const customWidth = media.metadata?.width;
  const customHeight = media.metadata?.height;
  
  if (!src) {
    return (
      <div className="h-full w-full bg-muted flex items-center justify-center min-h-[100px]">
        <Image className="size-8 text-muted-foreground" />
      </div>
    );
  }

  const imageStyle: React.CSSProperties = {
    maxWidth: '100%',
    objectFit: 'contain',
    ...(customWidth && { width: customWidth }),
    ...(customHeight && { height: customHeight }),
  };

  return (
    <div className="relative group h-full w-full flex items-center justify-center bg-muted/30">
      <img 
        src={src} 
        alt={media.title || 'Image'} 
        className="rounded"
        style={imageStyle}
        loading="lazy"
      />
      {media.description && (
        <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white p-2 text-xs opacity-0 group-hover:opacity-100 transition-opacity">
          {media.description}
        </div>
      )}
    </div>
  );
}

function VideoMedia({ media }: { media: ReportMedia }) {
  const url = media.url || '';
  const customWidth = media.metadata?.width;
  const customHeight = media.metadata?.height;
  
  // Check if it's a YouTube or Vimeo URL
  const youtubeMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]+)/);
  const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);

  const iframeStyle: React.CSSProperties = {
    minHeight: '200px',
    ...(customWidth && { width: customWidth }),
    ...(customHeight && { height: customHeight }),
  };

  const videoStyle: React.CSSProperties = {
    maxWidth: '100%',
    ...(customWidth && { width: customWidth }),
    ...(customHeight && { height: customHeight }),
  };

  if (youtubeMatch) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <iframe
          src={`https://www.youtube.com/embed/${youtubeMatch[1]}`}
          className={`rounded ${!customWidth && !customHeight ? 'w-full h-full' : ''}`}
          style={iframeStyle}
          allowFullScreen
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        />
      </div>
    );
  }

  if (vimeoMatch) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <iframe
          src={`https://player.vimeo.com/video/${vimeoMatch[1]}`}
          className={`rounded ${!customWidth && !customHeight ? 'w-full h-full' : ''}`}
          style={iframeStyle}
          allowFullScreen
          allow="autoplay; fullscreen; picture-in-picture"
        />
      </div>
    );
  }

  // Direct video file
  if (url) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-muted/30">
        <video 
          src={url} 
          controls 
          className="rounded"
          style={videoStyle}
          poster={media.thumbnail_url}
        >
          Your browser does not support the video tag.
        </video>
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-muted flex items-center justify-center min-h-[100px]">
      <Video className="size-8 text-muted-foreground" />
    </div>
  );
}

function LinkMedia({ media }: { media: ReportMedia }) {
  const url = media.url || '';
  const metadata = media.metadata || {};

  return (
    <a 
      href={url} 
      target="_blank" 
      rel="noopener noreferrer"
      className="block p-4 bg-muted/50 rounded hover:bg-muted transition-colors"
    >
      <div className="flex items-start gap-3">
        {media.thumbnail_url ? (
          <img 
            src={media.thumbnail_url} 
            alt="" 
            className="w-16 h-16 object-cover rounded shrink-0"
          />
        ) : (
          <div className="w-16 h-16 bg-primary/10 rounded flex items-center justify-center shrink-0">
            <ExternalLink className="icon-xl text-module-relationship" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-sm truncate">{media.title || url}</h4>
          {media.description && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
              {media.description}
            </p>
          )}
          <p className="text-xs text-primary mt-1 truncate">{url}</p>
        </div>
      </div>
    </a>
  );
}

function DocumentMedia({ media }: { media: ReportMedia }) {
  const url = media.url || media.file_path || '';
  const fileName = media.title || url.split('/').pop() || 'Document';
  const isPdf = url.toLowerCase().endsWith('.pdf');

  // For PDFs, show embedded preview
  if (isPdf && url) {
    return (
      <div className="h-full w-full flex flex-col">
        <div className="flex items-center justify-between p-2 bg-muted/50 rounded-t">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="icon-md text-module-forms shrink-0" />
            <span className="text-sm font-medium truncate">{fileName}</span>
          </div>
          <a
            href={url}
            download={fileName}
            className="shrink-0 p-1.5 rounded bg-primary/10 hover:bg-primary/20 transition-colors no-drag"
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink className="h-3.5 w-3.5 text-module-relationship" />
          </a>
        </div>
        <iframe
          src={url}
          className="flex-1 w-full rounded-b border-0 min-h-[200px]"
          title={fileName}
        />
      </div>
    );
  }

  // For other documents, show card with download link
  return (
    <div className="block p-4 bg-muted/50 rounded hover:bg-muted transition-colors h-full">
      <div className="flex items-center gap-3 h-full">
        <div className="w-12 h-12 bg-primary/10 rounded flex items-center justify-center shrink-0">
          <FileText className="icon-xl text-module-forms" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-sm truncate">{fileName}</h4>
          {media.description && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
              {media.description}
            </p>
          )}
        </div>
        {url && (
          <a
            href={url}
            download={fileName}
            className="shrink-0 p-2 rounded bg-primary/10 hover:bg-primary/20 transition-colors no-drag"
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink className="icon-md text-module-relationship" />
          </a>
        )}
      </div>
    </div>
  );
}
