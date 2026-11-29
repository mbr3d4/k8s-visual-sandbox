import React, { useState, useEffect } from 'react';
import { 
  X, 
  Terminal, 
  Activity, 
  Share2, 
  FileText, 
  Sliders, 
  RefreshCw, 
  Copy, 
  Check, 
  CheckCircle2, 
  AlertCircle 
} from 'lucide-react';

export type TriggerType = 'config' | 'net' | 'scale' | 'logs';

interface TriggerModalProps {
  isOpen: boolean;
  onClose: () => void;
  triggerType: TriggerType | null;
  nodeData: any;
  activeCluster: string | null;
}

export const TriggerModal: React.FC<TriggerModalProps> = ({
  isOpen,
  onClose,
  triggerType,
  nodeData,
  activeCluster
}) => {
  if (!isOpen || !triggerType || !nodeData) return null;

  const [activeTab, setActiveTab] = useState<TriggerType>(triggerType);
  const [logs, setLogs] = useState<string>('Carregando logs...');
  const [networkInfo, setNetworkInfo] = useState<any>(null);
  const [configInfo, setConfigInfo] = useState<any>(null);
  const [replicas, setReplicas] = useState<number>(nodeData.replicas || 1);
  const [isScaling, setIsScaling] = useState(false);
  const [scaleMessage, setScaleMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setActiveTab(triggerType);
  }, [triggerType]);

  const targetName = nodeData.name || '';
  const namespace = nodeData.namespace || 'default';

  // Fetch data depending on active tab
  const fetchData = async () => {
    if (!activeCluster) return;
    setIsLoading(true);

    try {
      if (activeTab === 'logs') {
        const res = await fetch(`/api/clusters/${activeCluster}/logs?namespace=${namespace}&target=${targetName}`);
        const data = await res.json();
        setLogs(data.logs || 'Nenhum log retornado.');
      } else if (activeTab === 'net') {
        const res = await fetch(`/api/clusters/${activeCluster}/network?namespace=${namespace}&service=${targetName}`);
        const data = await res.json();
        setNetworkInfo(data);
      } else if (activeTab === 'config') {
        const res = await fetch(`/api/clusters/${activeCluster}/config?namespace=${namespace}&name=${targetName}&kind=${nodeData.type}`);
        const data = await res.json();
        setConfigInfo(data);
      }
    } catch (err: any) {
      console.warn('Erro ao consultar dados:', err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeTab, activeCluster, targetName]);

  const handleScale = async () => {
    if (!activeCluster) return;
    try {
      setIsScaling(true);
      setScaleMessage(null);
      const res = await fetch(`/api/clusters/${activeCluster}/scale`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          namespace,
          deployment: targetName,
          replicas
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao escalar.');
      setScaleMessage(`Escalado para ${replicas} réplicas com sucesso!`);
    } catch (err: any) {
      setScaleMessage(`Erro: ${err.message}`);
    } finally {
      setIsScaling(false);
    }
  };

  const handleCopyLogs = () => {
    navigator.clipboard.writeText(logs);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-[#0b1622] border border-[#1d354b] rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b3247] flex items-center justify-between bg-[#0e1c2b]">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/10 rounded-lg border border-sky-500/20 text-sky-400">
              {activeTab === 'logs' && <Terminal className="w-5 h-5 text-orange-400" />}
              {activeTab === 'net' && <Share2 className="w-5 h-5 text-purple-400" />}
              {activeTab === 'scale' && <Sliders className="w-5 h-5 text-rose-400" />}
              {activeTab === 'config' && <FileText className="w-5 h-5 text-amber-400" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                <span>{targetName}</span>
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 bg-[#172c3d] text-sky-300 rounded">
                  {nodeData.type}
                </span>
              </h3>
              <p className="text-xs text-gray-400">
                Namespace: <span className="font-mono text-gray-300">{namespace}</span> • Cluster: <span className="font-mono text-sky-400">{activeCluster || 'Nenhum'}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#1a334b] rounded-lg text-gray-400 hover:text-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 py-2.5 bg-[#0a141e] border-b border-[#1b3247] flex items-center justify-between">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab('logs')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'logs'
                  ? 'bg-orange-500 text-gray-950 shadow-md font-bold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Logs</span>
            </button>

            <button
              onClick={() => setActiveTab('net')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'net'
                  ? 'bg-purple-500 text-gray-950 shadow-md font-bold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Rede / Network</span>
            </button>

            <button
              onClick={() => setActiveTab('scale')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'scale'
                  ? 'bg-rose-500 text-gray-950 shadow-md font-bold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Escala / Scaling</span>
            </button>

            <button
              onClick={() => setActiveTab('config')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'config'
                  ? 'bg-amber-400 text-gray-950 shadow-md font-bold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Configurações</span>
            </button>
          </div>

          <button
            onClick={fetchData}
            title="Atualizar dados do cluster"
            className="flex items-center gap-1 px-2.5 py-1 bg-[#14283b] hover:bg-[#1c3852] text-gray-300 text-xs rounded-lg border border-[#23425f] transition-all"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-auto p-6 bg-[#070e14]">
          {/* LOGS TAB */}
          {activeTab === 'logs' && (
            <div className="space-y-3">
              <div className="flex justify-between items-center text-xs text-gray-400">
                <span>Últimas 100 linhas de logs do container:</span>
                <button
                  onClick={handleCopyLogs}
                  className="flex items-center gap-1 px-2.5 py-1 bg-[#132435] hover:bg-[#1d354d] text-gray-200 rounded border border-[#23425f] text-xs transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copiado!' : 'Copiar Logs'}</span>
                </button>
              </div>
              <pre className="p-4 bg-[#04080c] border border-[#142636] rounded-xl font-mono text-xs text-emerald-400 max-h-[50vh] overflow-y-auto leading-relaxed select-text whitespace-pre-wrap">
                {logs}
              </pre>
            </div>
          )}

          {/* NETWORK TAB */}
          {activeTab === 'net' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-gray-400">Tipo de Serviço</span>
                  <p className="text-lg font-bold text-purple-400 mt-1">{networkInfo?.type || 'ClusterIP'}</p>
                </div>

                <div className="p-4 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl">
                  <span className="text-[10px] uppercase font-bold text-gray-400">IP Interno do Cluster</span>
                  <p className="text-lg font-bold font-mono text-gray-100 mt-1">{networkInfo?.clusterIP || '10.96.x.x'}</p>
                </div>
              </div>

              {networkInfo?.ports && (
                <div className="p-4 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl">
                  <h5 className="text-xs font-bold text-gray-300 mb-2">Portas Mapeadas</h5>
                  <div className="space-y-2">
                    {networkInfo.ports.map((p: any, idx: number) => (
                      <div key={idx} className="flex justify-between items-center bg-[#132536] p-2 rounded text-xs font-mono">
                        <span className="text-sky-300">{p.name || 'default'} ({p.protocol})</span>
                        <span className="text-gray-300">
                          Porta: <b className="text-amber-400">{p.port}</b> ➔ Alvo: <b className="text-emerald-400">{p.targetPort}</b>
                          {p.nodePort && <> (NodePort: <b className="text-rose-400">{p.nodePort}</b>)</>}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {networkInfo?.endpoints && (
                <div className="p-4 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl">
                  <h5 className="text-xs font-bold text-gray-300 mb-2">Endpoints / IPs dos Pods Ativos</h5>
                  <div className="flex flex-wrap gap-2">
                    {networkInfo.endpoints.map((ip: string, idx: number) => (
                      <span key={idx} className="px-2.5 py-1 bg-purple-500/20 text-purple-300 border border-purple-500/30 rounded font-mono text-xs">
                        {ip}
                      </span>
                    ))}
                    {networkInfo.endpoints.length === 0 && (
                      <span className="text-gray-500 text-xs">Nenhum endpoint ativo associado.</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SCALE TAB */}
          {activeTab === 'scale' && (
            <div className="p-6 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl space-y-6 max-w-lg mx-auto">
              <div className="text-center">
                <Sliders className="w-8 h-8 text-rose-400 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-gray-100">Escalonamento de Réplicas</h4>
                <p className="text-xs text-gray-400 mt-1">
                  Ajuste dinamicamente a quantidade de pods do deployment <b>{targetName}</b>.
                </p>
              </div>

              {scaleMessage && (
                <div className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                  scaleMessage.startsWith('Erro') ? 'bg-red-900/30 text-red-300 border border-red-500/50' : 'bg-emerald-900/30 text-emerald-300 border border-emerald-500/50'
                }`}>
                  {scaleMessage.startsWith('Erro') ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  <span>{scaleMessage}</span>
                </div>
              )}

              <div className="flex items-center justify-center gap-4">
                <button
                  onClick={() => setReplicas(r => Math.max(0, r - 1))}
                  className="w-10 h-10 rounded-xl bg-[#193247] hover:bg-[#234562] text-xl font-bold text-gray-100 flex items-center justify-center transition-colors"
                >
                  -
                </button>
                <div className="text-center">
                  <span className="text-3xl font-black text-rose-400 font-mono">{replicas}</span>
                  <span className="block text-[10px] text-gray-400 uppercase tracking-wider mt-0.5">Pods Desejados</span>
                </div>
                <button
                  onClick={() => setReplicas(r => r + 1)}
                  className="w-10 h-10 rounded-xl bg-[#193247] hover:bg-[#234562] text-xl font-bold text-gray-100 flex items-center justify-center transition-colors"
                >
                  +
                </button>
              </div>

              <button
                onClick={handleScale}
                disabled={isScaling || !activeCluster}
                className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 disabled:bg-gray-700 text-white font-bold rounded-lg text-xs shadow-lg shadow-rose-900/40 transition-all flex items-center justify-center gap-2"
              >
                {isScaling ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sliders className="w-4 h-4" />}
                <span>Aplicar Escalonamento (kubectl scale)</span>
              </button>
            </div>
          )}

          {/* CONFIG TAB */}
          {activeTab === 'config' && (
            <div className="space-y-4">
              <h5 className="text-xs font-bold text-gray-300">Entradas e Configurações Declaradas:</h5>
              {configInfo?.entries && Object.keys(configInfo.entries).length > 0 ? (
                <div className="space-y-3">
                  {Object.entries(configInfo.entries).map(([key, val]: any) => (
                    <div key={key} className="bg-[#0b1520] border border-[#1b3248] rounded-xl p-4">
                      <div className="flex justify-between items-center border-b border-[#182b3d] pb-2 mb-2">
                        <span className="font-mono text-xs font-bold text-amber-400">{key}</span>
                        <span className="text-[10px] text-gray-500 font-mono">{(String(val)).length} bytes</span>
                      </div>
                      <pre className="font-mono text-xs text-gray-300 whitespace-pre-wrap overflow-x-auto select-text leading-relaxed">
                        {String(val)}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 bg-[#0d1c2a] border border-[#1e3b56] rounded-xl text-xs text-gray-400">
                  {nodeData.keys && Object.keys(nodeData.keys).length > 0 ? (
                    <div className="space-y-2">
                      {Object.entries(nodeData.keys).map(([k, v]) => (
                        <div key={k} className="flex justify-between bg-[#132536] p-2 rounded font-mono text-xs">
                          <span className="text-amber-400">{k}</span>
                          <span className="text-gray-300">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span>Nenhum dado de configuração específico encontrado para este componente.</span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-[#0d1a27] border-t border-[#1b3247] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold text-xs transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
