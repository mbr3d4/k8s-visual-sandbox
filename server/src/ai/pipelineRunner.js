import { exec } from 'child_process';
import { promisify } from 'util';
import yaml from 'js-yaml';
import { AuditService } from '../auditService.js';
import { gitopsService } from '../gitopsService.js';
import { extractJsonBlock, stripThinkTags } from './utils.js';
import { summarizeLlmTelemetry } from './llmClient.js';

const execAsync = promisify(exec);

export async function runPipeline(
  {
    cluster,
    manifestsYaml,
    nodes = [],
    edges = [],
    mode = 'full',
    deployStrategy = 'auto',
    autoRollback = false
  },
  emit
) {
  const targetCluster = cluster || this.clusterService.activeCluster;
  const cfg = this.getConfig();
  const startedAt = new Date().toISOString();
  const capturedLogs = [];
  const appliedLines = [];
  let beforeSnapshot = null;
  let planReviewData = null;
  let gitopsCommitInfo = null;
  let gitopsRollbackInfo = null;
  const llmInteractions = [];

  // Detect if native GitOps (Gitea + ArgoCD) is available on the target cluster
  let useGitOps = false;
  if (targetCluster && deployStrategy !== 'direct') {
    try {
      const gStatus = await gitopsService.getGitOpsStatus(targetCluster);
      useGitOps = Boolean(gStatus.installed);
    } catch {
      useGitOps = false;
    }
  }

  const log = (level, message) => {
    const entry = {
      type: 'log',
      timestamp: new Date().toISOString(),
      level,
      message
    };
    capturedLogs.push({ timestamp: entry.timestamp, level, message });
    emit(entry);
  };

  const persistAudit = async (finalStatus, extra = {}) => {
    if (!this.auditService || !targetCluster) return null;
    try {
      let afterSnapshot = beforeSnapshot;
      if (mode === 'full' || mode === 'verify') {
        const postRes = await this.clusterService.getClusterResources(targetCluster, 'all');
        afterSnapshot = AuditService.snapshot(postRes);
      }
      const meta = await this.auditService.recordAudit(targetCluster, {
        type: mode,
        status: finalStatus,
        model: cfg.model,
        startedAt,
        finishedAt: new Date().toISOString(),
        beforeState: beforeSnapshot,
        afterState: afterSnapshot,
        changes: {
          actions: extra.planResult?.actions || [],
          waves: (extra.planResult?.waves || []).map(w => ({ wave: w.wave, key: w.key, title: w.title, items: w.items })),
          techDebt: extra.planResult?.techDebt || [],
          channelPlan: extra.planResult?.channelPlan
            ? {
                existingChannels: extra.planResult.channelPlan.existingChannels || [],
                typoFixes: extra.planResult.channelPlan.typoFixes || [],
                channelsToCreate: extra.planResult.channelPlan.channelsToCreate || []
              }
            : null,
          appliedLines
        },
        validations: extra.planResult?.validations || [],
        tests: extra.tests || [],
        rollouts: extra.rollouts || [],
        aiDecisions: {
          planReview: planReviewData,
          finalVerdict: extra.verdict || null
        },
        gitops: gitopsCommitInfo,
        rollback: gitopsRollbackInfo,
        llmTelemetry: summarizeLlmTelemetry(llmInteractions, {
          model: cfg.model,
          baseUrl: cfg.baseUrl
        }),
        logs: capturedLogs
      });
      log(
        'info',
        `📦 Auditoria registrada no cluster: ConfigMap ${meta.namespace}/${meta.configMapName} (${meta.inCluster ? 'no cluster + espelho JSON' : 'espelho JSON local'}).`
      );
      return meta;
    } catch (err) {
      log('warn', `Aviso ao gravar auditoria no cluster: ${err.message}`);
      return null;
    }
  };

  const setJob = (id, status, summary = '', extra = {}) => {
    emit({
      type: 'job',
      id,
      status,
      summary,
      timestamp: new Date().toISOString(),
      ...extra
    });
  };

  const jobsInit =
    mode === 'plan'
      ? [
          { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
          { id: 'ai-plan', name: '2. Terraform Plan & Análise IA', status: 'pending' }
        ]
      : mode === 'verify'
      ? [
          { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
          { id: 'rollout-check', name: '2. Saúde dos Pods & Rollout', status: 'pending' },
          { id: 'integration-tests', name: '3. Testes E2E & Métricas', status: 'pending' },
          { id: 'ai-verdict', name: '4. Parecer Final da IA', status: 'pending' }
        ]
      : [
          { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
          { id: 'ai-plan', name: '2. Terraform Plan & Análise IA', status: 'pending' },
          {
            id: 'apply-manifests',
            name: useGitOps ? '3. GitOps Commit (Gitea) & ArgoCD Sync' : '3. Implantação (kubectl apply)',
            status: 'pending'
          },
          { id: 'rollout-check', name: '4. Saúde dos Pods & Rollout', status: 'pending' },
          { id: 'integration-tests', name: '5. Testes E2E & Métricas', status: 'pending' },
          { id: 'ai-verdict', name: '6. Parecer Final da IA', status: 'pending' }
        ];

  emit({ type: 'init', mode, cluster: targetCluster, model: cfg.model, jobs: jobsInit });

  if (!targetCluster) {
    log('error', 'Nenhum cluster ativo selecionado. Crie ou selecione um cluster Kind antes de executar a pipeline.');
    emit({ type: 'done', status: 'FAILED', reason: 'Nenhum cluster ativo selecionado.' });
    return;
  }

  log('info', `Iniciando pipeline '${mode.toUpperCase()}' no cluster '${targetCluster}' (Agente LangChain/Ollama: ${cfg.model}).`);

  // =========================================================================
  // JOB 1: CLUSTER DISCOVERY
  // =========================================================================
  setJob('cluster-discovery', 'running', 'Consultando recursos existentes no cluster...');
  log('info', `[Job: cluster-discovery] Lendo namespaces, nós e recursos atuais de kind-${targetCluster}...`);

  const existingResources = await this.clusterService.getClusterResources(targetCluster, 'all');
  if (existingResources.error) {
    setJob('cluster-discovery', 'failed', existingResources.error);
    log('error', `Erro ao consultar cluster: ${existingResources.error}`);
    emit({ type: 'done', status: 'FAILED', reason: existingResources.error });
    return;
  }

  const existingCount = (existingResources.items || []).length;
  const nodeCount = (existingResources.nodes || []).length;
  beforeSnapshot = AuditService.snapshot(existingResources);
  setJob(
    'cluster-discovery',
    'passed',
    `${nodeCount} nó(s), ${(existingResources.namespaces || []).length} namespace(s), ${existingCount} recurso(s) ativos`
  );
  log(
    'success',
    `Cluster '${targetCluster}' inspecionado: ${nodeCount} nó(s), ${existingCount} recurso(s) já existentes.`
  );

  // =========================================================================
  // JOB 2: TERRAFORM-STYLE PLAN + LANGCHAIN AI ANALYSIS
  // =========================================================================
  let planResult = null;
  if (mode === 'plan' || mode === 'full') {
    setJob('ai-plan', 'running', 'Executando diff de recursos e consultando agente especialista IA...');
    log('info', '[Job: ai-plan] Analisando duplicatas, dependências e gerando Terraform-style Plan...');

    planResult = this.analyzePlan(manifestsYaml, existingResources, nodes);

    // Rocket.Chat Alert Channels & Typo Validation (against real channels in cluster MongoDB)
    const rcChannelsInfo = await this.getRocketChatChannels(targetCluster, existingResources);
    const channelPlan = this.analyzeRocketChatChannels(nodes, planResult.docs, rcChannelsInfo.channels);
    planResult.channelPlan = channelPlan;

    if (channelPlan.findings.length > 0) {
      const chEvidence = channelPlan.findings.map(f => {
        if (f.status === 'typo') {
          return `⚠ TYPO: '${f.requested}' ➔ '${f.suggestedExisting}' (similaridade ${f.similarityPct}%, distância=${f.distance}) [Alertas: ${f.alerts.join(', ')}] — será remapeado automaticamente para '${f.suggestedExisting}'`;
        }
        if (f.status === 'missing') {
          return `🔧 NOVO CANAL: '${f.requested}' [Alertas: ${f.alerts.join(', ')}] — será criado no Rocket.Chat + Incoming Webhook automaticamente`;
        }
        return `✓ EXISTE: '${f.requested}' [Alertas: ${f.alerts.join(', ')}]`;
      });

      planResult.validations.push({
        id: 'rocketchat-channel-check',
        category: 'Canais Rocket.Chat',
        title: `Validação e detecção de typos nos canais de alerta (${channelPlan.findings.length} canal(is))`,
        status: channelPlan.typoFixes.length > 0 || channelPlan.channelsToCreate.length > 0 ? 'warn' : 'pass',
        what: `Validou ${channelPlan.findings.length} canal(is) definidos nas regras de alerta contra os ${channelPlan.existingChannels.length} canal(is) existentes no Rocket.Chat (${channelPlan.existingChannels.join(', ')}).`,
        how: `Consulta ao banco real do Rocket.Chat (MongoDB rocketchat_room) + distância de Levenshtein para detectar erros de digitação (ex.: '#alertas-criticos' vs '#alerta-criticos').`,
        why: 'Evita alertas perdidos por canal inexistente ou criação acidental de canais duplicados por erro de digitação.',
        evidence: chEvidence
      });

      channelPlan.typoFixes.forEach(fix => {
        planResult.techDebt.push({
          id: `channel-typo-${fix.fromSlug}`,
          targetKind: 'PrometheusRule / Alertmanager',
          targetName: `${fix.from} ➔ ${fix.to}`,
          targetNamespace: 'monitoring',
          reason: `Erro de digitação detectado no canal '${fix.from}' (já existe '${fix.to}' no Rocket.Chat com ${fix.similarityPct}% de similaridade).`,
          autoFixAction: `Remapear alertas [${fix.alerts.join(', ')}] e rota do Alertmanager para '${fix.to}' + garantir webhook ativo`
        });
      });

      channelPlan.channelsToCreate.forEach(ch => {
        planResult.techDebt.push({
          id: `channel-create-${ch.slug}`,
          targetKind: 'Rocket.Chat Channel',
          targetName: ch.channel,
          targetNamespace: 'chatops',
          reason: `Canal '${ch.channel}' solicitado pelos alertas [${ch.alerts.join(', ')}] ainda não existe no Rocket.Chat.`,
          autoFixAction: `Criar canal '${ch.channel}' + Incoming Webhook '/hooks/rc-${ch.slug}/token-${ch.slug}' no Rocket.Chat e configurar rota no Alertmanager`
        });
      });

      planResult.summary.techDebt = planResult.techDebt.length;
    }

    // Stream detailed audit checks (O quê / Como / Por quê / Evidências) in real time
    (planResult.validations || []).forEach((v, idx) => {
      const badge = v.status === 'pass' ? '✓ OK' : v.status === 'warn' ? '⚠ AVISO' : '✗ FALHOU';
      const lvl = v.status === 'pass' ? 'success' : v.status === 'warn' ? 'warn' : 'error';
      log(lvl, `[Validação ${idx + 1}/${planResult.validations.length} — ${v.category}] ${v.title} (${badge})`);
      log('info', `   • O quê: ${v.what}`);
      log('info', `   • Como:  ${v.how}`);
      log('info', `   • Por quê: ${v.why}`);
      (v.evidence || []).forEach(ev => log('info', `   • Evidência: ${ev}`));
    });

    // Stream Terraform-style resource-by-resource diff
    log(
      'info',
      `[Terraform Diff] Resumo: +${planResult.summary.toCreate} criar, ~${planResult.summary.toUpdate} atualizar, ${planResult.summary.duplicates} duplicata(s), ${planResult.summary.blockers} bloqueio(s), ${planResult.summary.warnings} aviso(s):`
    );
    planResult.actions.forEach(a => {
      const sym = a.action === 'create' ? '+' : a.action === 'update' ? '~' : '!';
      const lvl = a.action === 'duplicate' ? 'error' : 'info';
      const target = a.namespace !== '-' ? `${a.namespace}/${a.name}` : a.name;
      log(lvl, `   ${sym} ${a.kind} ${target} — ${a.reason}`);
    });

    planResult.blockers.forEach(b => log('error', `[BLOQUEIO] ${b}`));
    planResult.warnings.forEach(w => log('warn', `[AVISO] ${w}`));

    // Invoke LangChain + Ollama Specialist Agent with full architectural context
    let aiPlanReview = null;
    try {
      log('info', `[LangChain] Consultando agente local Ollama (${cfg.model}) para auditoria arquitetural detalhada...`);
      const systemPrompt =
        'Você é um engenheiro SRE/Kubernetes especialista embarcado no K8s Visual Sandbox. Receba o plano detalhado estilo Terraform abaixo e responda SOMENTE em JSON válido em português com as chaves: {"verdict": "APPROVE" ou "BLOCK", "summary": "resumo técnico objetivo", "validatedItems": [{"item": "nome do ponto validado", "how": "como foi validado na spec", "why": "por que isso importa para estabilidade", "status": "ok" ou "warn" ou "fail"}], "risks": ["risco técnico específico"], "recommendations": ["melhoria acionável"]}. Inclua de 3 a 5 itens em validatedItems explicando claramente O QUÊ, COMO e POR QUÊ você validou. Se houver blockers no plano, o verdict DEVE ser "BLOCK".';

      const compactPlan = {
        cluster: targetCluster,
        existingResourcesCount: existingCount,
        existingDeployments: (existingResources.items || [])
          .filter(i => i.kind === 'Deployment')
          .map(i => `${i.namespace}/${i.name}`),
        plannedActions: planResult.actions.map(a => `${a.action.toUpperCase()} ${a.kind} ${a.namespace}/${a.name}`),
        rocketChatChannels: planResult.channelPlan
          ? {
              existingInCluster: planResult.channelPlan.existingChannels,
              typoFixes: (planResult.channelPlan.typoFixes || []).map(f => `${f.from} -> ${f.to} (${f.similarityPct}%, alertas: ${f.alerts.join(', ')})`),
              channelsToAutoCreate: (planResult.channelPlan.channelsToCreate || []).map(c => `${c.channel} (alertas: ${c.alerts.join(', ')})`)
            }
          : null,
        deterministicAudit: (planResult.validations || []).map(v => ({
          category: v.category,
          status: v.status,
          what: v.what,
          evidence: v.evidence
        })),
        blockers: planResult.blockers,
        warnings: planResult.warnings
      };

      const aiResp = await this.invokeLangChain(systemPrompt, JSON.stringify(compactPlan, null, 2), log, {
        stage: 'ai-plan'
      });
      if (aiResp.telemetry) {
        const parsedCheck = !aiResp.skipped ? extractJsonBlock(aiResp.raw) : null;
        aiResp.telemetry.validJson = !aiResp.skipped ? Boolean(parsedCheck) : false;
        if (!aiResp.skipped && !parsedCheck) {
          aiResp.telemetry.fallbackTriggered = true;
          aiResp.telemetry.fallbackReason = 'Resposta fora do formato JSON estruturado no ai-plan';
        }
        llmInteractions.push(aiResp.telemetry);
      }
      if (!aiResp.skipped) {
        const parsed = extractJsonBlock(aiResp.raw);
        aiPlanReview = parsed || {
          verdict: planResult.blockers.length > 0 ? 'BLOCK' : 'APPROVE',
          summary: aiResp.raw.slice(0, 400),
          validatedItems: [],
          risks: [],
          recommendations: []
        };
        log('ai', `[Agente ${cfg.model}] Veredito do Plan: ${aiPlanReview.verdict} — ${aiPlanReview.summary}`);
        (aiPlanReview.validatedItems || []).forEach(vi => {
          log('ai', `  ✓ [IA Validou] ${vi.item} (${String(vi.status || 'ok').toUpperCase()})`);
          if (vi.how) log('ai', `     ↳ Como: ${vi.how}`);
          if (vi.why) log('ai', `     ↳ Por quê: ${vi.why}`);
        });
        (aiPlanReview.risks || []).forEach(rk => log('warn', `  ⚠ Risco IA: ${rk}`));
        (aiPlanReview.recommendations || []).forEach(r => log('ai', `  • Sugestão IA: ${r}`));
      }
    } catch (err) {
      log('warn', `[LangChain] Não foi possível obter revisão do Ollama (${err.message}). Seguindo com validação determinística.`);
    }

    const planPassed = planResult.passed && (!aiPlanReview || aiPlanReview.verdict !== 'BLOCK' || planResult.blockers.length === 0 ? planResult.passed : false);
    // Respect AI BLOCK if AI flagged an explicit risk when user asked for plan gating
    const finalPlanPassed = planResult.passed && (aiPlanReview?.verdict !== 'BLOCK');

    const fullPlanPayload = {
      ...planResult,
      passed: finalPlanPassed,
      aiReview: aiPlanReview
    };
    planReviewData = aiPlanReview;

    emit({ type: 'plan', plan: fullPlanPayload });

    if (!finalPlanPassed) {
      setJob(
        'ai-plan',
        'failed',
        `Plan bloqueado (${planResult.summary.blockers} bloqueio(s) / veredito ${aiPlanReview?.verdict || 'BLOCK'})`
      );
      log('error', 'Pipeline interrompida na etapa de Plan. Corrija os bloqueios antes de implantar.');
      if (mode === 'full') {
        setJob('apply-manifests', 'skipped', 'Pulada porque o Plan falhou');
        setJob('rollout-check', 'skipped', 'Pulada porque o Plan falhou');
        setJob('integration-tests', 'skipped', 'Pulada porque o Plan falhou');
        setJob('ai-verdict', 'failed', 'Bloqueado na fase de planejamento');
      }
      const auditMeta = await persistAudit('FAILED', { planResult, verdict: 'Plan bloqueado pela validação.' });
      emit({ type: 'done', status: 'FAILED', reason: 'Plan bloqueado pela validação.', audit: auditMeta });
      return;
    }

    setJob(
      'ai-plan',
      'passed',
      `Plan aprovado (+${planResult.summary.toCreate} criar, ~${planResult.summary.toUpdate} atualizar)`
    );
    log('success', 'Plan aprovado! Todas as validações de duplicidade e dependências passaram.');

    if (mode === 'plan') {
      const auditMeta = await persistAudit('PLAN_READY', { planResult });
      emit({ type: 'done', status: 'PLAN_READY', plan: fullPlanPayload, audit: auditMeta });
      return;
    }
  }

  // =========================================================================
  // JOB 3: WAVE-ORDERED APPLY MANIFESTS + TECHNICAL DEBT RECONCILIATION
  // =========================================================================
  if (mode === 'full') {
    const waves = planResult?.waves || [];
    const techDebt = planResult?.techDebt || [];
    setJob(
      'apply-manifests',
      'running',
      useGitOps
        ? `Commitando ${waves.length || 1} onda(s) no Gitea e sincronizando via ArgoCD...`
        : `Implantando em ${waves.length || 1} onda(s) por dependência...`
    );
    log(
      'info',
      useGitOps
        ? `[Job: apply-manifests] Modo GitOps ATIVO — versionando ${waves.length || 1} onda(s) no Gitea e acionando ArgoCD em kind-${targetCluster}...`
        : `[Job: apply-manifests] Executando implantação ordenada em ${waves.length} onda(s) no cluster kind-${targetCluster}...`
    );
    try {
      let totalAppliedLines = 0;

      if (useGitOps) {
        const typoFixes = planResult?.channelPlan?.typoFixes || [];
        if (typoFixes.length > 0) {
          typoFixes.forEach(fix => {
            log(
              'warn',
              `  🔧 [Correção Automática de Typo] Remapeando '${fix.from}' ➔ '${fix.to}' nos manifestos antes do commit GitOps!`
            );
          });
          emit({ type: 'channel_fixes', fixes: typoFixes });
        }

        const patchedWaves = waves.map(w => ({
          ...w,
          docs: this.applyChannelTypoRemapsToDocs(w.docs, typoFixes)
        }));

        gitopsCommitInfo = await gitopsService.commitAndSync({
          clusterName: targetCluster,
          waves: patchedWaves,
          manifestsYaml,
          log
        });
        totalAppliedLines = gitopsCommitInfo.resourceCount || 0;
        appliedLines.push(
          `gitops commit ${gitopsCommitInfo.shortSha} (${gitopsCommitInfo.syncStatus}/${gitopsCommitInfo.healthStatus})`
        );
        emit({ type: 'gitops', ...gitopsCommitInfo });
      } else if (waves.length > 0) {
        const typoFixes = planResult?.channelPlan?.typoFixes || [];
        if (typoFixes.length > 0) {
          typoFixes.forEach(fix => {
            log(
              'warn',
              `  🔧 [Correção Automática de Typo] Remapeando '${fix.from}' ➔ '${fix.to}' nos manifestos de PrometheusRule e Alertmanager antes de aplicar!`
            );
          });
          emit({ type: 'channel_fixes', fixes: typoFixes });
        }

        for (const wave of waves) {
          log('info', `  ▶ Onda ${wave.wave}/${waves.length}: ${wave.title}`);
          const patchedWaveDocs = this.applyChannelTypoRemapsToDocs(wave.docs, typoFixes);
          const waveYaml = patchedWaveDocs.map(d => yaml.dump(d, { indent: 2 })).join('---\n');
          const applyRes = await this.clusterService.deployManifests(targetCluster, waveYaml);
          (applyRes.details || []).forEach(line => {
            totalAppliedLines++;
            appliedLines.push(line);
            log('info', `     kubectl ➔ ${line}`);
          });

          // Wait for Data/Broker wave deployments (e.g., MongoDB, RabbitMQ) before starting dependent waves!
          if (wave.key === 'data') {
            const dataDeps = wave.docs.filter(d => d.kind === 'Deployment');
            for (const dep of dataDeps) {
              const depName = dep.metadata.name;
              const depNs = dep.metadata.namespace || 'default';
              log('info', `     ⏳ Aguardando dependência base ${depNs}/${depName} ficar pronta antes da próxima onda...`);
              await execAsync(
                `kubectl rollout status deployment/${depName} -n ${depNs} --context kind-${targetCluster} --timeout=180s`
              );
              if (depName.toLowerCase().includes('mongo')) {
                await this.runWithRetry(
                  'MongoDB rs0 pré-Rocket.Chat',
                  async () => {
                    const { stdout } = await execAsync(
                      `kubectl exec deployment/${depName} -n ${depNs} --context kind-${targetCluster} -- mongosh --quiet --eval 'rs.status().myState'`
                    );
                    if (stdout.trim() !== '1') {
                      throw new Error(`MongoDB rs0 ainda elegendo PRIMARY (state=${stdout.trim()})`);
                    }
                  },
                  { maxAttempts: 8, delayMs: 3000, backoffStepMs: 2000, log }
                );
              }
              log('success', `     ✓ Base ${depNs}/${depName} pronta — liberando próxima onda!`);
            }
          }
        }
      } else {
        const applyRes = await this.clusterService.deployManifests(targetCluster, manifestsYaml);
        (applyRes.details || []).forEach(line => {
          totalAppliedLines++;
          log('info', `  kubectl ➔ ${line}`);
        });
      }

      // Provision missing Rocket.Chat channels & Incoming Webhooks directly in MongoDB/Rocket.Chat!
      if (planResult?.channelPlan?.findings?.length > 0) {
        await this.reconcileRocketChatChannels(targetCluster, planResult.channelPlan, log);
      }

      // Reconcile existing resources flagged as technical debt (e.g. updating Alertmanager/Prometheus configs + restart)
      if (techDebt.length > 0) {
        log('warn', `[Reconciliação] Resolvendo ${techDebt.length} pendência(s) técnica(s) em recursos já existentes...`);
        await this.reconcileTechnicalDebt(targetCluster, techDebt, log);
      }

      setJob(
        'apply-manifests',
        'passed',
        useGitOps && gitopsCommitInfo
          ? `GitOps ${gitopsCommitInfo.shortSha} • ArgoCD ${gitopsCommitInfo.syncStatus}/${gitopsCommitInfo.healthStatus}`
          : `${totalAppliedLines} recurso(s) em ${waves.length || 1} onda(s)${techDebt.length > 0 ? ` + ${techDebt.length} ajuste(s)` : ''}`
      );
      log(
        'success',
        useGitOps && gitopsCommitInfo
          ? `GitOps concluído: Commit ${gitopsCommitInfo.shortSha} sincronizado pelo ArgoCD (${gitopsCommitInfo.syncStatus}/${gitopsCommitInfo.healthStatus}).`
          : 'Implantação ordenada e reconciliações concluídas com sucesso.'
      );
    } catch (err) {
      setJob('apply-manifests', 'failed', err.message);
      log('error', `Erro na implantação (${useGitOps ? 'GitOps/ArgoCD' : 'kubectl apply'}): ${err.message}`);
      setJob('rollout-check', 'skipped', 'Implantação falhou');
      setJob('integration-tests', 'skipped', 'Implantação falhou');
      setJob('ai-verdict', 'failed', 'Falha na implantação');
      const auditMeta = await persistAudit('FAILED', {
        planResult,
        verdict: `Implantação interrompida: ${err.message}`
      });
      emit({ type: 'done', status: 'FAILED', reason: err.message, audit: auditMeta });
      return;
    }
  }

  // =========================================================================
  // JOB 4: ROLLOUT CHECK
  // =========================================================================
  setJob('rollout-check', 'running', 'Aguardando todos os Deployments ficarem Ready...');
  log('info', '[Job: rollout-check] Verificando rollout e saúde dos Deployments...');

  const postApplyResources = await this.clusterService.getClusterResources(targetCluster, 'all');
  const deploymentsToCheck =
    mode === 'full' && planResult?.docs
      ? planResult.docs
          .filter(d => d.kind === 'Deployment')
          .map(d => ({ name: d.metadata.name, namespace: d.metadata.namespace || 'default' }))
      : (postApplyResources.items || [])
          .filter(i => i.kind === 'Deployment')
          .map(i => ({ name: i.name, namespace: i.namespace || 'default' }));

  const rolloutResults = [];
  let allRolloutsOk = true;

  for (const dep of deploymentsToCheck) {
    log('info', `  Aguardando rollout de ${dep.namespace}/${dep.name}...`);
    try {
      await execAsync(
        `kubectl rollout status deployment/${dep.name} -n ${dep.namespace} --context kind-${targetCluster} --timeout=180s`
      );
      rolloutResults.push({ ...dep, passed: true, details: '1/1 Running (rollout concluído)' });
      log('success', `  ✓ ${dep.namespace}/${dep.name} pronto (Running).`);
    } catch (err) {
      allRolloutsOk = false;
      let podError = err.message;
      try {
        const { stdout: descOut } = await execAsync(
          `kubectl describe pod -l app=${dep.name} -n ${dep.namespace} --context kind-${targetCluster} | tail -n 12`
        );
        podError = descOut.trim();
      } catch {}
      rolloutResults.push({ ...dep, passed: false, details: podError });
      log('error', `  ✗ ${dep.namespace}/${dep.name} falhou no rollout: ${podError.slice(0, 220)}`);
    }
  }

  if (allRolloutsOk) {
    setJob('rollout-check', 'passed', `${rolloutResults.length}/${rolloutResults.length} Deployments saudáveis`);
  } else {
    const okCount = rolloutResults.filter(r => r.passed).length;
    setJob('rollout-check', 'failed', `${okCount}/${rolloutResults.length} Deployments prontos`);
  }

  // =========================================================================
  // JOB 5: REAL INTEGRATION & E2E TESTS
  // =========================================================================
  setJob('integration-tests', 'running', 'Executando testes funcionais, métricas e mensageria...');
  log('info', '[Job: integration-tests] Iniciando bateria de testes reais dentro do cluster...');

  const testChecks = await this.runIntegrationTests(targetCluster, log, { nodes, edges });
  const passedChecks = testChecks.filter(c => c.passed).length;
  const allTestsPassed = testChecks.length > 0 && passedChecks === testChecks.length;

  emit({ type: 'tests', checks: testChecks, rollouts: rolloutResults });

  if (allTestsPassed) {
    setJob('integration-tests', 'passed', `${passedChecks}/${testChecks.length} testes passaram`);
    log('success', `Todos os ${testChecks.length} testes de integração passaram!`);
  } else {
    setJob('integration-tests', 'failed', `${passedChecks}/${testChecks.length} testes passaram`);
    testChecks
      .filter(c => !c.passed)
      .forEach(c => log('error', `  ✗ [${c.component}] ${c.name}: ${c.details}`));
  }

  // =========================================================================
  // JOB 6: AI SPECIALIST FINAL VERDICT (HARD GATED ON TESTS!)
  // =========================================================================
  setJob('ai-verdict', 'running', `Consultando agente ${cfg.model} para parecer final SRE...`);
  const pipelinePassed = allRolloutsOk && allTestsPassed;

  let finalVerdictText = pipelinePassed
    ? `Implantação e validação concluídas com sucesso no cluster '${targetCluster}': ${rolloutResults.length} deployments saudáveis e ${passedChecks}/${testChecks.length} testes de integração aprovados.`
    : `A pipeline FALHOU nos testes de validação (${passedChecks}/${testChecks.length} testes passaram). Revise os itens com erro antes de considerar o ambiente pronto.`;

  try {
    log('info', `[LangChain] Solicitando parecer final ao modelo ${cfg.model}...`);
    const systemPrompt =
      'Você é um engenheiro SRE especialista em Kubernetes, Observabilidade, ChatOps e RabbitMQ. Resuma em português (3 a 5 linhas objetivas) o resultado final da pipeline com base nos rollouts e testes reais abaixo. Se pipelinePassed for false, explique claramente o que falhou e o próximo passo corretivo. Nunca diga que foi concluído com sucesso se pipelinePassed for false.';

    const verdictInput = JSON.stringify(
      {
        cluster: targetCluster,
        pipelinePassed,
        rollouts: rolloutResults,
        integrationTests: testChecks
      },
      null,
      2
    );

    const aiResp = await this.invokeLangChain(systemPrompt, verdictInput, log, {
      stage: 'ai-verdict'
    });
    if (aiResp.telemetry) {
      aiResp.telemetry.validJson = null;
      llmInteractions.push(aiResp.telemetry);
    }
    if (!aiResp.skipped && aiResp.raw) {
      finalVerdictText = aiResp.raw;
      log('ai', `[Parecer Final ${cfg.model}] ${finalVerdictText}`);
    }
  } catch (err) {
    if (err.llmTelemetry) llmInteractions.push(err.llmTelemetry);
    log('warn', `[LangChain] Falha ao gerar resumo textual com Ollama (${err.message}); usando parecer determinístico.`);
  }

  if (pipelinePassed) {
    setJob('ai-verdict', 'passed', 'Aprovado após 100% dos testes');
    log('success', '✅ PIPELINE CONCLUÍDA COM SUCESSO — todos os testes passaram!');
    const auditMeta = await persistAudit('PASSED', {
      planResult,
      tests: testChecks,
      rollouts: rolloutResults,
      verdict: finalVerdictText
    });
    emit({
      type: 'done',
      status: 'PASSED',
      verdict: finalVerdictText,
      checks: testChecks,
      rollouts: rolloutResults,
      gitops: gitopsCommitInfo,
      audit: auditMeta
    });
  } else {
    setJob('ai-verdict', 'failed', 'Reprovado — nem todos os testes passaram');
    log('error', '❌ PIPELINE REPROVADA — a IA só conclui após 100% dos testes passarem.');

    // GitOps Safety Rollback Gate: auto-revert only if explicitly enabled, otherwise offer 1-click confirmation
    let rollbackAvailable = null;
    if (useGitOps && gitopsCommitInfo?.commitSha && gitopsCommitInfo?.hasChanges) {
      if (autoRollback) {
        log(
          'warn',
          `[Safety Gate] Auto-Rollback habilitado — revertendo commit ${gitopsCommitInfo.shortSha} no Gitea e sincronizando ArgoCD...`
        );
        try {
          gitopsRollbackInfo = await gitopsService.rollbackCommit({
            clusterName: targetCluster,
            commitSha: gitopsCommitInfo.commitSha,
            reason: `Auto-rollback após falha nos testes E2E (${passedChecks}/${testChecks.length})`,
            log
          });
          log(
            'success',
            `↩️ Rollback GitOps concluído! Commit de revert ${gitopsRollbackInfo.shortRevertSha} aplicado pelo ArgoCD.`
          );
        } catch (rbErr) {
          log('error', `Falha no auto-rollback GitOps: ${rbErr.message}`);
          rollbackAvailable = {
            commitSha: gitopsCommitInfo.commitSha,
            shortSha: gitopsCommitInfo.shortSha,
            reason: rbErr.message
          };
        }
      } else {
        rollbackAvailable = {
          commitSha: gitopsCommitInfo.commitSha,
          shortSha: gitopsCommitInfo.shortSha,
          reason: `${passedChecks}/${testChecks.length} testes E2E passaram`
        };
        log(
          'warn',
          `🛡️ [Safety Gate] Rollback seguro disponível para o commit ${gitopsCommitInfo.shortSha} (confirmação em 1 clique na UI).`
        );
      }
    }

    const auditMeta = await persistAudit('FAILED', {
      planResult,
      tests: testChecks,
      rollouts: rolloutResults,
      verdict: finalVerdictText
    });
    emit({
      type: 'done',
      status: 'FAILED',
      verdict: finalVerdictText,
      checks: testChecks,
      rollouts: rolloutResults,
      gitops: gitopsCommitInfo,
      rollback: gitopsRollbackInfo,
      rollbackAvailable,
      audit: auditMeta
    });
  }
}
