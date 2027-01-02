import React from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const REPORT_REFRESH_PRESETS = [
  { value: '0', label: 'Off' },
  { value: '300', label: 'Every 5 minutes' },
  { value: '900', label: 'Every 15 minutes' },
  { value: '1800', label: 'Every 30 minutes' },
] as const;

export const REPORT_CACHE_TTL_PRESETS = [
  { value: '60', label: '1 minute' },
  { value: '300', label: '5 minutes' },
  { value: '900', label: '15 minutes' },
] as const;

export interface ReportDataSettingsConfig {
  refreshInterval?: number;
  cacheEnabled?: boolean;
  cacheTtlSeconds?: number;
}

interface ReportDataSettingsProps {
  config: ReportDataSettingsConfig;
  onChange: (patch: Partial<ReportDataSettingsConfig>) => void;
  showCache?: boolean;
}

export function ReportDataSettings({ config, onChange, showCache = true }: ReportDataSettingsProps) {
  const refreshValue = String(
  REPORT_REFRESH_PRESETS.some((item) => item.value === String(config.refreshInterval || 0))
    ? config.refreshInterval || 0
    : 0,
  );

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium">Auto-refresh</p>
        <p className="text-xs text-muted-foreground">How often this report reloads data while it is open.</p>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Interval</Label>
        <Select
          value={refreshValue}
          onValueChange={(value) => onChange({ refreshInterval: parseInt(value, 10) || 0 })}
        >
          <SelectTrigger className="h-9 bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_REFRESH_PRESETS.map((item) => (
              <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {showCache && (
        <>
          <div className="flex items-center justify-between gap-3 pt-1">
            <div>
              <p className="text-sm font-medium">Use cached data</p>
              <p className="text-xs text-muted-foreground">Serve the last load until the cache TTL expires.</p>
            </div>
            <Switch
              checked={Boolean(config.cacheEnabled)}
              onCheckedChange={(checked) => onChange({ cacheEnabled: checked })}
            />
          </div>
          {config.cacheEnabled && (
            <div className="space-y-1">
              <Label className="text-xs">Cache duration</Label>
              <Select
                value={String(config.cacheTtlSeconds || 300)}
                onValueChange={(value) => onChange({ cacheTtlSeconds: parseInt(value, 10) || 300 })}
              >
                <SelectTrigger className="h-9 bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPORT_CACHE_TTL_PRESETS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </>
      )}
    </div>
  );
}