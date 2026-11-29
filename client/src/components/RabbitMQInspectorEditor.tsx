import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Search,
  Eye,
  EyeOff,
  Copy,
  Check,
  Link2,
  Shield,
  UserCheck,
  FolderTree,
  GitBranch,
  Inbox
} from 'lucide-react';
import {
  RabbitVhostItem,
  RabbitUserItem,
  RabbitExchangeItem,
  RabbitQueueItem,
  RabbitPolicyItem
} from '../types';

interface RabbitMQInspectorEditorProps {
  formData: any;
  onChangeField: (field: string, value: any) => void;
  knownVhosts: string[];
  knownExchanges: string[];
}

export function normalizeRabbitVhosts(data: any): RabbitVhostItem[] {
  if (Array.isArray(data.vhosts) && data.vhosts.length > 0) return data.vhosts;
  return [
    {
      id: 'vh-legacy-1',
      name: data.vhostName || '/app',
      description: data.description || '',
      defaultQueueType: data.defaultQueueType || 'quorum',
      tracing: Boolean(data.tracing)
    }
  ];
}

export function normalizeRabbitUsers(data: any): RabbitUserItem[] {
  if (Array.isArray(data.users) && data.users.length > 0) return data.users;
  const rawTags = String(data.tags ?? 'management');
  const inferredRole: RabbitUserItem['role'] =
    rawTags.includes('administrator')
      ? 'administrator'
      : rawTags.includes('monitoring')
      ? 'monitoring'
      : rawTags.includes('policymaker')
      ? 'policymaker'
      : rawTags.includes('management')
      ? 'management'
      : 'app';
  return [
    {
      id: 'u-legacy-1',
      username: data.username || 'app-user',
      password: data.password || 'app-password-123',
      role: inferredRole,
      tags: rawTags,
      vhosts: [data.vhost || '/app'],
      configure: inferredRole === 'monitoring' ? '^$' : '.*',
      write: inferredRole === 'monitoring' ? '^$' : '.*',
      read: '.*'
    }
  ];
}

export function normalizeRabbitExchanges(data: any): RabbitExchangeItem[] {
  if (Array.isArray(data.exchanges) && data.exchanges.length > 0) return data.exchanges;
  return [
    {
      id: 'ex-legacy-1',
      name: data.exchangeName || data.name || 'app.events',
      vhost: data.vhost || '/app',
      exchangeType: data.exchangeType || 'topic',
      durable: data.durable !== false,
      autoDelete: Boolean(data.autoDelete)
    }
  ];
}

export function normalizeRabbitQueues(data: any): RabbitQueueItem[] {
  if (Array.isArray(data.queues) && data.queues.length > 0) return data.queues;
  return [
    {
      id: 'q-legacy-1',
      name: data.queueName || data.name || 'app.queue',
      vhost: data.vhost || '/app',
      queueType: data.queueType || 'quorum',
      durable: data.durable !== false,
      bindings: data.routingKey
        ? [{ id: 'b-legacy-1', exchange: data.bindExchange || '', routingKey: data.routingKey }]
        : [],
      deadLetterExchange: data.deadLetterExchange || '',
      deadLetterRoutingKey: data.deadLetterRoutingKey || '',
      messageTtl: Number(data.messageTtl) || 0
    }
  ];
}

export function normalizeRabbitPolicies(data: any): RabbitPolicyItem[] {
  if (Array.isArray(data.policies) && data.policies.length > 0) return data.policies;
  return [
    {
      id: 'pol-legacy-1',
      name: data.policyName || data.name || 'app-policy',
      vhost: data.vhost || '/app',
      pattern: data.pattern || '^app\\.',
      applyTo: data.applyTo || 'queues',
      priority: Number(data.priority) || 0,
      definition: data.definition || { 'message-ttl': 60000 }
    }
  ];
}

