import React, { useState } from 'react';
import { X, Server, Plus, Trash2, RefreshCw, CheckCircle, AlertTriangle } from 'lucide-react';
import { ClusterInfo } from '../types';

interface ClusterModalProps {
  isOpen: boolean;
  onClose: () => void;
  clusters: ClusterInfo[];
  activeCluster: string | null;
  onCreateCluster: (name: string, workers: number) => Promise<void>;
  onDeleteCluster: (name: string) => Promise<void>;
  onSelectCluster: (name: string) => void;
}

export const ClusterModal: React.FC<ClusterModalProps> = ({
  isOpen,
  onClose,
  clusters,
  activeCluster,
  onCreateCluster,
  onDeleteCluster,
  onSelectCluster
}) => {
  if (!isOpen) return null;

  const [newClusterName, setNewClusterName] = useState('');
  const [workerCount, setWorkerCount] = useState(1);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClusterName.trim()) return;

    try {
      setIsCreating(true);
      setError(null);
      await onCreateCluster(newClusterName.trim().toLowerCase(), workerCount);
      setNewClusterName('');
      setWorkerCount(1);
    } catch (err: any) {
      setError(err.message || 'Falha ao criar o cluster.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#0b1520] border border-[#1d354b] rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b3247] flex items-center justify-between bg-[#0e1c2b]">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/10 rounded-lg border border-sky-500/20">
              <Server className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100">Gerenciador de Clusters Kubernetes</h3>
              <p className="text-xs text-gray-400">Crie e alterne entre múltiplos clusters Kind locais</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#1a334b] rounded-lg text-gray-400 hover:text-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Create Cluster Form */}
          <form onSubmit={handleCreate} className="p-4 bg-[#0e1c2b] border border-[#1b354d] rounded-xl space-y-3">
            <h4 className="text-xs font-bold text-gray-200 uppercase tracking-wider flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-sky-400" /> Criar Novo Cluster Kind
            </h4>

            {error && (
              <div className="p-3 bg-red-900/30 border border-red-500/50 rounded-lg text-xs text-red-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">Nome do Cluster</label>
                <input
                  type="text"
                  placeholder="ex: lab-k8s, dev-cluster"
                  value={newClusterName}
                  onChange={e => setNewClusterName(e.target.value)}
                  pattern="[a-z0-9-]+"
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-2 text-gray-100 text-xs font-mono outline-none focus:border-sky-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs text-gray-400 mb-1">Worker Nodes</label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={workerCount}
                  onChange={e => setWorkerCount(parseInt(e.target.value) || 0)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-2 text-gray-100 text-xs font-mono outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className={`w-full py-2 px-4 rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                isCreating
                  ? 'bg-sky-800 text-sky-300 cursor-not-allowed'
                  : 'bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-900/30'
              }`}
            >
              {isCreating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Criando cluster no Docker (isso pode levar alguns segundos)...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Criar Cluster</span>
                </>
              )}
            </button>
          </form>

          {/* Existing Clusters List */}
          <div>
            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">
              Clusters Disponíveis ({clusters.length})
            </h4>

            {clusters.length === 0 ? (
              <div className="text-center py-8 bg-[#0a141e] border border-dashed border-[#1e344a] rounded-xl text-gray-500 text-xs">
                Nenhum cluster Kind detectado. Use o formulário acima para criar o primeiro!
              </div>
            ) : (
              <div className="space-y-2">
                {clusters.map(cluster => (
                  <div
                    key={cluster.name}
                    className={`p-3 rounded-xl border flex items-center justify-between transition-all ${
                      cluster.name === activeCluster
                        ? 'bg-[#102436] border-sky-500/60 shadow-lg'
                        : 'bg-[#0d1a27] border-[#182d40] hover:border-[#264562]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg ${cluster.name === activeCluster ? 'bg-sky-500/20 text-sky-400' : 'bg-gray-800 text-gray-400'}`}>
                        <Server className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h5 className="font-bold text-xs text-gray-100">{cluster.name}</h5>
                          {cluster.name === activeCluster && (
                            <span className="px-2 py-0.5 bg-sky-500/20 text-sky-300 text-[9px] rounded-full font-bold">
                              ATIVO
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">
                          Contexto: <span className="font-mono text-gray-300">{cluster.context}</span> • Status: <span className="text-emerald-400 font-medium">{cluster.status}</span> • Nós: {cluster.nodes.length}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {cluster.name !== activeCluster && (
                        <button
                          onClick={() => onSelectCluster(cluster.name)}
                          className="px-3 py-1 bg-[#162a3c] hover:bg-[#1e3a53] text-gray-200 text-xs font-semibold rounded-lg border border-[#23425f] transition-all"
                        >
                          Ativar
                        </button>
                      )}
                      <button
                        onClick={() => {
                          if (confirm(`Tem certeza que deseja excluir o cluster '${cluster.name}'?`)) {
                            onDeleteCluster(cluster.name);
                          }
                        }}
                        className="p-1.5 hover:bg-red-900/30 text-gray-400 hover:text-red-400 rounded-lg transition-colors"
                        title="Excluir cluster"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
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
