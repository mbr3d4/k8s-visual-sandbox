import React from 'react';
import { X, CheckCircle2, AlertCircle, Terminal } from 'lucide-react';

interface DeployResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  result: {
    success: boolean;
    cluster?: string;
    output?: string;
    details?: string[];
    error?: string;
  } | null;
}

export const DeployResultModal: React.FC<DeployResultModalProps> = ({
  isOpen,
  onClose,
  result
}) => {
  if (!isOpen || !result) return null;

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-[#0b1520] border border-[#1d354b] rounded-2xl w-full max-w-xl max-h-[80vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b3247] flex items-center justify-between bg-[#0e1c2b]">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg border ${result.success ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border-red-500/20 text-red-400'}`}>
              {result.success ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100">
                {result.success ? 'Deploy Executado com Sucesso!' : 'Erro no Deploy'}
              </h3>
              <p className="text-xs text-gray-400">
                Cluster Alvo: <span className="font-mono text-sky-400 font-semibold">{result.cluster || 'N/A'}</span>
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

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-4">
          {result.error && (
            <div className="p-4 bg-red-950/40 border border-red-500/50 rounded-xl text-xs text-red-200">
              <span className="font-bold block mb-1">Detalhes do Erro:</span>
              <pre className="font-mono text-[11px] whitespace-pre-wrap">{result.error}</pre>
            </div>
          )}

          {result.output && (
            <div>
              <div className="flex items-center gap-2 mb-2 text-xs font-bold text-gray-300">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <span>Saída do Kubectl:</span>
              </div>
              <div className="p-4 bg-[#070e14] border border-[#172b3c] rounded-xl font-mono text-xs text-emerald-300 max-h-60 overflow-y-auto whitespace-pre-wrap">
                {result.output}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-[#0d1a27] border-t border-[#1b3247] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold text-xs transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