export const RabbitMQInspectorEditor: React.FC<RabbitMQInspectorEditorProps> = ({
  formData,
  onChangeField,
  knownVhosts,
  knownExchanges
}) => {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [visiblePass, setVisiblePass] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [vhostDraft, setVhostDraft] = useState<Record<string, string>>({});
  const [defKeyDraft, setDefKeyDraft] = useState<Record<string, string>>({});
  const [defValDraft, setDefValDraft] = useState<Record<string, string>>({});

  const toggleExpand = (id: string) =>
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));

  const isExpanded = (id: string, idx: number) =>
    expanded[id] !== undefined ? expanded[id] : idx === 0;

  const copyVal = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
  };

  const q = search.trim().toLowerCase();
  const vhostSuggestions = Array.from(new Set(['/', '/orders', '/payments', '/app', ...knownVhosts]));
  const exchangeSuggestions = Array.from(new Set([...knownExchanges]));

  // Shared datalists
  const datalists = (
    <>
      <datalist id="rmq-vhosts-datalist">
        {vhostSuggestions.map(v => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="rmq-exchanges-datalist">
        {exchangeSuggestions.map(ex => (
          <option key={ex} value={ex} />
        ))}
      </datalist>
    </>
  );

  // =========================================================================
  // 1. RABBITMQ VHOSTS (MULTI-VHOST)
  // =========================================================================
  if (formData.type === 'rabbitmq-vhost') {
    const vhosts = normalizeRabbitVhosts(formData);
    const filtered = vhosts.filter(
      v => !q || v.name.toLowerCase().includes(q) || (v.description || '').toLowerCase().includes(q)
    );

    const updateVhosts = (next: RabbitVhostItem[]) => onChangeField('vhosts', next);
    const addVhost = () => {
      const id = `vh-${Date.now().toString(36)}`;
      const nextItem: RabbitVhostItem = {
        id,
        name: `/vhost-${vhosts.length + 1}`,
        description: '',
        defaultQueueType: 'quorum',
        tracing: false
      };
      updateVhosts([...vhosts, nextItem]);
      setExpanded(prev => ({ ...prev, [id]: true }));
    };

    return (
      <div className="space-y-3 pt-2 border-t border-[#1c3349]">
        {datalists}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-orange-300 flex items-center gap-1.5">
            <FolderTree className="w-3.5 h-3.5" />
            <span>Virtual Hosts ({vhosts.length})</span>
          </span>
          <button
            type="button"
            onClick={addVhost}
            className="flex items-center gap-1 px-2 py-1 bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 border border-orange-500/40 rounded text-[10px] font-bold cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Novo VHost
          </button>
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar VHosts..."
            className="w-full pl-7 pr-2.5 py-1 bg-[#0b1724] border border-[#1d364f] rounded-lg text-[11px] text-gray-200 outline-none focus:border-orange-500/60"
          />
        </div>

        <div className="space-y-2">
          {filtered.map((vh, idx) => {
            const open = isExpanded(vh.id, idx);
            return (
              <div key={vh.id} className="bg-[#0b1724] border border-[#1e3750] rounded-xl overflow-hidden">
                <div
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#0f1f30] cursor-pointer"
                  onClick={() => toggleExpand(vh.id)}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {open ? <ChevronDown className="w-3.5 h-3.5 text-orange-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
                    <span className="font-mono font-bold text-orange-300 text-xs truncate">{vh.name}</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-gray-300 font-mono">
                      {vh.defaultQueueType}
                    </span>
                  </div>
                  {vhosts.length > 1 && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        updateVhosts(vhosts.filter(x => x.id !== vh.id));
                      }}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                      title="Remover VHost"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="p-2.5 space-y-2 text-[11px]">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Nome do VHost</label>
                        <input
                          type="text"
                          value={vh.name}
                          onChange={e =>
                            updateVhosts(vhosts.map(x => (x.id === vh.id ? { ...x, name: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-orange-300 font-mono outline-none focus:border-orange-400"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Tipo Padrão de Fila</label>
                        <select
                          value={vh.defaultQueueType}
                          onChange={e =>
                            updateVhosts(
                              vhosts.map(x =>
                                x.id === vh.id ? { ...x, defaultQueueType: e.target.value as any } : x
                              )
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        >
                          <option value="quorum">quorum</option>
                          <option value="classic">classic</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-gray-400 mb-0.5 text-[10px]">Descrição</label>
                      <input
                        type="text"
                        value={vh.description || ''}
                        onChange={e =>
                          updateVhosts(vhosts.map(x => (x.id === vh.id ? { ...x, description: e.target.value } : x)))
                        }
                        placeholder="Ex.: Domínio de pedidos"
                        className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-200 outline-none"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-gray-300 cursor-pointer text-[10px]">
                      <input
                        type="checkbox"
                        checked={Boolean(vh.tracing)}
                        onChange={e =>
                          updateVhosts(vhosts.map(x => (x.id === vh.id ? { ...x, tracing: e.target.checked } : x)))
                        }
                      />
                      <span>Ativar Tracing neste VHost</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. RABBITMQ USERS (MULTI-USER + APP/MONITORING + EYE TOGGLE + MULTI-VHOST)
  // =========================================================================
  if (formData.type === 'rabbitmq-user') {
    const users = normalizeRabbitUsers(formData);
    const filtered = users.filter(
      u =>
        !q ||
        u.username.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        u.vhosts.some(v => v.toLowerCase().includes(q))
    );

    const updateUsers = (next: RabbitUserItem[]) => onChangeField('users', next);

    const addUser = (presetRole: RabbitUserItem['role'] = 'app') => {
      const id = `u-${Date.now().toString(36)}`;
      const isMon = presetRole === 'monitoring';
      const nextItem: RabbitUserItem = {
        id,
        username: isMon ? `monitor-${users.length + 1}` : `app-user-${users.length + 1}`,
        password: `${presetRole}-pass-${Math.random().toString(36).slice(2, 6)}`,
        role: presetRole,
        tags: isMon ? 'monitoring' : presetRole === 'app' ? '' : presetRole,
        vhosts: isMon ? vhostSuggestions.slice(0, 2) : [knownVhosts[0] || '/orders'],
        configure: isMon ? '^$' : '.*',
        write: isMon ? '^$' : '.*',
        read: '.*'
      };
      updateUsers([...users, nextItem]);
      setExpanded(prev => ({ ...prev, [id]: true }));
    };

    const handleRoleChange = (userId: string, role: RabbitUserItem['role']) => {
      const roleConfig: Record<RabbitUserItem['role'], { tags: string; configure: string; write: string; read: string }> = {
        app: { tags: '', configure: '.*', write: '.*', read: '.*' },
        monitoring: { tags: 'monitoring', configure: '^$', write: '^$', read: '.*' },
        management: { tags: 'management', configure: '.*', write: '.*', read: '.*' },
        policymaker: { tags: 'policymaker', configure: '.*', write: '.*', read: '.*' },
        administrator: { tags: 'administrator', configure: '.*', write: '.*', read: '.*' }
      };
      const cfg = roleConfig[role];
      updateUsers(users.map(u => (u.id === userId ? { ...u, role, ...cfg } : u)));
    };

    return (
      <div className="space-y-3 pt-2 border-t border-[#1c3349]">
        {datalists}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5" />
            <span>Usuários & Permissões ({users.length})</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => addUser('app')}
              className="flex items-center gap-1 px-2 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 rounded text-[10px] font-bold cursor-pointer"
            >
              <Plus className="w-3 h-3" /> App
            </button>
            <button
              type="button"
              onClick={() => addUser('monitoring')}
              className="flex items-center gap-1 px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/40 rounded text-[10px] font-bold cursor-pointer"
            >
              <Plus className="w-3 h-3" /> Monitor
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar por username, perfil ou VHost..."
            className="w-full pl-7 pr-2.5 py-1 bg-[#0b1724] border border-[#1d364f] rounded-lg text-[11px] text-gray-200 outline-none focus:border-emerald-500/60"
          />
        </div>

        <div className="space-y-2">
          {filtered.map((u, idx) => {
            const open = isExpanded(u.id, idx);
            const isShown = Boolean(visiblePass[u.id]);
            return (
              <div key={u.id} className="bg-[#0b1724] border border-[#1e3750] rounded-xl overflow-hidden">
                <div
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#0f1f30] cursor-pointer"
                  onClick={() => toggleExpand(u.id)}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {open ? <ChevronDown className="w-3.5 h-3.5 text-emerald-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
                    <span className="font-mono font-bold text-emerald-300 text-xs truncate">{u.username}</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded font-mono uppercase ${
                        u.role === 'monitoring'
                          ? 'bg-sky-500/20 text-sky-300'
                          : u.role === 'administrator'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {u.role}
                    </span>
                  </div>
                  {users.length > 1 && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        updateUsers(users.filter(x => x.id !== u.id));
                      }}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                      title="Remover usuário"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="p-2.5 space-y-2.5 text-[11px]">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Username</label>
                        <input
                          type="text"
                          value={u.username}
                          onChange={e =>
                            updateUsers(users.map(x => (x.id === u.id ? { ...x, username: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-emerald-300 font-mono outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Senha (com olhinho)</label>
                        <div className="flex items-center bg-[#132333] border border-[#233d57] rounded px-2 py-1 gap-1">
                          <input
                            type={isShown ? 'text' : 'password'}
                            value={u.password}
                            onChange={e =>
                              updateUsers(users.map(x => (x.id === u.id ? { ...x, password: e.target.value } : x)))
                            }
                            className="w-full bg-transparent text-amber-200 font-mono outline-none text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => setVisiblePass(prev => ({ ...prev, [u.id]: !prev[u.id] }))}
                            className="text-gray-400 hover:text-white cursor-pointer shrink-0"
                            title={isShown ? 'Ocultar senha' : 'Mostrar senha'}
                          >
                            {isShown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyVal(`pass-${u.id}`, u.password)}
                            className="text-gray-400 hover:text-white cursor-pointer shrink-0"
                            title="Copiar senha"
                          >
                            {copiedId === `pass-${u.id}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Perfil (Role)</label>
                        <select
                          value={u.role}
                          onChange={e => handleRoleChange(u.id, e.target.value as RabbitUserItem['role'])}
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        >
                          <option value="app">app (AMQP Aplicação)</option>
                          <option value="monitoring">monitoring (Read-Only / Métricas)</option>
                          <option value="management">management (UI Management)</option>
                          <option value="policymaker">policymaker (Policies)</option>
                          <option value="administrator">administrator (Total)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Tags RabbitMQ</label>
                        <input
                          type="text"
                          value={u.tags}
                          onChange={e =>
                            updateUsers(users.map(x => (x.id === u.id ? { ...x, tags: e.target.value } : x)))
                          }
                          placeholder="ex.: monitoring ou vazio"
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-cyan-200 font-mono outline-none"
                        />
                      </div>
                    </div>

                    {/* Multi-VHost assignment */}
                    <div>
                      <label className="block text-gray-400 mb-1 text-[10px]">VHosts com Acesso ({u.vhosts.length})</label>
                      <div className="flex flex-wrap gap-1 mb-1.5">
                        {u.vhosts.map(vh => (
                          <span
                            key={vh}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 font-mono text-[10px]"
                          >
                            {vh}
                            {u.vhosts.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateUsers(
                                    users.map(x =>
                                      x.id === u.id ? { ...x, vhosts: x.vhosts.filter(v => v !== vh) } : x
                                    )
                                  )
                                }
                                className="text-rose-300 hover:text-rose-200 cursor-pointer"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          list="rmq-vhosts-datalist"
                          value={vhostDraft[u.id] || ''}
                          onChange={e => setVhostDraft(prev => ({ ...prev, [u.id]: e.target.value }))}
                          placeholder="/payments"
                          className="flex-1 bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-amber-300 font-mono text-[10px] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = (vhostDraft[u.id] || '').trim();
                            if (!val) return;
                            if (!u.vhosts.includes(val)) {
                              updateUsers(users.map(x => (x.id === u.id ? { ...x, vhosts: [...x.vhosts, val] } : x)));
                            }
                            setVhostDraft(prev => ({ ...prev, [u.id]: '' }));
                          }}
                          className="px-2 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-bold cursor-pointer"
                        >
                          + VHost
                        </button>
                      </div>
                    </div>

                    {/* Fine-grained regex permissions */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-gray-500 text-[9px]">Configure</label>
                        <input
                          type="text"
                          value={u.configure ?? '.*'}
                          onChange={e =>
                            updateUsers(users.map(x => (x.id === u.id ? { ...x, configure: e.target.value } : x)))
                          }
                          className="w-full bg-[#091420] border border-[#1e354d] rounded px-1.5 py-0.5 text-gray-300 font-mono text-[10px]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-500 text-[9px]">Write</label>
                        <input
                          type="text"
                          value={u.write ?? '.*'}
                          onChange={e =>
                            updateUsers(users.map(x => (x.id === u.id ? { ...x, write: e.target.value } : x)))
                          }
                          className="w-full bg-[#091420] border border-[#1e354d] rounded px-1.5 py-0.5 text-gray-300 font-mono text-[10px]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-500 text-[9px]">Read</label>
                        <input
                          type="text"
                          value={u.read ?? '.*'}
                          onChange={e =>
                            updateUsers(users.map(x => (x.id === u.id ? { ...x, read: e.target.value } : x)))
                          }
                          className="w-full bg-[#091420] border border-[#1e354d] rounded px-1.5 py-0.5 text-gray-300 font-mono text-[10px]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. RABBITMQ EXCHANGES (MULTI-EXCHANGE)
  // =========================================================================
  if (formData.type === 'rabbitmq-exchange') {
    const exchanges = normalizeRabbitExchanges(formData);
    const filtered = exchanges.filter(
      ex =>
        !q ||
        ex.name.toLowerCase().includes(q) ||
        ex.vhost.toLowerCase().includes(q) ||
        ex.exchangeType.toLowerCase().includes(q)
    );

    const updateExchanges = (next: RabbitExchangeItem[]) => onChangeField('exchanges', next);
    const addExchange = () => {
      const id = `ex-${Date.now().toString(36)}`;
      const nextItem: RabbitExchangeItem = {
        id,
        name: `app.exchange.${exchanges.length + 1}`,
        vhost: knownVhosts[0] || '/orders',
        exchangeType: 'topic',
        durable: true,
        autoDelete: false
      };
      updateExchanges([...exchanges, nextItem]);
      setExpanded(prev => ({ ...prev, [id]: true }));
    };

    return (
      <div className="space-y-3 pt-2 border-t border-[#1c3349]">
        {datalists}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-orange-300 flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5" />
            <span>Exchanges ({exchanges.length})</span>
          </span>
          <button
            type="button"
            onClick={addExchange}
            className="flex items-center gap-1 px-2 py-1 bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 border border-orange-500/40 rounded text-[10px] font-bold cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Nova Exchange
          </button>
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar por nome, VHost ou tipo..."
            className="w-full pl-7 pr-2.5 py-1 bg-[#0b1724] border border-[#1d364f] rounded-lg text-[11px] text-gray-200 outline-none focus:border-orange-500/60"
          />
        </div>

        <div className="space-y-2">
          {filtered.map((ex, idx) => {
            const open = isExpanded(ex.id, idx);
            return (
              <div key={ex.id} className="bg-[#0b1724] border border-[#1e3750] rounded-xl overflow-hidden">
                <div
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#0f1f30] cursor-pointer"
                  onClick={() => toggleExpand(ex.id)}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {open ? <ChevronDown className="w-3.5 h-3.5 text-orange-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
                    <span className="font-mono font-bold text-orange-300 text-xs truncate">{ex.name}</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 font-mono">
                      {ex.vhost}
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-cyan-300 font-mono uppercase">
                      {ex.exchangeType}
                    </span>
                  </div>
                  {exchanges.length > 1 && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        updateExchanges(exchanges.filter(x => x.id !== ex.id));
                      }}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="p-2.5 space-y-2 text-[11px]">
                    <div>
                      <label className="block text-gray-400 mb-0.5 text-[10px]">Nome da Exchange</label>
                      <input
                        type="text"
                        value={ex.name}
                        onChange={e =>
                          updateExchanges(exchanges.map(x => (x.id === ex.id ? { ...x, name: e.target.value } : x)))
                        }
                        className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-orange-300 font-mono outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">VHost</label>
                        <input
                          type="text"
                          list="rmq-vhosts-datalist"
                          value={ex.vhost}
                          onChange={e =>
                            updateExchanges(exchanges.map(x => (x.id === ex.id ? { ...x, vhost: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-amber-300 font-mono outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Tipo</label>
                        <select
                          value={ex.exchangeType}
                          onChange={e =>
                            updateExchanges(
                              exchanges.map(x =>
                                x.id === ex.id ? { ...x, exchangeType: e.target.value as any } : x
                              )
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        >
                          <option value="topic">topic</option>
                          <option value="direct">direct</option>
                          <option value="fanout">fanout</option>
                          <option value="headers">headers</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex gap-4 text-[10px]">
                      <label className="flex items-center gap-1.5 text-gray-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ex.durable !== false}
                          onChange={e =>
                            updateExchanges(exchanges.map(x => (x.id === ex.id ? { ...x, durable: e.target.checked } : x)))
                          }
                        />
                        <span>Durable</span>
                      </label>
                      <label className="flex items-center gap-1.5 text-gray-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(ex.autoDelete)}
                          onChange={e =>
                            updateExchanges(exchanges.map(x => (x.id === ex.id ? { ...x, autoDelete: e.target.checked } : x)))
                          }
                        />
                        <span>Auto-Delete</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 4. RABBITMQ QUEUES & EXPLICIT EXCHANGE BINDINGS (MULTI-QUEUE)
  // =========================================================================
  if (formData.type === 'rabbitmq-queue') {
    const queues = normalizeRabbitQueues(formData);
    const filtered = queues.filter(
      item =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.vhost.toLowerCase().includes(q) ||
        item.bindings.some(b => b.exchange.toLowerCase().includes(q) || b.routingKey.toLowerCase().includes(q))
    );

    const updateQueues = (next: RabbitQueueItem[]) => onChangeField('queues', next);
    const addQueue = () => {
      const id = `q-${Date.now().toString(36)}`;
      const nextItem: RabbitQueueItem = {
        id,
        name: `app.queue.${queues.length + 1}`,
        vhost: knownVhosts[0] || '/orders',
        queueType: 'quorum',
        durable: true,
        bindings: [
          {
            id: `b-${Date.now().toString(36)}`,
            exchange: exchangeSuggestions[0] || 'orders.events',
            routingKey: '#'
          }
        ],
        deadLetterExchange: '',
        deadLetterRoutingKey: '',
        messageTtl: 0
      };
      updateQueues([...queues, nextItem]);
      setExpanded(prev => ({ ...prev, [id]: true }));
    };

    return (
      <div className="space-y-3 pt-2 border-t border-[#1c3349]">
        {datalists}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
            <Inbox className="w-3.5 h-3.5" />
            <span>Filas & Vínculos (Bindings) ({queues.length})</span>
          </span>
          <button
            type="button"
            onClick={addQueue}
            className="flex items-center gap-1 px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 rounded text-[10px] font-bold cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Nova Fila
          </button>
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar fila, VHost, exchange ou routing key..."
            className="w-full pl-7 pr-2.5 py-1 bg-[#0b1724] border border-[#1d364f] rounded-lg text-[11px] text-gray-200 outline-none focus:border-cyan-500/60"
          />
        </div>

        <div className="space-y-2">
          {filtered.map((item, idx) => {
            const open = isExpanded(item.id, idx);
            return (
              <div key={item.id} className="bg-[#0b1724] border border-[#1e3750] rounded-xl overflow-hidden">
                <div
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#0f1f30] cursor-pointer"
                  onClick={() => toggleExpand(item.id)}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {open ? <ChevronDown className="w-3.5 h-3.5 text-cyan-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
                    <span className="font-mono font-bold text-cyan-300 text-xs truncate">{item.name}</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 font-mono">
                      {item.vhost}
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 font-mono">
                      {item.bindings.length} link(s)
                    </span>
                  </div>
                  {queues.length > 1 && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        updateQueues(queues.filter(x => x.id !== item.id));
                      }}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="p-2.5 space-y-2.5 text-[11px]">
                    <div>
                      <label className="block text-gray-400 mb-0.5 text-[10px]">Nome da Fila</label>
                      <input
                        type="text"
                        value={item.name}
                        onChange={e =>
                          updateQueues(queues.map(x => (x.id === item.id ? { ...x, name: e.target.value } : x)))
                        }
                        className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-cyan-300 font-mono outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">VHost</label>
                        <input
                          type="text"
                          list="rmq-vhosts-datalist"
                          value={item.vhost}
                          onChange={e =>
                            updateQueues(queues.map(x => (x.id === item.id ? { ...x, vhost: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-amber-300 font-mono outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Tipo</label>
                        <select
                          value={item.queueType}
                          onChange={e =>
                            updateQueues(
                              queues.map(x => (x.id === item.id ? { ...x, queueType: e.target.value as any } : x))
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        >
                          <option value="quorum">quorum</option>
                          <option value="classic">classic</option>
                        </select>
                      </div>
                    </div>

                    {/* Explicit Bindings (Where this queue is linked!) */}
                    <div className="p-2 bg-[#08131f] border border-emerald-500/25 rounded-lg space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-emerald-300 flex items-center gap-1">
                          <Link2 className="w-3 h-3" />
                          <span>Linkada em Exchanges (Bindings)</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQueues(
                              queues.map(x =>
                                x.id === item.id
                                  ? {
                                      ...x,
                                      bindings: [
                                        ...x.bindings,
                                        {
                                          id: `b-${Date.now().toString(36)}`,
                                          exchange: exchangeSuggestions[0] || '',
                                          routingKey: '#'
                                        }
                                      ]
                                    }
                                  : x
                              )
                            )
                          }
                          className="px-1.5 py-0.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 rounded text-[9px] font-bold cursor-pointer"
                        >
                          + Binding
                        </button>
                      </div>

                      {item.bindings.length === 0 ? (
                        <div className="text-[10px] text-gray-500 italic">Nenhum binding — clique em + Binding para vincular a uma Exchange.</div>
                      ) : (
                        item.bindings.map(b => (
                          <div key={b.id} className="flex items-center gap-1">
                            <input
                              type="text"
                              list="rmq-exchanges-datalist"
                              value={b.exchange}
                              placeholder="Exchange (ex: orders.events)"
                              onChange={e =>
                                updateQueues(
                                  queues.map(x =>
                                    x.id === item.id
                                      ? {
                                          ...x,
                                          bindings: x.bindings.map(bi =>
                                            bi.id === b.id ? { ...bi, exchange: e.target.value } : bi
                                          )
                                        }
                                      : x
                                  )
                                )
                              }
                              className="w-1/2 bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-orange-300 font-mono text-[10px] outline-none"
                            />
                            <input
                              type="text"
                              value={b.routingKey}
                              placeholder="routing.key.#"
                              onChange={e =>
                                updateQueues(
                                  queues.map(x =>
                                    x.id === item.id
                                      ? {
                                          ...x,
                                          bindings: x.bindings.map(bi =>
                                            bi.id === b.id ? { ...bi, routingKey: e.target.value } : bi
                                          )
                                        }
                                      : x
                                  )
                                )
                              }
                              className="flex-1 bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-emerald-300 font-mono text-[10px] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateQueues(
                                  queues.map(x =>
                                    x.id === item.id
                                      ? { ...x, bindings: x.bindings.filter(bi => bi.id !== b.id) }
                                      : x
                                  )
                                )
                              }
                              className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {/* DLX & TTL */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[9px]">Dead Letter Ex.</label>
                        <input
                          type="text"
                          list="rmq-exchanges-datalist"
                          value={item.deadLetterExchange || ''}
                          onChange={e =>
                            updateQueues(
                              queues.map(x => (x.id === item.id ? { ...x, deadLetterExchange: e.target.value } : x))
                            )
                          }
                          placeholder="orders.dlx"
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-rose-300 font-mono text-[10px] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[9px]">DLX Routing Key</label>
                        <input
                          type="text"
                          value={item.deadLetterRoutingKey || ''}
                          onChange={e =>
                            updateQueues(
                              queues.map(x => (x.id === item.id ? { ...x, deadLetterRoutingKey: e.target.value } : x))
                            )
                          }
                          placeholder="orders.dead"
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-rose-200 font-mono text-[10px] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[9px]">TTL (ms)</label>
                        <input
                          type="number"
                          min="0"
                          value={item.messageTtl || 0}
                          onChange={e =>
                            updateQueues(
                              queues.map(x =>
                                x.id === item.id ? { ...x, messageTtl: parseInt(e.target.value, 10) || 0 } : x
                              )
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-gray-100 font-mono text-[10px] outline-none"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-gray-300 cursor-pointer text-[10px]">
                      <input
                        type="checkbox"
                        checked={item.durable !== false}
                        onChange={e =>
                          updateQueues(queues.map(x => (x.id === item.id ? { ...x, durable: e.target.checked } : x)))
                        }
                      />
                      <span>Durable (persistir em disco)</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 5. RABBITMQ POLICIES (MULTI-POLICY)
  // =========================================================================
  if (formData.type === 'rabbitmq-policy') {
    const policies = normalizeRabbitPolicies(formData);
    const filtered = policies.filter(
      p =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.vhost.toLowerCase().includes(q) ||
        p.pattern.toLowerCase().includes(q)
    );

    const updatePolicies = (next: RabbitPolicyItem[]) => onChangeField('policies', next);
    const addPolicy = () => {
      const id = `pol-${Date.now().toString(36)}`;
      const nextItem: RabbitPolicyItem = {
        id,
        name: `policy-${policies.length + 1}`,
        vhost: knownVhosts[0] || '/orders',
        pattern: '^orders\\.',
        applyTo: 'queues',
        priority: 1,
        definition: { 'message-ttl': 60000 }
      };
      updatePolicies([...policies, nextItem]);
      setExpanded(prev => ({ ...prev, [id]: true }));
    };

    const addDefEntry = (polId: string, key: string, rawVal: string) => {
      const k = key.trim();
      if (!k) return;
      const v = rawVal.trim();
      const parsed: any =
        v === 'true' ? true : v === 'false' ? false : !Number.isNaN(Number(v)) && v !== '' ? Number(v) : v;
      updatePolicies(
        policies.map(p => (p.id === polId ? { ...p, definition: { ...(p.definition || {}), [k]: parsed } } : p))
      );
    };

    return (
      <div className="space-y-3 pt-2 border-t border-[#1c3349]">
        {datalists}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            <span>Policies ({policies.length})</span>
          </span>
          <button
            type="button"
            onClick={addPolicy}
            className="flex items-center gap-1 px-2 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 rounded text-[10px] font-bold cursor-pointer"
          >
            <Plus className="w-3 h-3" /> Nova Policy
          </button>
        </div>

        <div className="relative">
          <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar policy, VHost ou regex..."
            className="w-full pl-7 pr-2.5 py-1 bg-[#0b1724] border border-[#1d364f] rounded-lg text-[11px] text-gray-200 outline-none focus:border-rose-500/60"
          />
        </div>

        <div className="space-y-2">
          {filtered.map((pol, idx) => {
            const open = isExpanded(pol.id, idx);
            return (
              <div key={pol.id} className="bg-[#0b1724] border border-[#1e3750] rounded-xl overflow-hidden">
                <div
                  className="px-2.5 py-2 flex items-center justify-between gap-2 bg-[#0f1f30] cursor-pointer"
                  onClick={() => toggleExpand(pol.id)}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {open ? <ChevronDown className="w-3.5 h-3.5 text-rose-400" /> : <ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
                    <span className="font-mono font-bold text-rose-300 text-xs truncate">{pol.name}</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 font-mono">
                      {pol.vhost}
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-cyan-300 font-mono truncate max-w-[85px]">
                      {pol.pattern}
                    </span>
                  </div>
                  {policies.length > 1 && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        updatePolicies(policies.filter(x => x.id !== pol.id));
                      }}
                      className="p-1 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {open && (
                  <div className="p-2.5 space-y-2 text-[11px]">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Nome da Policy</label>
                        <input
                          type="text"
                          value={pol.name}
                          onChange={e =>
                            updatePolicies(policies.map(x => (x.id === pol.id ? { ...x, name: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-rose-300 font-mono outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">VHost</label>
                        <input
                          type="text"
                          list="rmq-vhosts-datalist"
                          value={pol.vhost}
                          onChange={e =>
                            updatePolicies(policies.map(x => (x.id === pol.id ? { ...x, vhost: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-amber-300 font-mono outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Pattern (Regex)</label>
                        <input
                          type="text"
                          value={pol.pattern}
                          onChange={e =>
                            updatePolicies(policies.map(x => (x.id === pol.id ? { ...x, pattern: e.target.value } : x)))
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-cyan-300 font-mono outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Apply To</label>
                        <select
                          value={pol.applyTo}
                          onChange={e =>
                            updatePolicies(
                              policies.map(x => (x.id === pol.id ? { ...x, applyTo: e.target.value as any } : x))
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        >
                          <option value="queues">queues</option>
                          <option value="exchanges">exchanges</option>
                          <option value="all">all</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-gray-400 mb-0.5 text-[10px]">Prioridade</label>
                        <input
                          type="number"
                          value={pol.priority}
                          onChange={e =>
                            updatePolicies(
                              policies.map(x =>
                                x.id === pol.id ? { ...x, priority: parseInt(e.target.value, 10) || 0 } : x
                              )
                            )
                          }
                          className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono outline-none"
                        />
                      </div>
                    </div>

                    {/* Definition Key-Value Editor */}
                    <div className="p-2 bg-[#08131f] border border-[#1a334d] rounded-lg space-y-1.5">
                      <div className="flex items-center justify-between gap-1 flex-wrap">
                        <span className="text-[10px] font-bold text-orange-300">Regras (definition)</span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => addDefEntry(pol.id, 'message-ttl', '60000')}
                            className="px-1.5 py-0.5 bg-[#13283d] hover:bg-[#1a3552] rounded text-[9px] text-gray-300 cursor-pointer"
                          >
                            +TTL
                          </button>
                          <button
                            type="button"
                            onClick={() => addDefEntry(pol.id, 'max-length', '10000')}
                            className="px-1.5 py-0.5 bg-[#13283d] hover:bg-[#1a3552] rounded text-[9px] text-gray-300 cursor-pointer"
                          >
                            +MaxLen
                          </button>
                          <button
                            type="button"
                            onClick={() => addDefEntry(pol.id, 'dead-letter-exchange', exchangeSuggestions[0] || 'orders.dlx')}
                            className="px-1.5 py-0.5 bg-[#13283d] hover:bg-[#1a3552] rounded text-[9px] text-gray-300 cursor-pointer"
                          >
                            +DLX
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        {Object.entries(pol.definition || {}).map(([k, v]) => (
                          <div key={k} className="flex items-center justify-between bg-[#132333] px-2 py-0.5 rounded border border-[#233d57] text-[10px] font-mono">
                            <span className="text-orange-300 truncate">{k}</span>
                            <span className="text-gray-200 truncate mx-1">{String(v)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextDef = { ...(pol.definition || {}) };
                                delete nextDef[k];
                                updatePolicies(policies.map(x => (x.id === pol.id ? { ...x, definition: nextDef } : x)));
                              }}
                              className="text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          placeholder="chave (ex: message-ttl)"
                          value={defKeyDraft[pol.id] || ''}
                          onChange={e => setDefKeyDraft(prev => ({ ...prev, [pol.id]: e.target.value }))}
                          className="w-1/2 bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-[10px] font-mono text-gray-100 outline-none"
                        />
                        <input
                          type="text"
                          placeholder="valor"
                          value={defValDraft[pol.id] || ''}
                          onChange={e => setDefValDraft(prev => ({ ...prev, [pol.id]: e.target.value }))}
                          className="flex-1 bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-[10px] font-mono text-gray-100 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            addDefEntry(pol.id, defKeyDraft[pol.id] || '', defValDraft[pol.id] || '');
                            setDefKeyDraft(prev => ({ ...prev, [pol.id]: '' }));
                            setDefValDraft(prev => ({ ...prev, [pol.id]: '' }));
                          }}
                          className="px-2 py-1 bg-orange-600 hover:bg-orange-500 text-white rounded text-[10px] font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
};
