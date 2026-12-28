import DashboardLayout from '@/components/DashboardLayout';
import { DesktopOnlyNotice } from '@/components/DesktopOnlyNotice';
import { QueryBuilder } from '@/components/query/QueryBuilder';

export default function QueryPage() {
  return (
    <DashboardLayout title="Query Builder" description="Execute SQL queries and explore your data">
      <DesktopOnlyNotice
        toolName="Query Builder"
        description="Writing SQL and viewing wide result tables needs a larger screen. Please use a tablet or desktop."
      >
        <QueryBuilder />
      </DesktopOnlyNotice>
    </DashboardLayout>
  );
}
