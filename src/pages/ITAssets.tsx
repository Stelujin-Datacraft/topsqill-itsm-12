import React, { useRef, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Monitor, Cpu, Download, History, BarChart3, ShieldCheck, FileText, Radar, Cloud, Radio, Network, Link2, Lock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AssetDashboard } from '@/components/itam/AssetDashboard';
import { AssetList, type AssetListHandle } from '@/components/itam/AssetList';
import { AgentManagement } from '@/components/itam/AgentManagement';
import { SoftwareInventory } from '@/components/itam/SoftwareInventory';
import { AssetHistoryView } from '@/components/itam/AssetHistoryView';
import { WarrantyLicenseTracker } from '@/components/itam/WarrantyLicenseTracker';
import { AssetExport } from '@/components/itam/AssetExport';
import { NetworkDiscoveryPanel } from '@/components/itam/NetworkDiscoveryPanel';
import { CloudDiscoveryPanel } from '@/components/itam/CloudDiscoveryPanel';
import { NetworkIntelligencePanel, TopologyPanel } from '@/components/itam/NetworkIntelligencePanel';
import { FormSyncPanel } from '@/components/itam/FormSyncPanel';
import DashboardLayout from '@/components/DashboardLayout';
import { ModuleGate } from '@/components/entitlements/ModuleGate';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useAuth } from '@/contexts/AuthContext';

const ITAssets = () => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const assetListRef = useRef<AssetListHandle>(null);
  const canManageAssets = useAuth().userProfile?.role === 'admin';
  const discoveryLocked = useEntitlements().levelOf('asset-discovery') === 'none';
  const lockMark = discoveryLocked ? <Lock aria-label="Not in your plan" className="h-3 w-3 text-muted-foreground" /> : null;
  const discovery = (panel: React.ReactNode) => <ModuleGate module="asset-discovery" compact>{panel}</ModuleGate>;

  return (
    <DashboardLayout
      title="IT Asset Management"
      description="Track, manage, and monitor all IT assets across your organization"
      actions={activeTab === 'assets' && canManageAssets ? (
        <Button onClick={() => assetListRef.current?.openAdd()}>
          <Plus className="icon-md me-2" />
          Add Asset
        </Button>
      ) : undefined}
    >
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-4">
        <div className="w-full overflow-x-auto scrollbar-hide -mx-1 px-1">
          <TabsList className="inline-flex w-max max-w-none flex-nowrap items-center justify-start h-10 bg-muted p-1 rounded-md gap-1">
            <TabsTrigger value="dashboard" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <BarChart3 className="icon-md shrink-0 text-module-reports" />
              Dashboard
            </TabsTrigger>
            <TabsTrigger value="assets" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Monitor className="icon-md shrink-0" />
              Assets
            </TabsTrigger>
            <TabsTrigger value="discovery" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Radar className="icon-md shrink-0" />
              Network Discovery
              {lockMark}
            </TabsTrigger>
            <TabsTrigger value="cloud" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Cloud className="icon-md shrink-0" />
              Cloud Discovery
              {lockMark}
            </TabsTrigger>
            <TabsTrigger value="intelligence" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Radio className="icon-md shrink-0" />
              Network Intelligence
              {lockMark}
            </TabsTrigger>
            <TabsTrigger value="topology" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Network className="icon-md shrink-0" />
              Topology
              {lockMark}
            </TabsTrigger>
            <TabsTrigger value="form-sync" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Link2 className="icon-md shrink-0 text-module-relationship" />
              Form Sync
            </TabsTrigger>
            <TabsTrigger value="software" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Cpu className="icon-md shrink-0" />
              Software
            </TabsTrigger>
            <TabsTrigger value="warranty" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <ShieldCheck className="icon-md shrink-0 text-module-compliance" />
              Warranty
            </TabsTrigger>
            <TabsTrigger value="agents" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <Download className="icon-md shrink-0 text-module-knowledge" />
              Agents
              {lockMark}
            </TabsTrigger>
            <TabsTrigger value="reports" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <FileText className="icon-md shrink-0" />
              Reports
            </TabsTrigger>
            <TabsTrigger value="history" className="shrink-0 flex items-center gap-1 sm:gap-2 text-xs sm:text-sm whitespace-nowrap px-2 sm:px-3">
              <History className="icon-md shrink-0 text-module-reports" />
              History
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="dashboard"><AssetDashboard /></TabsContent>
        <TabsContent value="assets"><AssetList ref={assetListRef} /></TabsContent>
        <TabsContent value="discovery">{discovery(<NetworkDiscoveryPanel />)}</TabsContent>
        <TabsContent value="cloud">{discovery(<CloudDiscoveryPanel />)}</TabsContent>
        <TabsContent value="intelligence">{discovery(<NetworkIntelligencePanel />)}</TabsContent>
        <TabsContent value="topology">{discovery(<TopologyPanel />)}</TabsContent>
        <TabsContent value="form-sync"><FormSyncPanel /></TabsContent>
        <TabsContent value="software"><SoftwareInventory /></TabsContent>
        <TabsContent value="warranty"><WarrantyLicenseTracker /></TabsContent>
        <TabsContent value="agents">{discovery(<AgentManagement />)}</TabsContent>
        <TabsContent value="reports"><AssetExport /></TabsContent>
        <TabsContent value="history"><AssetHistoryView /></TabsContent>
      </Tabs>
    </DashboardLayout>
  );
};

export default ITAssets;
