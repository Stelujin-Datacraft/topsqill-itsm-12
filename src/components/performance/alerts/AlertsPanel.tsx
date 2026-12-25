import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { type PerformanceAlert } from '@/hooks/usePerformanceMonitoring';
import { getSeverityColorClass } from '@/components/performance/utils/severityUtils';
import { AlertTriangle, Brain, CheckCircle2, Eye, XCircle, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { UseMutationResult } from '@tanstack/react-query';

interface Props {
  alerts: PerformanceAlert[];
  loading: boolean;
  updateAlertStatus: UseMutationResult<void, Error, { alertId: string; status: string }, unknown>;
}

export function AlertsPanel({ alerts, loading, updateAlertStatus }: Props) {
  const statusIcon = (status: string) => {
    switch (status) {
      case 'active': return <AlertTriangle className="icon-md text-orange-500" />;
      case 'acknowledged': return <Eye className="icon-md text-module-overview" />;
      case 'resolved': return <CheckCircle2 className="icon-md text-emerald-500" />;
      case 'dismissed': return <XCircle className="icon-md text-muted-foreground" />;
      default: return null;
    }
  };

  const activeAlerts = alerts.filter(a => a.status === 'active');
  const otherAlerts = alerts.filter(a => a.status !== 'active');

  if (loading) {
    return <div className="flex items-center justify-center h-32"><Loader2 className="icon-xl animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Performance Alerts</h2>
        <p className="text-sm text-muted-foreground">AI-detected anomalies and threshold violations</p>
      </div>

      {activeAlerts.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-foreground">Active ({activeAlerts.length})</h3>
          {activeAlerts.map(alert => (
            <Card key={alert.id} className="border-l-4 border-l-orange-500">
              <CardContent className="py-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3">
                    {alert.ai_generated ? <Brain className="icon-lg text-module-workflows mt-0.5" /> : <AlertTriangle className="icon-lg text-orange-500 mt-0.5" />}
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-sm text-foreground">{alert.title}</p>
                        <Badge className={getSeverityColorClass(alert.severity)}>{alert.severity}</Badge>
                        {alert.ai_generated && <Badge variant="outline" className="text-xs">AI</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">{alert.description}</p>
                      {alert.ai_recommendation && (
                        <p className="text-xs text-primary mt-2 bg-primary/5 p-2 rounded">
                          💡 {alert.ai_recommendation}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground mt-2">
                        {format(new Date(alert.created_at), 'MMM dd, yyyy HH:mm')}
                        {alert.ai_confidence && ` • AI Confidence: ${alert.ai_confidence}%`}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => updateAlertStatus.mutate({ alertId: alert.id, status: 'acknowledged' })}>
                      Acknowledge
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => updateAlertStatus.mutate({ alertId: alert.id, status: 'resolved' })}>
                      Resolve
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => updateAlertStatus.mutate({ alertId: alert.id, status: 'dismissed' })}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {otherAlerts.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium text-muted-foreground">History ({otherAlerts.length})</h3>
          {otherAlerts.map(alert => (
            <Card key={alert.id} className="opacity-70">
              <CardContent className="py-3">
                <div className="flex items-center gap-3">
                  {statusIcon(alert.status)}
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm text-foreground">{alert.title}</p>
                      <Badge variant="secondary" className="text-xs">{alert.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{format(new Date(alert.created_at), 'MMM dd, yyyy')}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {alerts.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-8">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 mb-3" />
            <p className="font-medium text-foreground">No alerts</p>
            <p className="text-sm text-muted-foreground">Run AI Analysis from the Overview tab to detect anomalies.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
