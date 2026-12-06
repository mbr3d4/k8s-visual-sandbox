import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  ReactFlowProvider,
  BackgroundVariant,
  NodeProps
} from 'reactflow';
import 'reactflow/dist/style.css';
import {
  X,
  Network,
  RefreshCw,
  Link2,
  Unlink,
  Play,
  CheckCircle2,
  AlertTriangle,
  Server,
  Globe,
  ArrowRight,
  Loader2,
  ExternalLink
} from 'lucide-react';

export interface MultiClusterLocalRoute {
  name: string;
  namespace: string;
  hostnames: string[];
  backendService: string;
  backendPort: number;
  health: 'ok' | 'error';
  healthReason: string;
}

export interface MultiClusterNodeInfo {
  name: string;
  context: string;
  status: string;
  nodeIp: string | null;
  kgatewayInstalled: boolean;
  gateway: {
    name: string;
    namespace: string;
    port: number;
    nodePort: number | null;
    programmed: boolean;
    endpoint: string | null;
  } | null;
  workloadsCount: number;
  localRoutes: MultiClusterLocalRoute[];
  health: 'ok' | 'degraded' | 'error';
}

export interface MultiClusterLinkInfo {
  id: string;
  sourceCluster: string;
  targetCluster: string;
  backendName: string;
  routeName: string;
  namespace: string;
  hostnames: string[];
  targetEndpoint: string | null;
  health: 'ok' | 'error';
  healthReason: string;
}

export interface MultiClusterTopology {
  clusters: MultiClusterNodeInfo[];
  links: MultiClusterLinkInfo[];
  timestamp: string;
}

interface E2ETestResult {
  ok: boolean;
  httpCode: number;
  latencyMs: number;
  sourceCluster: string;
  targetCluster: string;
  hostname: string;
  path: string;
  gatewayPort?: number;
  probePod?: string;
  responseBody?: string;
  error?: string;
}

interface ClusterCardData {
  cluster: MultiClusterNodeInfo;
  isActive: boolean;
  outboundCount: number;
  inboundCount: number;
  onOpenCluster: (name: string) => void;
}

