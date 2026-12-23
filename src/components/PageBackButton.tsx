import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface PageBackButtonProps {
  to?: string;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}

/** Outline “Back to …” control for page headers. Put it in DashboardLayout/PageContent `back` so it sits last. */
export function PageBackButton({ to, onClick, children, className }: PageBackButtonProps) {
  const navigate = useNavigate();
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(className)}
      onClick={() => {
        if (onClick) onClick();
        else if (to) navigate(to);
        else navigate(-1);
      }}
    >
      <ArrowLeft className="icon-md mr-2" />
      {children}
    </Button>
  );
}
