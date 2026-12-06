import { ChatOllama } from '@langchain/ollama';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { StringOutputParser } from '@langchain/core/output_parsers';
import { stripThinkTags } from './utils.js';

export function getConfig() {
  return {
    enabled: process.env.AI_ENABLED !== 'false',
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    model: process.env.OLLAMA_MODEL || 'qwen38-davidau-iq2m',
    temperature: Number(process.env.OLLAMA_TEMPERATURE ?? 0.1),
    numCtx: Number(process.env.OLLAMA_NUM_CTX ?? 8192),
    timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS ?? 120000)
  };
}

export async function getStatus() {
  const cfg = this.getConfig();
  if (!cfg.enabled) {
    return { ...cfg, online: false, modelAvailable: false, availableModels: [], reason: 'AI_ENABLED=false' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${cfg.baseUrl}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return { ...cfg, online: false, modelAvailable: false, availableModels: [], reason: `HTTP ${res.status}` };
    }

    const data = await res.json();
    const models = (data.models || []).map(m => m.name);
    const modelAvailable = models.some(
      m => m === cfg.model || m === `${cfg.model}:latest` || m.startsWith(`${cfg.model}:`)
    );

    return {
      ...cfg,
      online: true,
      modelAvailable,
      availableModels: models
    };
  } catch (err) {
    return {
      ...cfg,
      online: false,
      modelAvailable: false,
      availableModels: [],
      reason: err.message
    };
  }
}

export function createLlm() {
  const cfg = this.getConfig();
  return new ChatOllama({
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    temperature: cfg.temperature,
    numCtx: cfg.numCtx
  });
}

export function summarizeLlmTelemetry(interactions = [], { model = null, baseUrl = null, suggestionOrigin = null } = {}) {
  const list = Array.isArray(interactions) ? interactions : [];
  const invoked = list.some(i => Boolean(i.invoked));
  const responded = list.some(i => Boolean(i.responded));
  const validJson = list.length > 0 && list.some(i => i.validJson === true);
  const timedOut = list.some(i => Boolean(i.timedOut));
  const fallbackItem = list.find(i => Boolean(i.fallbackTriggered));
  const totalLatencyMs = list.reduce((acc, i) => acc + (Number(i.latencyMs) || 0), 0);
  const totalEstimatedInputTokens = list.reduce((acc, i) => acc + (Number(i.estimatedInputTokens) || 0), 0);
  const totalEstimatedOutputTokens = list.reduce((acc, i) => acc + (Number(i.estimatedOutputTokens) || 0), 0);

  return {
    model: model || list[0]?.model || null,
    baseUrl: baseUrl || list[0]?.baseUrl || null,
    totalCalls: list.length,
    invoked,
    responded,
    validJson,
    timedOut,
    fallbackTriggered: Boolean(fallbackItem),
    fallbackReason: fallbackItem?.fallbackReason || null,
    totalLatencyMs,
    totalEstimatedInputTokens,
    totalEstimatedOutputTokens,
    ...(suggestionOrigin ? { suggestionOrigin } : {}),
    interactions: list
  };
}

export async function invokeLangChain(systemPrompt, userPrompt, log, meta = {}) {
  const cfg = this.getConfig();
  const stage = meta.stage || 'llm-invoke';
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const promptChars = String(systemPrompt || '').length + String(userPrompt || '').length;
  const baseTelemetry = {
    stage,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    startedAt,
    finishedAt: startedAt,
    latencyMs: 0,
    invoked: false,
    responded: false,
    validJson: null,
    timedOut: false,
    fallbackTriggered: false,
    fallbackReason: null,
    error: null,
    promptChars,
    responseChars: 0,
    estimatedInputTokens: Math.ceil(promptChars / 4),
    estimatedOutputTokens: 0,
    promptPreview: String(userPrompt || '').slice(0, 500),
    promptFull: String(userPrompt || '').slice(0, 8192),
    responsePreview: '',
    rawStreamOutput: ''
  };

  const status = await this.getStatus();
  if (!status.online) {
    const reason = `Ollama offline em ${cfg.baseUrl} (${status.reason || 'sem resposta'})`;
    log('warn', `${reason} — seguindo com fallback determinístico do motor.`);
    const telemetry = {
      ...baseTelemetry,
      finishedAt: new Date().toISOString(),
      latencyMs: Date.now() - startMs,
      fallbackTriggered: true,
      fallbackReason: reason
    };
    return { skipped: true, raw: '', reason: 'Ollama offline', telemetry };
  }
  if (!status.modelAvailable) {
    const reason = `Modelo '${cfg.model}' não encontrado no Ollama`;
    log('warn', `${reason} (disponíveis: ${status.availableModels.join(', ')}).`);
    const telemetry = {
      ...baseTelemetry,
      finishedAt: new Date().toISOString(),
      latencyMs: Date.now() - startMs,
      fallbackTriggered: true,
      fallbackReason: reason
    };
    return { skipped: true, raw: '', reason: 'Modelo não encontrado', telemetry };
  }

  const llm = this.createLlm();
  const chain = llm.pipe(new StringOutputParser());
  const messages = [new SystemMessage(systemPrompt), new HumanMessage(userPrompt)];

  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Timeout do agente Ollama (${cfg.timeoutMs}ms)`)), cfg.timeoutMs)
  );

  try {
    const raw = await Promise.race([chain.invoke(messages), timeoutPromise]);
    const cleaned = stripThinkTags(raw);
    const latencyMs = Date.now() - startMs;
    const responseChars = cleaned.length;
    const telemetry = {
      ...baseTelemetry,
      finishedAt: new Date().toISOString(),
      latencyMs,
      invoked: true,
      responded: responseChars > 0,
      responseChars,
      estimatedOutputTokens: Math.ceil(responseChars / 4),
      responsePreview: cleaned.slice(0, 600),
      rawStreamOutput: String(raw || '').slice(0, 16384)
    };
    log(
      'info',
      `📊 [LLMOps/${stage}] model=${cfg.model} invoked=true responded=${telemetry.responded} latency=${latencyMs}ms estTokens=~${telemetry.estimatedInputTokens}in/${telemetry.estimatedOutputTokens}out`
    );
    return { skipped: false, raw: cleaned, telemetry };
  } catch (err) {
    const latencyMs = Date.now() - startMs;
    const timedOut = /timeout|abort|etimedout/i.test(String(err.message || ''));
    const telemetry = {
      ...baseTelemetry,
      finishedAt: new Date().toISOString(),
      latencyMs,
      invoked: true,
      responded: false,
      timedOut,
      fallbackTriggered: true,
      fallbackReason: timedOut ? `Timeout do modelo (${cfg.timeoutMs}ms)` : `Erro Ollama: ${err.message}`,
      error: err.message
    };
    log(
      'warn',
      `📊 [LLMOps/${stage}] model=${cfg.model} invoked=true responded=false timedOut=${timedOut} latency=${latencyMs}ms fallback=true (${telemetry.fallbackReason})`
    );
    err.llmTelemetry = telemetry;
    throw err;
  }
}

// Deterministic Terraform-like plan & pre-flight validation