const ClusterFlowNode: React.FC<NodeProps<ClusterCardData>> = ({ data }) => {
  const { cluster, isActive, outboundCount, inboundCount, onOpenCluster } = data;
  const isHealthy = cluster.status === 'Running' && cluster.health === 'ok';
  const isError = cluster.status !== 'Running' || cluster.health === 'error';

  return (
    <div
      className={`w-[320px] rounded-xl border-2 bg-[#0d1824] shadow-2xl transition-all ${
        isError
          ? 'border-red-500/80 shadow-red-950/50'
          : isActive
            ? 'border-cyan-400 shadow-cyan-950/50'
            : 'border-sky-500/40 shadow-black/50'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-3 !h-3 !bg-emerald-400 !border-2 !border-[#0d1824]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-3 !h-3 !bg-cyan-400 !border-2 !border-[#0d1824]"
      />
      <Handle
        type="target"
        id="top-in"
        position={Position.Top}
        className="!w-2.5 !h-2.5 !bg-emerald-400/70 !border-2 !border-[#0d1824]"
      />
      <Handle
        type="source"
        id="bottom-out"
        position={Position.Bottom}
        className="!w-2.5 !h-2.5 !bg-cyan-400/70 !border-2 !border-[#0d1824]"
      />

      {/* Header */}
      <div className="px-4 py-3 border-b border-[#1b2d3f] flex items-center justify-between bg-[#102030] rounded-t-[10px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              isError
                ? 'bg-red-500/20 text-red-400'
                : 'bg-sky-500/20 text-sky-300'
            }`}
          >
            <Server className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-white truncate">{cluster.name}</span>
              {isActive && (
                <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  Ativo
                </span>
              )}
            </div>
            <span className="text-[10px] font-mono text-gray-400">{cluster.context}</span>
          </div>
        </div>

        <span
          className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
            isHealthy
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : isError
                ? 'bg-red-500/15 text-red-300 border-red-500/40'
                : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
          }`}
        >
          {cluster.status === 'Running' ? (isHealthy ? 'ONLINE' : 'ALERTA') : cluster.status}
        </span>
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-2.5 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-[#09121b] border border-[#1a2b3c] rounded-lg p-2">
            <div className="text-[10px] text-gray-400 uppercase font-semibold">Gateway Endpoint</div>
            <div className="font-mono text-[11px] text-cyan-300 mt-0.5 truncate">
              {cluster.gateway?.endpoint || 'Sem Gateway'}
            </div>
          </div>
          <div className="bg-[#09121b] border border-[#1a2b3c] rounded-lg p-2">
            <div className="text-[10px] text-gray-400 uppercase font-semibold">kgateway / Apps</div>
            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-semibold">
              <span className={cluster.gateway?.programmed ? 'text-emerald-400' : 'text-amber-400'}>
                {cluster.gateway?.programmed ? 'Programmed' : 'Pendente'}
              </span>
              <span className="text-gray-500">•</span>
              <span className="text-gray-200">{cluster.workloadsCount} apps</span>
            </div>
          </div>
        </div>

        {/* Local HTTPRoutes */}
        <div className="bg-[#09121b] border border-[#1a2b3c] rounded-lg p-2">
          <div className="text-[10px] text-gray-400 uppercase font-semibold mb-1 flex items-center justify-between">
            <span>Rotas Locais (HTTPRoute)</span>
            <span className="font-mono text-sky-400">{cluster.localRoutes.length}</span>
          </div>
          {cluster.localRoutes.length === 0 ? (
            <div className="text-[11px] text-gray-500 italic">Nenhuma rota HTTP local</div>
          ) : (
            <div className="space-y-1 max-h-20 overflow-y-auto">
              {cluster.localRoutes.map(r => (
                <div
                  key={`${r.namespace}/${r.name}`}
                  className="flex items-center justify-between gap-1 text-[10px] font-mono bg-[#0f1d2b] px-2 py-1 rounded border border-[#1d3145]"
                >
                  <span className="text-sky-300 truncate">{r.hostnames[0] || r.name}</span>
                  <span className="text-gray-400 shrink-0">
                    → {r.backendService}:{r.backendPort}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer stats + Switch Cluster */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2 text-[10px] text-gray-400">
            <span className="text-cyan-300 font-semibold">↗ {outboundCount} saída</span>
            <span className="text-emerald-300 font-semibold">↙ {inboundCount} entrada</span>
          </div>
          <button
            onClick={() => onOpenCluster(cluster.name)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-[11px] font-semibold transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            Abrir Canvas
          </button>
        </div>
      </div>
    </div>
  );
};

const mcNodeTypes = {
  clusterNode: ClusterFlowNode
};

interface MultiClusterModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCluster: string | null;
  onSelectCluster: (name: string) => void;
  onLinksCountChange?: (count: number) => void;
}

export const MultiClusterModal: React.FC<MultiClusterModalProps> = ({
  isOpen,
  onClose,
  activeCluster,
  onSelectCluster,
  onLinksCountChange
}) => {
  const [topology, setTopology] = useState<MultiClusterTopology | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Connect form
  const [sourceCluster, setSourceCluster] = useState('');
  const [targetCluster, setTargetCluster] = useState('');
  const [hostname, setHostname] = useState('');
  const [autoProvisionEcho, setAutoProvisionEcho] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  // Testing state
  const [testingLinkId, setTestingLinkId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, E2ETestResult>>({});
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);

  const fetchTopology = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/multicluster/topology');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar topologia multi-cluster');
      setTopology(data);
      onLinksCountChange?.(data.links?.length || 0);

      // Initialize default source/target selectors
      const running = (data.clusters || []).filter((c: MultiClusterNodeInfo) => c.status === 'Running');
      if (running.length >= 2) {
        setSourceCluster(prev => prev || running[0].name);
        setTargetCluster(prev => {
          if (prev && prev !== running[0].name) return prev;
          return running[1].name;
        });
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [onLinksCountChange]);

  useEffect(() => {
    if (isOpen) {
      fetchTopology();
    }
  }, [isOpen, fetchTopology]);

  // Auto-suggest hostname when targetCluster changes
  useEffect(() => {
    if (!topology || !targetCluster) return;
    const dst = topology.clusters.find(c => c.name === targetCluster);
    if (dst?.localRoutes?.[0]?.hostnames?.[0]) {
      setHostname(dst.localRoutes[0].hostnames[0]);
    } else if (targetCluster) {
      setHostname(`app.${targetCluster}.local`);
    }
  }, [targetCluster, topology]);

  const handleConnect = async () => {
    if (!sourceCluster || !targetCluster || sourceCluster === targetCluster) return;
    setIsConnecting(true);
    setError(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/multicluster/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceCluster,
          targetCluster,
          hostname: hostname.trim(),
          autoProvisionEcho
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao conectar clusters');
      if (Array.isArray(data.autoActions) && data.autoActions.length > 0) {
        setStatusBanner(data.autoActions.join(' • '));
      } else {
        setStatusBanner(`Conexão ${sourceCluster} ➔ ${targetCluster} (${data.hostname}) aplicada com sucesso!`);
      }
      if (data.topology) {
        setTopology(data.topology);
        onLinksCountChange?.(data.topology.links?.length || 0);
      } else {
        await fetchTopology();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async (link: MultiClusterLinkInfo) => {
    setDisconnectingId(link.id);
    setError(null);
    try {
      const res = await fetch('/api/multicluster/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceCluster: link.sourceCluster,
          targetCluster: link.targetCluster,
          backendName: link.backendName,
          routeName: link.routeName,
          namespace: link.namespace
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao desconectar clusters');
      if (data.topology) {
        setTopology(data.topology);
        onLinksCountChange?.(data.topology.links?.length || 0);
      } else {
        await fetchTopology();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleTestLink = async (link: MultiClusterLinkInfo) => {
    setTestingLinkId(link.id);
    try {
      const res = await fetch('/api/multicluster/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceCluster: link.sourceCluster,
          targetCluster: link.targetCluster,
          hostname: link.hostnames[0] || `app.${link.targetCluster}.local`,
          path: '/multicluster-probe'
        })
      });
      const data = await res.json();
      setTestResults(prev => ({ ...prev, [link.id]: data }));
    } catch (err: any) {
      setTestResults(prev => ({
        ...prev,
        [link.id]: {
          ok: false,
          httpCode: 0,
          latencyMs: 0,
          sourceCluster: link.sourceCluster,
          targetCluster: link.targetCluster,
          hostname: link.hostnames[0] || '',
          path: '/multicluster-probe',
          error: err.message
        }
      }));
    } finally {
      setTestingLinkId(null);
    }
  };

  const handleOpenClusterCanvas = useCallback(
    (name: string) => {
      onSelectCluster(name);
      onClose();
    },
    [onSelectCluster, onClose]
  );

  const { flowNodes, flowEdges } = useMemo(() => {
    if (!topology) return { flowNodes: [] as Node[], flowEdges: [] as Edge[] };
    const total = topology.clusters.length;

    const fNodes: Node<ClusterCardData>[] = topology.clusters.map((cl, idx) => {
      let x = 60 + idx * 480;
      let y = 120;
      if (total >= 3) {
        const radiusX = Math.max(300, total * 85);
        const radiusY = Math.max(210, total * 55);
        const angle = (2 * Math.PI * idx) / total - Math.PI / 2;
        x = Math.round(480 + radiusX * Math.cos(angle));
        y = Math.round(280 + radiusY * Math.sin(angle));
      }
      const outboundCount = topology.links.filter(l => l.sourceCluster === cl.name).length;
      const inboundCount = topology.links.filter(l => l.targetCluster === cl.name).length;
      return {
        id: cl.name,
        type: 'clusterNode',
        position: { x, y },
        data: {
          cluster: cl,
          isActive: cl.name === activeCluster,
          outboundCount,
          inboundCount,
          onOpenCluster: handleOpenClusterCanvas
        }
      };
    });

    const fEdges: Edge[] = topology.links.map(link => {
      const isOk = link.health === 'ok';
      const reverseExists = topology.links.some(
        other => other.sourceCluster === link.targetCluster && other.targetCluster === link.sourceCluster
      );
      const isSecondDir = reverseExists && link.sourceCluster > link.targetCluster;

      return {
        id: link.id,
        source: link.sourceCluster,
        target: link.targetCluster,
        sourceHandle: isSecondDir ? 'bottom-out' : undefined,
        targetHandle: isSecondDir ? 'top-in' : undefined,
        animated: true,
        label: `${link.hostnames[0] || link.routeName} ${isOk ? '✓' : '✗'}`,
        labelStyle: {
          fill: isOk ? '#6ee7b7' : '#fca5a5',
          fontSize: 11,
          fontWeight: 700,
          fontFamily: 'monospace'
        },
        labelBgStyle: {
          fill: isOk ? '#06281e' : '#3b0a0a',
          fillOpacity: 0.92,
          stroke: isOk ? '#10b981' : '#ef4444',
          strokeWidth: 1
        },
        labelBgPadding: [8, 4],
        labelBgBorderRadius: 6,
        style: {
          stroke: isOk ? '#10b981' : '#ef4444',
          strokeWidth: 3
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isOk ? '#10b981' : '#ef4444',
          width: 20,
          height: 20
        }
      };
    });

    return { flowNodes: fNodes, flowEdges: fEdges };
  }, [topology, activeCluster, handleOpenClusterCanvas]);

  if (!isOpen) return null;

  const runningClusters = (topology?.clusters || []).filter(c => c.status === 'Running');

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-[1280px] h-[88vh] bg-[#0a131c] border border-[#1e354a] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-5 py-3.5 bg-[#0e1b27] border-b border-[#1d3246] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-emerald-900/40">
              <Network className="w-5 h-5 text-gray-950" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Multi-Cluster Flow — Gateway API (kgateway)
                <span className="px-2 py-0.5 text-[10px] font-mono rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                  {topology?.clusters.length || 0} clusters • {topology?.links.length || 0} conexões
                </span>
              </h2>
              <p className="text-xs text-gray-400">
                Visualize quais clusters estão conectados via East-West Gateway, crie rotas cross-cluster e teste tráfego HTTP real.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchTopology}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15283a] hover:bg-[#1c354c] text-gray-200 text-xs font-semibold border border-[#25445f] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#1a2f42] text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {statusBanner && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{statusBanner}</span>
            </div>
            <button onClick={() => setStatusBanner(null)} className="text-emerald-300/70 hover:text-emerald-200">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Split: Top ReactFlow Graph + Bottom Controls */}
        <div className="flex-1 flex flex-col min-h-0">
          {/* Interactive Multi-Cluster Flow Canvas */}
          <div className="flex-1 relative min-h-[320px] bg-[#070e15] border-b border-[#1c3144]">
            {loading && !topology ? (
              <div className="absolute inset-0 flex items-center justify-center text-gray-400 gap-2 text-sm">
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                Mapeando clusters e Gateways kgateway...
              </div>
            ) : (
              <ReactFlowProvider>
                <ReactFlow
                  nodes={flowNodes}
                  edges={flowEdges}
                  nodeTypes={mcNodeTypes}
                  fitView
                  fitViewOptions={{ padding: 0.25 }}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1a2f44" />
                  <Controls className="!bg-[#0f1d2b] !border-[#1f364c] !text-gray-200" />
                </ReactFlow>
              </ReactFlowProvider>
            )}
          </div>

          {/* Bottom Panel: Connect Form + Active Links List */}
          <div className="h-[250px] bg-[#0b151f] p-4 grid grid-cols-12 gap-4 overflow-y-auto">
            {/* Left: Connect 2 Clusters */}
            <div className="col-span-5 bg-[#0f1d2a] border border-[#1d3448] rounded-xl p-3.5 flex flex-col justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5 mb-2.5">
                  <Link2 className="w-4 h-4" />
                  Conectar Clusters via kgateway
                </h3>
                <div className="grid grid-cols-2 gap-2.5 mb-2.5">
                  <div>
                    <label className="block text-[10px] uppercase text-gray-400 font-semibold mb-1">
                      Cluster Origem
                    </label>
                    <select
                      value={sourceCluster}
                      onChange={e => setSourceCluster(e.target.value)}
                      className="w-full bg-[#09121b] border border-[#223b52] rounded-lg px-2.5 py-1.5 text-xs text-gray-100 outline-none"
                    >
                      {runningClusters.map(c => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase text-gray-400 font-semibold mb-1">
                      Cluster Destino
                    </label>
                    <select
                      value={targetCluster}
                      onChange={e => setTargetCluster(e.target.value)}
                      className="w-full bg-[#09121b] border border-[#223b52] rounded-lg px-2.5 py-1.5 text-xs text-gray-100 outline-none"
                    >
                      {runningClusters.map(c => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="mb-2">
                  <label className="block text-[10px] uppercase text-gray-400 font-semibold mb-1">
                    Hostname da Rota (Host Header no Gateway destino)
                  </label>
                  <input
                    type="text"
                    value={hostname}
                    onChange={e => setHostname(e.target.value)}
                    placeholder="ex: app2.teste-app2.local"
                    className="w-full bg-[#09121b] border border-[#223b52] rounded-lg px-2.5 py-1.5 text-xs font-mono text-sky-200 outline-none focus:border-cyan-500"
                  />
                </div>

                <label className="flex items-center gap-2 text-[11px] text-gray-300 mb-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoProvisionEcho}
                    onChange={e => setAutoProvisionEcho(e.target.checked)}
                    className="accent-emerald-500 rounded"
                  />
                  <span>Auto-provisionar app echo + rota no destino se vazio</span>
                </label>
              </div>

              <button
                onClick={handleConnect}
                disabled={
                  isConnecting ||
                  runningClusters.length < 2 ||
                  !sourceCluster ||
                  !targetCluster ||
                  sourceCluster === targetCluster
                }
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 disabled:text-gray-400 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Aplicando Backend + HTTPRoute...
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    Conectar {sourceCluster || '...'} ➔ {targetCluster || '...'}
                  </>
                )}
              </button>
            </div>

            {/* Right: Active Cross-Cluster Links & Live E2E Probe */}
            <div className="col-span-7 bg-[#0f1d2a] border border-[#1d3448] rounded-xl p-3.5 flex flex-col min-h-0">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5 mb-2.5">
                <Globe className="w-4 h-4" />
                Conexões Cross-Cluster Ativas ({topology?.links.length || 0})
              </h3>

              {!topology?.links.length ? (
                <div className="flex-1 flex items-center justify-center text-xs text-gray-500 italic">
                  Nenhuma conexão cross-cluster configurada. Use o painel ao lado para conectar dois clusters.
                </div>
              ) : (
                <div className="space-y-2.5 overflow-y-auto pr-1">
                  {topology.links.map(link => {
                    const testRes = testResults[link.id];
                    const isTesting = testingLinkId === link.id;
                    const isDisconnecting = disconnectingId === link.id;
                    return (
                      <div
                        key={link.id}
                        className={`rounded-lg border p-2.5 bg-[#09121b] ${
                          link.health === 'ok' ? 'border-emerald-500/35' : 'border-red-500/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {link.health === 'ok' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                            )}
                            <span className="text-xs font-bold text-white">{link.sourceCluster}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span className="text-xs font-bold text-emerald-300">
                              {link.targetCluster}
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 truncate">
                              {link.hostnames[0] || '*'}
                            </span>
                            <span className="text-[10px] font-mono text-gray-400 hidden xl:inline">
                              ({link.targetEndpoint})
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleTestLink(link)}
                              disabled={isTesting}
                              className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              {isTesting ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Play className="w-3 h-3" />
                              )}
                              Testar E2E
                            </button>
                            <button
                              onClick={() => handleDisconnect(link)}
                              disabled={isDisconnecting}
                              title="Remover conexão cross-cluster"
                              className="flex items-center gap-1 px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/35 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              {isDisconnecting ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Unlink className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>

                        {link.health !== 'ok' && (
                          <div className="mt-1.5 text-[11px] text-red-300">{link.healthReason}</div>
                        )}

                        {testRes && (
                          <div
                            className={`mt-2 p-2 rounded border text-[11px] font-mono ${
                              testRes.ok
                                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                                : 'bg-red-950/40 border-red-500/30 text-red-200'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <span className="font-bold">
                                {testRes.ok
                                  ? `✓ HTTP ${testRes.httpCode} OK (${testRes.latencyMs}ms)`
                                  : `✗ Falha HTTP ${testRes.httpCode} (${testRes.latencyMs}ms)`}
                              </span>
                              {testRes.probePod && (
                                <span className="text-[10px] text-gray-400">
                                  via {testRes.probePod}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-gray-200 break-all whitespace-pre-wrap">
                              {testRes.responseBody || testRes.error}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
