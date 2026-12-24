import { RouteLoader } from '@/components/RouteLoader';

/** Holds /dashboard while the default-dashboard check sends the user onward. */
export default function DashboardLanding() {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <RouteLoader />
    </div>
  );
}
