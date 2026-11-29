import React, { useState } from 'react';
import { X, Copy, Download, Check, FileCode } from 'lucide-react';
import { CompilationResult } from '../engine/compiler';

interface YamlModalProps {
  isOpen: boolean;
  onClose: () => void;
  compilationResult: CompilationResult;
}

export const YamlModal: React.FC<YamlModalProps> = ({
  isOpen,
  onClose,
  compilationResult
}) => {
  if (!isOpen) return null;

  const [activeTab, setActiveTab] = useState<'k8s' | 'kind'>('k8s');
  const [copied, setCopied] = useState(false);

  const currentYaml = activeTab === 'k8s' ? compilationResult.yaml : (compilationResult.kindClusterConfig || '# Nenhum cluster customizado configurado.');

  const handleCopy = () => {
    navigator.clipboard.writeText(currentYaml);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const filename = activeTab === 'k8s' ? 'k8s-manifests.yaml' : 'kind-cluster-config.yaml';
    const blob = new Blob([currentYaml], { type: 'text/yaml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#0b1520] border border-[#1d354b] rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b3247] flex items-center justify-between bg-[#0e1c2b]">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500/10 rounded-lg border border-amber-500/20">
              <FileCode className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100">Manifestos Kubernetes Gerados</h3>
              <p className="text-xs text-gray-400">Compilado em tempo real a partir da topologia visual</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 hover:bg-[#1a334b] rounded-lg text-gray-400 hover:text-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs and Actions */}
        <div className="px-6 py-2.5 bg-[#0a141e] border-b border-[#1b3247] flex items-center justify-between">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab('k8s')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'k8s'
                  ? 'bg-sky-500 text-gray-950 shadow-md'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              Recursos K8s ({compilationResult.summary.total})
            </button>
            <button
              onClick={() => setActiveTab('kind')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'kind'
                  ? 'bg-sky-500 text-gray-950 shadow-md'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
              }`}
            >
              Configuração Kind (Cluster)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 text-xs font-semibold rounded-lg border border-[#23425f] transition-all"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado!' : 'Copiar'}</span>
            </button>
            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 text-xs font-semibold rounded-lg border border-[#23425f] transition-all"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>Baixar .yaml</span>
            </button>
          </div>
        </div>

        {/* YAML Code Area */}
        <div className="flex-1 overflow-auto p-6 bg-[#070e14]">
          <pre className="font-mono text-xs text-emerald-300 leading-relaxed whitespace-pre-wrap select-text">
            {currentYaml || '# Adicione e conecte componentes no canvas para gerar os manifestos.'}
          </pre>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-[#0d1a27] border-t border-[#1b3247] flex justify-between items-center text-xs text-gray-400">
          <span>
            {compilationResult.summary.deployments} Deployments • {compilationResult.summary.services} Services • {compilationResult.summary.configMaps} ConfigMaps • {compilationResult.summary.secrets} Secrets
            {compilationResult.summary.messaging > 0 && ` • ${compilationResult.summary.messaging} RabbitMQ`}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
