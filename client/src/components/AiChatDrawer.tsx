import React, { useState, useRef, useEffect } from 'react';
import { Bot, ChevronUp, ChevronDown, Send, Loader2, Trash2, Sparkles, Rocket } from 'lucide-react';
import { Node, Edge } from 'reactflow';
import { CardAdvisoryAction } from '../types';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  executedCommand?: string;
  terminalOutput?: string;
  actionsCount?: number;
  source?: string;
  timestamp: string;
}

interface AiChatDrawerProps {
  activeCluster: string | null;
  nodes: Node[];
  edges: Edge[];
  onExecuteActions: (actions: CardAdvisoryAction[]) => void;
  onOpenAdvisor: () => void;
  onOpenPipeline: () => void;
}

const QUICK_PROMPTS = [
  { label: 'Ver Pods', prompt: 'Mostre os pods rodando no cluster' },
  { label: 'Status kgateway', prompt: 'Mostre o status dos gateways e httproutes do cluster' },
  { label: 'Eventos', prompt: 'Mostre os últimos eventos do cluster' },
  { label: 'Instalar Observabilidade', prompt: 'Quero que instale a stack de observabilidade no meu cluster' },
  { label: 'Instalar ChatOps', prompt: 'Instale a stack de ChatOps (Rocket.Chat + MongoDB)' },
  { label: 'Aplicar no Cluster', prompt: 'Aplicar no cluster rodando o pipeline IA' }
];

export const AiChatDrawer: React.FC<AiChatDrawerProps> = ({
  activeCluster,
  nodes,
  edges,
  onExecuteActions,
  onOpenAdvisor,
  onOpenPipeline
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isExpanded) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [messages, isExpanded]);

  const sendMessage = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || isSending) return;

    setIsExpanded(true);
    setInput('');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString()
    };
    setMessages(prev => [...prev, userMsg]);
    setIsSending(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cluster: activeCluster,
          message: trimmed,
          nodes,
          edges
        })
      });
      const data = await res.json();

      if (Array.isArray(data.actions) && data.actions.length > 0) {
        onExecuteActions(data.actions);
      }
      if (data.clientCommand === 'open-advisor') {
        onOpenAdvisor();
      } else if (data.clientCommand === 'open-pipeline') {
        onOpenPipeline();
      }

      setMessages(prev => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'Pronto!',
          executedCommand: data.executedCommand || undefined,
          terminalOutput: data.terminalOutput || undefined,
          actionsCount: (data.actions || []).length,
          source: data.source || 'motor',
          timestamp: new Date().toLocaleTimeString()
        }
      ]);
    } catch (err: any) {
      setMessages(prev => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `Erro ao comunicar com o Chat IA: ${err.message}`,
          timestamp: new Date().toLocaleTimeString()
        }
      ]);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="bg-[#08131e] border-t border-[#18334b] text-xs select-none shrink-0">
      {/* Collapsible Header Bar (mirrors KubectlTerminal aesthetic) */}
      <div className="h-9 px-3 flex items-center justify-between gap-2 bg-[#0a1927]">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setIsExpanded(v => !v)}
            className="flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 font-bold text-[11px] shrink-0 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5 text-cyan-400" />
            <span>Chat Inteligente IA</span>
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>

          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25 shrink-0">
            {activeCluster ? `cluster: ${activeCluster}` : 'canvas local'}
          </span>

          <div className="hidden md:flex items-center gap-1">
            {QUICK_PROMPTS.map(q => (
              <button
                key={q.label}
                onClick={() => sendMessage(q.prompt)}
                disabled={isSending}
                className="px-2 py-0.5 bg-[#102436] hover:bg-[#17354f] disabled:opacity-40 text-gray-300 hover:text-cyan-200 rounded border border-[#1d3c57] text-[10px] whitespace-nowrap transition-colors cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {messages.length > 0 && (
            <button
              onClick={() => setMessages([])}
              className="p-1 text-gray-400 hover:text-rose-300 transition-colors cursor-pointer"
              title="Limpar conversa"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Chat Body */}
      {isExpanded && (
        <div className="h-56 flex flex-col bg-[#060f18] border-t border-[#142c42]">
          <div className="flex-1 overflow-y-auto p-3 space-y-2 select-text">
            {messages.length === 0 ? (
              <div className="text-gray-400 text-[11px] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>
                  Peça em linguagem natural para criar recursos no canvas: ex.{' '}
                  <span className="text-cyan-300 font-mono">
                    "quero que instale a stack de observabilidade no meu cluster"
                  </span>{' '}
                  ou{' '}
                  <span className="text-cyan-300 font-mono">
                    "crie um pod de teste para o rabbitmq e conecte no kgateway"
                  </span>
                  .
                </span>
              </div>
            ) : (
              messages.map(m => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] px-3 py-2 rounded-xl text-[11px] leading-relaxed space-y-1 ${
                      m.role === 'user'
                        ? 'bg-sky-600/25 border border-sky-500/40 text-sky-100'
                        : 'bg-[#0d1f30] border border-[#1a3a56] text-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[9px] text-gray-400 font-mono">
                      <span>{m.role === 'user' ? 'Você' : `Agente IA (${m.source || 'motor'})`}</span>
                      <span>{m.timestamp}</span>
                    </div>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                    {m.executedCommand && (
                      <div className="text-[10px] font-mono text-cyan-300/90 bg-[#07111b] px-2 py-1 rounded border border-[#16324a]">
                        $ {m.executedCommand}
                      </div>
                    )}
                    {m.terminalOutput && (
                      <pre className="p-2 bg-[#040a10] border border-[#142c42] rounded-lg font-mono text-[10px] text-emerald-300 max-h-40 overflow-auto whitespace-pre">
                        {m.terminalOutput}
                      </pre>
                    )}
                    {m.role === 'assistant' && (m.actionsCount || 0) > 0 && (
                      <div className="pt-1 flex items-center gap-2">
                        <span className="text-[10px] text-emerald-300 font-semibold">
                          ✓ {m.actionsCount} ação(ões) executada(s) no canvas
                        </span>
                        <button
                          onClick={onOpenPipeline}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded text-[10px] font-bold cursor-pointer"
                        >
                          <Rocket className="w-3 h-3" />
                          <span>Aplicar no Cluster</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={e => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="px-3 py-2 bg-[#081522] border-t border-[#142c42] flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder='Ex: "quero que instale a stack de observabilidade no meu cluster" ou "crie um pod de teste e conecte no kgateway"...'
              disabled={isSending}
              className="flex-1 bg-[#0c1d2e] border border-[#1d3b56] focus:border-cyan-400 rounded-lg px-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-gray-950 font-bold rounded-lg text-xs transition-colors cursor-pointer"
            >
              {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Enviar</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
