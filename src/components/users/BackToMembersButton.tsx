import { PageBackButton } from '@/components/PageBackButton';

interface BackToMembersButtonProps {
  className?: string;
}

export function BackToMembersButton({ className }: BackToMembersButtonProps) {
  return (
    <PageBackButton to="/users" className={className}>
      Back to Access Control
    </PageBackButton>
  );
}
