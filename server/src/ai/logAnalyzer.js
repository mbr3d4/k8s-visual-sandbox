import { extractJsonBlock, stripThinkTags } from './utils.js';

export async function analyzePodLogs({ cluster, namespace = 'default', target = '', logs = '', mode = 'logs' }) {
  const isDescribe = mode === 'describe';
  const labelNoun = isDescribe ? 'describe' : 'logs';
  const cleanLogs = String(logs || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
  if (!cleanLogs) {
    return {
      status: 'healthy',
      summary: `Nenhum ${labelNoun} disponível para análise.`,
      findings: [],
      source: 'motor'
    };
  }

  const lines = cleanLogs.split('\n').filter(Boolean);
  const errorLines = lines.filter(l => /\b(error|fatal|panic|exception|crash|oomkilled|backoff|unhealthy|backendnotfound|resolvedrefs.*false|connection refused|timeout|failed|50[0-4]|40[134])\b/i.test(l));
  const warnLines = lines.filter(l => /\b(warn|warning|deprecated|retry|pending)\b/i.test(l) && !errorLines.includes(l));

  // Low-token surgical excerpt: for describe keep top metadata/conditions + events at bottom; for logs keep errors + tail
  const excerptLines = isDescribe
    ? [...lines.slice(0, 30), ...errorLines.slice(-10), ...lines.slice(-25)]
    : [...errorLines.slice(-15), ...warnLines.slice(-10), ...lines.slice(-25)];
  const uniqueExcerpt = Array.from(new Set(excerptLines)).join('\n').slice(-3200);

  try {
    const sysPrompt = isDescribe
      ? 'Você é um especialista SRE analisando a saída real de "kubectl describe" de um recurso Kubernetes. Seja direto, técnico e fiel APENAS ao que está no describe (nunca invente problemas). Retorne SOMENTE JSON válido em português no formato: {"status": "healthy"|"warning"|"error", "summary": "frase curta: ex. Nenhum problema encontrado no describe do recurso OU Os seguintes problemas foram encontrados", "findings": [{"severity": "info"|"warn"|"error", "title": "título curto", "detail": "evidência encontrada no describe e ação recomendada"}]}. Se o recurso estiver saudável (Ready/Running/Accepted/Programmed sem eventos de falha), retorne status "healthy", summary "Nenhum problema encontrado no describe do recurso." e findings [].'
      : 'Você é um especialista SRE analisando logs reais de um pod Kubernetes. Seja direto, técnico e fiel APENAS ao que está nos logs (nunca invente erros). Retorne SOMENTE JSON válido em português no formato: {"status": "healthy"|"warning"|"error", "summary": "frase curta: ex. Nenhum problema encontrado nos logs OU Os seguintes problemas foram encontrados nos logs", "findings": [{"severity": "info"|"warn"|"error", "title": "título curto", "detail": "evidência encontrada nos logs e ação recomendada"}]}. Se os logs mostrarem apenas boot normal e requisições HTTP 200/info, retorne status "healthy", summary "Nenhum problema encontrado nos logs." e findings [].';
    const userPrompt = `Cluster: ${cluster || 'sandbox'}\nRecurso: ${namespace}/${target}\nModo: ${labelNoun}\nTotal de linhas: ${lines.length} (erros detectados: ${errorLines.length}, avisos: ${warnLines.length})\n\nConteúdo:\n${uniqueExcerpt}`;

    const resp = await this.invokeLangChain(sysPrompt, userPrompt, () => {});
    if (!resp.skipped && resp.raw) {
      const parsed = extractJsonBlock(resp.raw);
      if (parsed && parsed.summary) {
        return {
          status: parsed.status || (errorLines.length > 0 ? 'error' : warnLines.length > 0 ? 'warning' : 'healthy'),
          summary: parsed.summary,
          findings: Array.isArray(parsed.findings) ? parsed.findings : [],
          stats: { totalLines: lines.length, errorLines: errorLines.length, warnLines: warnLines.length },
          source: 'ollama'
        };
      }
    }
  } catch {
    // Fallback to deterministic analysis below
  }

  if (errorLines.length === 0 && warnLines.length === 0) {
    return {
      status: 'healthy',
      summary: isDescribe ? 'Nenhum problema encontrado no describe do recurso.' : 'Nenhum problema encontrado nos logs.',
      findings: [],
      stats: { totalLines: lines.length, errorLines: 0, warnLines: 0 },
      source: 'motor'
    };
  }

  return {
    status: errorLines.length > 0 ? 'error' : 'warning',
    summary:
      errorLines.length > 0
        ? `Foram encontradas ${errorLines.length} linha(s) com indício de erro no ${labelNoun}.`
        : `Nenhum erro crítico, mas há ${warnLines.length} aviso(s) no ${labelNoun}.`,
    findings: [
      ...errorLines.slice(-3).map(l => ({ severity: 'error', title: `Erro no ${labelNoun}`, detail: l.slice(0, 180) })),
      ...warnLines.slice(-2).map(l => ({ severity: 'warn', title: `Aviso no ${labelNoun}`, detail: l.slice(0, 180) }))
    ],
    stats: { totalLines: lines.length, errorLines: errorLines.length, warnLines: warnLines.length },
    source: 'motor'
  };
}

// Interactive Conversational Cluster Co-Pilot: executes real cluster queries/ops AND canvas resource creation
