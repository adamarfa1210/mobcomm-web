import {
  DashboardClient,
  type DashboardData,
} from '@/components/dashboard/dashboard-client';
import { fetchServerJson } from '@/lib/server-api';

export default async function DashboardUtamaPage() {
  const initialData = await fetchServerJson<DashboardData>(
    '/api/dashboard?range=MONTH'
  );

  return <DashboardClient initialData={initialData} />;
}
