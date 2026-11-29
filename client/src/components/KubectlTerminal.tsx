import React, { useState, useRef, useEffect } from 'react';
import {
  Terminal,
  ChevronUp,
  ChevronDown,
  Trash2,
  Send,
  Loader2
} from 'lucide-react';

interface TerminalEntry {
  id: string;
  input: string;
  executedCommand: string;
  stdout: string;
  stderr: string;
  ok: boolean;
  durationMs?: number;
}

interface KubectlTerminalProps {
  activeCluster: string | null;
}

const QUICK_COMMANDS = [
  { label: 'get pods -A', cmd: 'kubectl get pods -A' },
  { label: 'get svc -A', cmd: 'kubectl get svc -A' },
  { label: 'get nodes', cmd: 'kubectl get nodes -o wide' },
  { label: 'get ns', cmd: 'kubectl get ns' },
  { label: 'audits', cmd: 'kubectl get cm -n sandbox-audit' },
  { label: 'events', cmd: 'kubectl get events -A --sort-by=.lastTimestamp' },
  { label: 'ollama list', cmd: 'ollama list' }
];

export const KubectlTerminal: React.FC<KubectlTerminalProps> = ({ activeCluster }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [autoContext, setAutoContext] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [entries, setEntries] = useState<TerminalEntry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const outputEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isExpanded) {
      outputEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      inputRef.current?.focus();
    }
  }, [entries, isExpanded]);

  const executeCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed || isRunning) return;

    if (trimmed === 'clear' || trimmed === 'cls') {
      setEntries([]);
      setInput('');
      return;
    }

    setIsExpanded(true);
    setIsRunning(true);
    setInput('');
    setHistory(prev => [trimmed, ...prev.filter(c => c !== trimmed)].slice(0, 50));
    setHistoryIdx(-1);

    try {
      const res = await fetch('/api/terminal/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: trimmed,
          cluster: activeCluster,
          autoContext
        })
      });
      const data = await res.json();

      if (!res.ok) {
        setEntries(prev => [
          ...prev,
          {
            id: `${Date.now()}`,
            input: trimmed,
            executedCommand: trimmed,
            stdout: '',
            stderr: data.error || 'Erro ao executar comando.',
            ok: false
          }
        ]);
      } else {
        setEntries(prev => [
          ...prev,
          {
            id: `${Date.now()}`,
            input: trimmed,
            executedCommand: data.executedCommand || trimmed,
            stdout: data.stdout || '',
            stderr: data.stderr || '',
            ok: Boolean(data.ok),
            durationMs: data.durationMs
          }
        ]);
      }
    } catch (err: any) {
      setEntries(prev => [
        ...prev,
        {
          id: `${Date.now()}`,
          input: trimmed,
          executedCommand: trimmed,
          stdout: '',
          stderr: `Erro de conexão com o backend: ${err.message}`,
          ok: false
        }
      ]);
    } finally {
      setIsRunning(false);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      executeCommand(input);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    }
  };

  return (
    <footer className="bg-[#070f17] border-t border-[#1b3146] z-30 flex flex-col shrink-0">
      {/* Footer Terminal Header Bar */}
      <div className="h-9 px-4 flex items-center justify-between gap-3 bg-[#0a1521] select-none">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setIsExpanded(prev => !prev)}
            className="flex items-center gap-1.5 text-xs font-bold text-gray-200 hover:text-sky-300 transition-colors cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Terminal kubectl</span>
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
            )}
          </button>

          {activeCluster && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              context: kind-{activeCluster}
            </span>
          )}

          {/* Quick Command Chips */}
          <div className="hidden md:flex items-center gap-1.5 overflow-x-auto">
            {QUICK_COMMANDS.map(item => (
              <button
                key={item.label}
                onClick={() => executeCommand(item.cmd)}
                disabled={isRunning}
                className="px-2 py-0.5 text-[10px] font-mono bg-[#112233] hover:bg-[#19334d] text-gray-300 hover:text-white border border-[#1f3b56] rounded transition-colors cursor-pointer whitespace-nowrap"
                title={item.cmd}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <label className="flex items-center gap-1.5 text-[10px] text-gray-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoContext}
              onChange={e => setAutoContext(e.target.checked)}
              className="rounded border-gray-600"
            />
            <span>Auto --context</span>
          </label>

          {entries.length > 0 && (
            <button
              onClick={() => setEntries([])}
              title="Limpar terminal"
              className="p-1 text-gray-400 hover:text-rose-400 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expanded Terminal Body */}
      {isExpanded && (
        <div className="h-60 flex flex-col bg-[#04090f] border-t border-[#15283a]">
          {/* Output Scroll Area */}
          <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] space-y-2.5 select-text">
            {entries.length === 0 ? (
              <div className="text-gray-500">
                Terminal embarcado pronto. Digite comandos como{' '}
                <span className="text-emerald-400">kubectl get pods -A</span>,{' '}
                <span className="text-emerald-400">kubectl logs deployment/rabbitmq-broker -n messaging</span>,{' '}
                <span className="text-sky-400">kind get clusters</span> ou{' '}
                <span className="text-amber-300">clear</span>.
              </div>
            ) : (
              entries.map(entry => (
                <div key={entry.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sky-300">
                    <span className="font-bold">
                      <span className="text-emerald-400 mr-1.5">$</span>
                      {entry.executedCommand}
                    </span>
                    {entry.durationMs !== undefined && (
                      <span className={`text-[10px] ${entry.ok ? 'text-gray-500' : 'text-rose-400'}`}>
                        {entry.ok ? 'OK' : 'ERR'} • {entry.durationMs}ms
                      </span>
                    )}
                  </div>
                  {entry.stdout && (
                    <pre className="text-gray-200 whitespace-pre-wrap leading-relaxed pl-3 border-l border-[#1a334a]">
                      {entry.stdout}
                    </pre>
                  )}
                  {entry.stderr && (
                    <pre className="text-rose-400 whitespace-pre-wrap leading-relaxed pl-3 border-l border-rose-500/40">
                      {entry.stderr}
                    </pre>
                  )}
                </div>
              ))
            )}
            <div ref={outputEndRef} />
          </div>

          {/* Prompt Input Bar */}
          <div className="px-3 py-2 bg-[#08121c] border-t border-[#162a3d] flex items-center gap-2 font-mono text-xs">
            <span className="text-emerald-400 font-bold select-none">
              {activeCluster ? `kind-${activeCluster}` : 'k8s'} $
            </span>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isRunning}
              placeholder="kubectl get pods -A"
              className="flex-1 bg-transparent text-gray-100 placeholder-gray-600 outline-none"
            />
            <button
              onClick={() => executeCommand(input)}
              disabled={isRunning || !input.trim()}
              className="flex items-center gap-1 px-2.5 py-1 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white rounded text-[11px] font-bold transition-colors cursor-pointer"
            >
              {isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
              <span>Executar</span>
            </button>
          </div>
        </div>
      )}
    </footer>
  );
};
