import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export function OpenLink({
  to,
  children,
  className,
}: {
  to: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn('text-primary hover:underline font-medium', className)}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </Link>
  );
}
