import React from 'react';
import { 
  Server, 
  Plus, 
  FileCode, 
  Rocket, 
  Save, 
  RefreshCw, 
  DownloadCloud,
  AlertCircle,
  Layers,
  Bot,
  History,
  Globe,
  Network,
  Zap
} from 'lucide-react';
import { ClusterInfo } from '../types';

interface HeaderProps {
  clusters: ClusterInfo[];
  activeCluster: string | null;
  onSelectCluster: (name: string) => void;
  onOpenNewCluster: () => void;
  onOpenMultiCluster: () => void;
  onOpenStacksModal: () => void;
  onOpenAiPipeline: () => void;
  onOpenAccessPortal: () => void;
  onOpenAuditModal: () => void;
  onOpenYamlModal: () => void;
  onDeploy: () => void;
  onSave: () => void;
  onClear: () => void;
  onRefreshClusters: () => void;
  onSyncFromCluster: () => void;
  isDeploying: boolean;
  totalResources: number;
  endpointsCount?: number;
  multiClusterLinksCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  clusters,
  activeCluster,
  onSelectCluster,
  onOpenNewCluster,
  onOpenMultiCluster,
  onOpenStacksModal,
  onOpenAiPipeline,
  onOpenAccessPortal,
  onOpenAuditModal,
  onOpenYamlModal,
  onDeploy,
  onSave,
  onClear,
  onRefreshClusters,
  onSyncFromCluster,
  isDeploying,
  totalResources,
  endpointsCount = 0,
  multiClusterLinksCount = 0
}) => {
  return (
    <header className="h-16 bg-[#0c141d] border-b border-[#1b2b3a] px-6 flex items-center justify-between z-20 select-none">
      {/* Brand */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-sky-500/20">
            <Zap className="w-4 h-4 text-gray-950 fill-gray-950" />
          </div>
          <div className="flex flex-col leading-none">
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg font-black tracking-tight text-white">K8S VISUAL</span>
              <span className="text-xs font-extrabold text-sky-400 tracking-widest">SANDBOX</span>
            </div>
            <span className="text-[9px] font-mono text-gray-400 tracking-wider uppercase mt-0.5">
              Kubernetes Architecture & SRE AI
            </span>
          </div>
        </div>
      </div>

      {/* Cluster Switcher & Action Buttons */}
      <div className="flex items-center gap-3">
        {/* Cluster Selector */}
        <div className={`flex items-center bg-[#132230] border rounded-lg p-1 px-2.5 gap-2 transition-colors ${
          activeCluster ? 'border-sky-500/50' : 'border-amber-500/50'
        }`}>
          <Server className={`w-4 h-4 ${activeCluster ? 'text-sky-400' : 'text-amber-400'}`} />
          <div className="flex flex-col">
            <span className="text-[9px] uppercase tracking-wider text-gray-400 font-bold flex items-center gap-1">
              Cluster Ativo
              {!activeCluster && <span className="text-amber-400">• Nenhum</span>}
            </span>
            <select
              value={activeCluster || ''}
              onChange={e => onSelectCluster(e.target.value)}
              className="bg-transparent text-xs font-medium text-gray-100 outline-none cursor-pointer pr-4"
            >
              {clusters.length === 0 ? (
                <option value="" disabled className="bg-[#132230] text-gray-400">
                  Nenhum cluster encontrado
                </option>
              ) : (
                clusters.map(c => (
                  <option key={c.name} value={c.name} className="bg-[#132230] text-gray-100">
                    {c.name} ({c.status})
                  </option>
                ))
              )}
            </select>
          </div>

          <button
            onClick={onRefreshClusters}
            title="Atualizar lista de clusters"
            className="p-1 hover:bg-[#1a2e40] rounded text-gray-400 hover:text-gray-200 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onOpenNewCluster}
            className="flex items-center gap-1 ml-1 px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs font-semibold rounded border border-sky-500/30 transition-all"
            title="Criar novo cluster Kind"
          >
            <Plus className="w-3.5 h-3.5" /> Novo
          </button>
        </div>

        {/* Multi-Cluster Flow Button */}
        <button
          onClick={onOpenMultiCluster}
          className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold rounded-lg border border-emerald-500/40 transition-all cursor-pointer shadow-sm"
          title="Abrir Flow Multi-Cluster (Gateway API / kgateway) para visualizar e conectar clusters"
        >
          <Network className="w-4 h-4 text-emerald-400" />
          <span>Multi-Cluster</span>
          {multiClusterLinksCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-500/25 text-emerald-200 border border-emerald-400/40">
              {multiClusterLinksCount}
            </span>
          )}
        </button>

        {/* Dedicated Stacks Catalog Button */}
        <button
          onClick={onOpenStacksModal}
          className="flex items-center gap-1.5 px-3 py-2 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 text-xs font-bold rounded-lg border border-indigo-500/40 transition-all cursor-pointer"
          title="Abrir catálogo dedicado de Stacks prontas (Observabilidade, Rocket.Chat, RabbitMQ)"
        >
          <Layers className="w-4 h-4 text-indigo-400" />
          <span>Stacks</span>
        </button>

        {/* Embedded AI Pipeline / Plan Button */}
        <button
          onClick={onOpenAiPipeline}
          className="flex items-center gap-1.5 px-3 py-2 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-xs font-bold rounded-lg border border-sky-500/40 transition-all cursor-pointer shadow-sm"
          title="Abrir Agente SRE IA (LangChain + Ollama) com Plan, Implantação e Testes E2E"
        >
          <Bot className="w-4 h-4 text-sky-400" />
          <span>IA Pipeline</span>
        </button>

        {/* Central Access Portal (URLs & Credentials) */}
        <button
          onClick={onOpenAccessPortal}
          className="flex items-center gap-1.5 px-3 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-xs font-bold rounded-lg border border-cyan-500/40 transition-all cursor-pointer shadow-sm"
          title="Abrir Central de Acessos com URLs clicáveis, usuários, senhas e port-forward"
        >
          <Globe className="w-4 h-4 text-cyan-400" />
          <span>Acessos</span>
          {endpointsCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-cyan-500/25 text-cyan-200 border border-cyan-400/40">
              {endpointsCount}
            </span>
          )}
        </button>

        {/* Audit History Button (In-Cluster sandbox-audit) */}
        <button
          onClick={onOpenAuditModal}
          className="flex items-center gap-1.5 px-3 py-2 bg-[#162737] hover:bg-[#1c3348] text-gray-200 text-xs font-semibold rounded-lg border border-[#26435c] transition-all cursor-pointer"
          title="Ver histórico de auditoria gravado no cluster (namespace sandbox-audit)"
        >
          <History className="w-4 h-4 text-emerald-400" />
          <span>Auditoria</span>
        </button>

        {/* Sync from cluster button if cluster is active */}
        {activeCluster && (
          <button
            onClick={onSyncFromCluster}
            className="flex items-center gap-1.5 px-3 py-2 bg-[#162737] hover:bg-[#1c3348] text-gray-200 text-xs font-medium rounded-lg border border-[#26435c] transition-all cursor-pointer"
            title="Sincronizar recursos reais do cluster ativo para o canvas"
          >
            <DownloadCloud className="w-4 h-4 text-sky-400" />
            <span>Sincronizar</span>
          </button>
        )}

        {/* Action Controls */}
        <button
          onClick={onOpenYamlModal}
          className="flex items-center gap-1.5 px-3 py-2 bg-[#162737] hover:bg-[#1c3348] text-gray-200 text-xs font-medium rounded-lg border border-[#26435c] transition-all"
          title="Ver manifestos YAML compilados"
        >
          <FileCode className="w-4 h-4 text-amber-400" />
          <span>Ver YAML</span>
          {totalResources > 0 && (
            <span className="ml-1 px-1.5 py-0.2 bg-amber-400/20 text-amber-300 text-[10px] rounded-full font-mono font-bold">
              {totalResources}
            </span>
          )}
        </button>

        <button
          onClick={onSave}
          className="flex items-center gap-1.5 px-3 py-2 bg-[#162737] hover:bg-[#1c3348] text-gray-200 text-xs font-medium rounded-lg border border-[#26435c] transition-all"
          title="Salvar topologia atual"
        >
          <Save className="w-4 h-4 text-sky-400" />
          <span>Salvar</span>
        </button>

        <button
          onClick={onDeploy}
          disabled={isDeploying || totalResources === 0 || !activeCluster}
          className={`flex items-center gap-2 px-4 py-2 font-bold text-xs rounded-lg shadow-lg transition-all ${
            !activeCluster
              ? 'bg-gray-800 text-gray-500 cursor-not-allowed border border-gray-700'
              : isDeploying || totalResources === 0
              ? 'bg-gray-700 text-gray-400 cursor-not-allowed border border-gray-600'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-900/40 border border-emerald-400/30'
          }`}
          title={
            !activeCluster
              ? 'Nenhum cluster ativo. Crie ou selecione um cluster primeiro.'
              : totalResources === 0
              ? 'Adicione recursos ao canvas para poder fazer o deploy.'
              : 'Aplicar manifestos no cluster ativo'
          }
        >
          {isDeploying ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-white" />
              <span>Aplicando...</span>
            </>
          ) : !activeCluster ? (
            <>
              <AlertCircle className="w-4 h-4 text-amber-500" />
              <span>Sem Cluster Ativo</span>
            </>
          ) : (
            <>
              <Rocket className="w-4 h-4 text-emerald-200" />
              <span>Deploy no Cluster</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
