import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { Clock, History } from 'lucide-react';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { format, formatDistanceToNow } from 'date-fns';

interface HistoryEntry {
  id: string;
  event_type: string;
  description?: string;
  old_value?: any;
  new_value?: any;
  performed_at: string;
  asset_name?: string;
  asset_tag?: string;
}

export function AssetHistoryView() {
  const { userProfile } = useAuth();
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!userProfile?.organization_id) return;
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from('asset_history')
          .select(`
            *,
            it_assets!inner(display_name, asset_tag, organization_id)
          `)
          .order('performed_at', { ascending: false })
          .limit(200);

        if (error) throw error;

        const entries: HistoryEntry[] = ((data as any[]) || [])
          .filter(d => d.it_assets?.organization_id === userProfile.organization_id)
          .map(d => ({
            ...d,
            asset_name: d.it_assets?.display_name,
            asset_tag: d.it_assets?.asset_tag,
          }));

        setHistory(entries);
      } catch (e) {
        console.error('Error loading history:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [userProfile?.organization_id]);

  const filtered = history.filter(h =>
    !search ||
    h.event_type.toLowerCase().includes(search.toLowerCase()) ||
    h.description?.toLowerCase().includes(search.toLowerCase()) ||
    h.asset_name?.toLowerCase().includes(search.toLowerCase())
  );

  const getEventColor = (type: string) => {
    if (type.includes('create') || type.includes('register')) return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
    if (type.includes('delete') || type.includes('dispose')) return 'bg-destructive/10 text-destructive dark:bg-red-900 dark:text-red-200';
    if (type.includes('update') || type.includes('report')) return 'bg-info/10 text-info dark:bg-blue-900 dark:text-blue-200';
    return 'bg-muted text-muted-foreground';
  };

  return (
    <div className="space-y-4 mt-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <History className="icon-lg text-module-reports" />
            Asset Activity Log
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4">
            <PageToolbar right={<PageSearch value={search} onChange={setSearch} placeholder="Search history" />} />
          </div>

          {loading ? (
            <p className="text-center py-8 text-muted-foreground">Loading history...</p>
          ) : filtered.length === 0 ? (
            <p className="text-center py-8 text-muted-foreground">No activity history yet.</p>
          ) : (
            <div className="space-y-3">
              {filtered.map(entry => (
                <div key={entry.id} className="flex items-start gap-3 p-3 border rounded-lg hover:bg-muted/50 transition-colors">
                  <Clock className="icon-md mt-1 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className={`text-xs ${getEventColor(entry.event_type)}`}>{entry.event_type}</Badge>
                      {entry.asset_name && (
                        <span className="text-sm font-medium">{entry.asset_name}</span>
                      )}
                      {entry.asset_tag && (
                        <span className="text-xs font-mono text-muted-foreground">{entry.asset_tag}</span>
                      )}
                    </div>
                    {entry.description && <p className="text-sm text-muted-foreground mt-1">{entry.description}</p>}
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatDistanceToNow(new Date(entry.performed_at), { addSuffix: true })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
