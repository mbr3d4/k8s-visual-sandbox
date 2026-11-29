import React, { useState } from 'react';
import {
  X,
  Activity,
  MessageSquare,
  Radio,
  Sparkles,
  Plus,
  RefreshCw,
  Layers,
  CheckCircle2
} from 'lucide-react';
import { AVAILABLE_STACKS } from '../engine/stacks';
import { StackTemplate } from '../types';

interface StacksModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyStack: (stackId: string, mode: 'add' | 'replace') => void;
  activeCluster: string | null;
}

const accentStyles: Record<StackTemplate['accentColor'], { border: string; badge: string; iconBg: string }> = {
  amber: {
    border: 'border-amber-500/30 hover:border-amber-400/70',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    iconBg: 'bg-amber-500/15 text-amber-400 border-amber-500/30'
  },
  rose: {
    border: 'border-rose-500/30 hover:border-rose-400/70',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    iconBg: 'bg-rose-500/15 text-rose-400 border-rose-500/30'
  },
  orange: {
    border: 'border-orange-500/30 hover:border-orange-400/70',
    badge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    iconBg: 'bg-orange-500/15 text-orange-400 border-orange-500/30'
  },
  sky: {
    border: 'border-sky-500/30 hover:border-sky-400/70',
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    iconBg: 'bg-sky-500/15 text-sky-400 border-sky-500/30'
  },
  emerald: {
    border: 'border-emerald-500/30 hover:border-emerald-400/70',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    iconBg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
  }
};

const getStackIcon = (category: StackTemplate['category']) => {
  switch (category) {
    case 'observability':
      return <Activity className="w-5 h-5" />;
    case 'chatops':
      return <MessageSquare className="w-5 h-5" />;
    case 'messaging':
      return <Radio className="w-5 h-5" />;
    case 'combo':
      return <Sparkles className="w-5 h-5" />;
  }
};

export const StacksModal: React.FC<StacksModalProps> = ({
  isOpen,
  onClose,
  onApplyStack,
  activeCluster
}) => {
  const [filter, setFilter] = useState<'all' | StackTemplate['category']>('all');

  if (!isOpen) return null;

  const filtered = AVAILABLE_STACKS.filter(s => filter === 'all' || s.category === filter);

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-[#0b1520] border border-[#1d354b] rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b3247] flex items-center justify-between bg-[#0e1c2b]">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/15 rounded-xl border border-indigo-500/35 text-indigo-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100">Catálogo de Stacks & Blueprints</h3>
              <p className="text-xs text-gray-400">
                Adicione stacks completas ao canvas com auto-conexão inteligente.
                {activeCluster && (
                  <span className="ml-1 text-sky-400 font-mono">Cluster: {activeCluster}</span>
                )}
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

        {/* Filter Bar */}
        <div className="px-6 py-3 bg-[#0a141e] border-b border-[#1b3247] flex items-center justify-between gap-4 flex-wrap">
          <div className="flex gap-1.5 flex-wrap">
            {[
              { id: 'all', label: 'Todas as Stacks' },
              { id: 'observability', label: 'Observabilidade' },
              { id: 'chatops', label: 'ChatOps (Rocket.Chat)' },
              { id: 'messaging', label: 'Mensageria (RabbitMQ)' },
              { id: 'combo', label: 'Combos Integrados' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  filter === tab.id
                    ? 'bg-sky-500 text-gray-950 font-bold shadow-sm'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-gray-400">
            Dica: use <b className="text-emerald-300">+ Adicionar</b> para combinar várias stacks no mesmo cluster
          </span>
        </div>

        {/* Cards Grid */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#070f17]">
          {filtered.map(stack => {
            const style = accentStyles[stack.accentColor];
            return (
              <div
                key={stack.id}
                className={`p-5 bg-[#0d1c2a] border rounded-2xl flex flex-col justify-between transition-all shadow-lg ${style.border}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`p-2.5 rounded-xl border ${style.iconBg}`}>
                        {getStackIcon(stack.category)}
                      </div>
                      <div>
                        <span className={`inline-block text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border mb-1 ${style.badge}`}>
                          {stack.badge}
                        </span>
                        <h4 className="font-bold text-sm text-gray-100 leading-tight">{stack.name}</h4>
                        <p className="text-[11px] text-gray-400 mt-0.5">{stack.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-gray-400 bg-[#132536] px-2 py-0.5 rounded border border-[#1f3b54] shrink-0">
                      {stack.resourceCount} cards
                    </span>
                  </div>

                  <p className="text-xs text-gray-300 mt-3 leading-relaxed">
                    {stack.description}
                  </p>

                  {/* Highlights */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {stack.highlights.map(item => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 bg-[#122536] text-gray-200 rounded-md border border-[#1e3a54]"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        {item}
                      </span>
                    ))}
                  </div>

                  <div className="mt-3 text-[10px] font-mono text-gray-500 flex items-center justify-between border-t border-[#162d42] pt-2.5">
                    <span>Namespace: <b className="text-gray-300">{stack.namespace}</b></span>
                    <span>Portas: <b className="text-sky-300">{stack.ports.join(', ')}</b></span>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => {
                      onApplyStack(stack.id, 'add');
                      onClose();
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-emerald-950/50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar ao Canvas</span>
                  </button>
                  <button
                    onClick={() => {
                      onApplyStack(stack.id, 'replace');
                      onClose();
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 bg-[#162a3d] hover:bg-[#1e3850] text-gray-200 border border-[#274664] rounded-lg text-xs font-semibold transition-all cursor-pointer"
                    title="Substituir os workloads atuais no canvas mantendo os nós do cluster"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                    <span>Substituir</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
