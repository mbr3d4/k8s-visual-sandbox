import { exec } from 'child_process';
import { promisify } from 'util';
import { normalizeChannelSlug, levenshteinDistance } from './utils.js';

const execAsync = promisify(exec);

export async function getRocketChatChannels(clusterName, existingResources = { items: [] }) {
  const channelSet = new Set(['general']);
  const existingItems = existingResources?.items || [];

  // Include channel declared in existing rocketchat-webhook ConfigMaps
  existingItems
    .filter(i => i.kind === 'ConfigMap' && i.labels?.['chatops.io/provider'] === 'rocketchat')
    .forEach(cm => {
      const ch = normalizeChannelSlug(cm.data?.ROCKETCHAT_CHANNEL || '');
      if (ch) channelSet.add(ch);
    });

  const mongoDep = existingItems.find(
    i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo')
  );

  let queriedMongo = false;
  if (clusterName && mongoDep) {
    try {
      const context = `kind-${clusterName}`;
      const { stdout } = await execAsync(
        `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- mongosh rocketchat --quiet --eval 'JSON.stringify(db.rocketchat_room.find({t:{$in:["c","p"]}}, {name:1, fname:1, _id:0}).toArray())'`,
        { timeout: 10000 }
      );
      const lines = stdout.trim().split('\n').filter(Boolean);
      const rooms = JSON.parse(lines[lines.length - 1] || '[]');
      rooms.forEach(r => {
        const slug = normalizeChannelSlug(r.name || r.fname || '');
        if (slug) channelSet.add(slug);
      });
      queriedMongo = true;
    } catch {
      // MongoDB may still be booting
    }
  }

  return {
    channels: Array.from(channelSet),
    queriedMongo,
    mongoNamespace: mongoDep?.namespace || 'chatops',
    mongoDeployment: mongoDep?.name || 'mongodb'
  };
}

// Analyze every Rocket.Chat channel requested by Prometheus alert rules: exact match vs TYPO vs MISSING
export function analyzeRocketChatChannels(nodes = [], docs = [], existingChannels = []) {
  const existingList = existingChannels.map(normalizeChannelSlug).filter(Boolean);
  const existingSet = new Set(existingList);

  // Collect requested channels from visual nodes & compiled YAML rules
  const requestedMap = new Map();
  const recordRequest = (rawChannel, alertName, groupName, nodeId) => {
    const slug = normalizeChannelSlug(rawChannel);
    if (!slug) return;
    if (!requestedMap.has(slug)) {
      requestedMap.set(slug, {
        slug,
        display: `#${slug}`,
        raw: rawChannel,
        alerts: [],
        nodeIds: new Set()
      });
    }
    const entry = requestedMap.get(slug);
    entry.alerts.push(`${groupName}/${alertName}`);
    if (nodeId) entry.nodeIds.add(nodeId);
  };

  (nodes || [])
    .filter(n => n.data?.type === 'prometheusrule')
    .forEach(n => {
      const groups = Array.isArray(n.data.ruleGroups) && n.data.ruleGroups.length > 0
        ? n.data.ruleGroups
        : n.data.ruleName
        ? [{ name: n.data.ruleGroup || 'default', rules: [{ alert: n.data.ruleName, channel: n.data.channel }] }]
        : [];
      groups.forEach(g => {
        (g.rules || []).forEach(r => {
          if (r.channel) recordRequest(r.channel, r.alert || r.alertName || 'Alert', g.name || 'default', n.id);
        });
      });
    });

  // Also parse compiled PrometheusRule ConfigMaps when nodes weren't supplied
  if (requestedMap.size === 0) {
    (docs || [])
      .filter(d => d.kind === 'ConfigMap' && d.metadata?.labels?.['prometheus.io/rule-type'] === 'alerting')
      .forEach(cm => {
        Object.values(cm.data || {}).forEach(rawYml => {
          try {
            const parsed = yaml.load(String(rawYml));
            (parsed?.groups || []).forEach(g => {
              (g.rules || []).forEach(r => {
                if (r.labels?.channel) {
                  recordRequest(r.labels.channel, r.alert || 'Alert', g.name || 'default', null);
                }
              });
            });
          } catch {}
        });
      });
  }

  const findings = [];
  const typoFixes = [];
  const channelsToCreate = [];

  requestedMap.forEach(req => {
    if (existingSet.has(req.slug)) {
      findings.push({
        status: 'exists',
        requested: req.display,
        slug: req.slug,
        alerts: req.alerts,
        nodeIds: Array.from(req.nodeIds),
        message: `Canal '${req.display}' já existe no Rocket.Chat.`
      });
      return;
    }

    // Fuzzy Typo Detection via Levenshtein distance against all existing channels
    let bestMatch = null;
    let bestDist = Infinity;
    let bestSim = 0;

    existingList.forEach(ex => {
      const dist = levenshteinDistance(req.slug, ex);
      const maxLen = Math.max(req.slug.length, ex.length) || 1;
      const sim = 1 - dist / maxLen;
      if (dist < bestDist) {
        bestDist = dist;
        bestMatch = ex;
        bestSim = sim;
      }
    });

    if (bestMatch && (bestDist <= 2 || bestSim >= 0.78)) {
      const fix = {
        from: req.display,
        fromSlug: req.slug,
        to: `#${bestMatch}`,
        toSlug: bestMatch,
        distance: bestDist,
        similarityPct: Math.round(bestSim * 100),
        alerts: req.alerts,
        nodeIds: Array.from(req.nodeIds)
      };
      typoFixes.push(fix);
      findings.push({
        status: 'typo',
        requested: req.display,
        slug: req.slug,
        suggestedExisting: `#${bestMatch}`,
        suggestedSlug: bestMatch,
        distance: bestDist,
        similarityPct: fix.similarityPct,
        alerts: req.alerts,
        nodeIds: Array.from(req.nodeIds),
        resolution: 'REMAP_TO_EXISTING',
        message: `Possível erro de digitação: '${req.display}' não existe, mas '#${bestMatch}' já existe no Rocket.Chat (similaridade ${fix.similarityPct}%, distância=${bestDist}). A IA ajustará o roteamento para '#${bestMatch}'.`
      });
    } else {
      channelsToCreate.push({
        channel: req.display,
        slug: req.slug,
        alerts: req.alerts,
        nodeIds: Array.from(req.nodeIds)
      });
      findings.push({
        status: 'missing',
        requested: req.display,
        slug: req.slug,
        alerts: req.alerts,
        nodeIds: Array.from(req.nodeIds),
        resolution: 'AUTO_CREATE_CHANNEL_AND_WEBHOOK',
        message: `Canal '${req.display}' ainda não existe no Rocket.Chat — a IA criará o canal e seu Incoming Webhook automaticamente na implantação.`
      });
    }
  });

  return {
    existingChannels: existingList.map(c => `#${c}`),
    findings,
    typoFixes,
    channelsToCreate,
    hasIssues: typoFixes.length > 0 || channelsToCreate.length > 0
  };
}

// Rewrite typo channels directly inside planned ConfigMaps (PrometheusRule + Alertmanager) before applying
export function applyChannelTypoRemapsToDocs(docs = [], typoFixes = []) {
  if (!typoFixes || typoFixes.length === 0) return docs;

  return docs.map(doc => {
    if (doc.kind !== 'ConfigMap' || !doc.data) return doc;
    const isAlertRule = doc.metadata?.labels?.['prometheus.io/rule-type'] === 'alerting';
    const isAmConfig = (doc.metadata?.name || '').toLowerCase().includes('alertmanager');
    if (!isAlertRule && !isAmConfig) return doc;

    const updatedData = {};
    Object.entries(doc.data).forEach(([k, v]) => {
      let text = String(v);
      typoFixes.forEach(fix => {
        text = text.split(fix.from).join(fix.to);
        text = text.split(`rocketchat-${fix.fromSlug}`).join(`rocketchat-${fix.toSlug}`);
        text = text.split(`rc-${fix.fromSlug}`).join(`rc-${fix.toSlug}`);
        text = text.split(`token-${fix.fromSlug}`).join(`token-${fix.toSlug}`);
      });
      updatedData[k] = text;
    });
    return { ...doc, data: updatedData };
  });
}

// Provision missing Rocket.Chat channels & Incoming Webhooks directly in Rocket.Chat's MongoDB
export async function reconcileRocketChatChannels(clusterName, channelPlan, log) {
  if (!channelPlan) return;
  const context = `kind-${clusterName}`;
  const resources = await this.clusterService.getClusterResources(clusterName, 'all');
  const mongoDep = (resources.items || []).find(
    i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo')
  );

  if (!mongoDep) {
    log('warn', '[Canais Rocket.Chat] MongoDB não encontrado no cluster para provisionamento automático de canais.');
    return;
  }

  // Provision both genuinely new channels AND ensure webhooks exist for every used channel (including typo-remapped existing ones)
  const allTargetSlugs = new Set([
    ...(channelPlan.channelsToCreate || []).map(c => c.slug),
    ...(channelPlan.typoFixes || []).map(f => f.toSlug),
    ...(channelPlan.findings || []).filter(f => f.status === 'exists').map(f => f.slug)
  ]);

  if (allTargetSlugs.size === 0) return;

  log(
    'info',
    `[Canais Rocket.Chat] Provisionando/validando ${allTargetSlugs.size} canal(is) e Incoming Webhook(s) no Rocket.Chat (MongoDB ${mongoDep.namespace}/${mongoDep.name})...`
  );

  for (const slug of allTargetSlugs) {
    try {
      const jsScript = `
        const slug = ${JSON.stringify(slug)};
        const now = new Date();
        const existingRoom = db.rocketchat_room.findOne({ name: slug });
        let roomAction = 'exists';
        if (!existingRoom) {
          db.rocketchat_room.insertOne({
            _id: 'sandbox-ch-' + slug,
            name: slug,
            fname: slug,
            t: 'c',
            msgs: 0,
            usersCount: 1,
            u: { _id: 'rocket.cat', username: 'rocket.cat' },
            ts: now,
            ro: false,
            default: false,
            sysMes: true,
            _updatedAt: now
          });
          roomAction = 'created';
        }
        const hookId = 'rc-' + slug;
        const hookToken = 'token-' + slug;
        const existingHook = db.rocketchat_integrations.findOne({ _id: hookId });
        let hookAction = 'exists';
        if (!existingHook) {
          db.rocketchat_integrations.insertOne({
            _id: hookId,
            type: 'webhook-incoming',
            name: 'Alertmanager (#' + slug + ')',
            enabled: true,
            username: 'rocket.cat',
            channel: ['#' + slug],
            alias: 'Alertmanager Bot',
            token: hookToken,
            scriptEnabled: false,
            _createdAt: now,
            _updatedAt: now
          });
          hookAction = 'created';
        }
        print('__JSON__:' + JSON.stringify({ slug, roomAction, hookAction, hookPath: '/hooks/' + hookId + '/' + hookToken }));
      `;

      const b64 = Buffer.from(jsScript, 'utf-8').toString('base64');
      const tmpFile = `/tmp/rc_prov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.js`;
      const { stdout } = await execAsync(
        `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- sh -c 'echo "${b64}" | base64 -d > ${tmpFile} && mongosh rocketchat --quiet --file ${tmpFile}; rc=$?; rm -f ${tmpFile}; exit $rc'`
      );
      const markerLine = stdout.split('\n').find(l => l.includes('__JSON__:'));
      const jsonStr = markerLine ? markerLine.slice(markerLine.indexOf('__JSON__:') + 9).trim() : '{}';
      const resObj = JSON.parse(jsonStr);
      log(
        'success',
        `  ✓ Canal '#${slug}' (${resObj.roomAction}) + Incoming Webhook '${resObj.hookPath}' (${resObj.hookAction}) prontos no Rocket.Chat.`
      );
    } catch (err) {
      log('error', `  ✗ Falha ao provisionar canal '#${slug}' no Rocket.Chat: ${err.message}`);
    }
  }
}

export async function reconcileTechnicalDebt(clusterName, techDebt = [], log) {
  const context = `kind-${clusterName}`;
  const restarted = new Set();

  for (const td of techDebt) {
    log('warn', `[Pendência Técnica] Resolvendo ajuste em ${td.targetNamespace}/${td.targetName}: ${td.autoFixAction}`);

    try {
      // Patch existing Alertmanager ConfigMap to include Rocket.Chat webhook
      if (td.patchAlertmanagerWebhook) {
        const { configMapName, namespace, webhookUrl } = td.patchAlertmanagerWebhook;
        const newAmYml = yaml.dump(
          {
            global: { resolve_timeout: '5m' },
            route: {
              group_by: ['alertname', 'severity'],
              group_wait: '15s',
              group_interval: '2m',
              repeat_interval: '1h',
              receiver: 'rocketchat-notifications'
            },
            receivers: [
              {
                name: 'rocketchat-notifications',
                webhook_configs: [{ url: webhookUrl, send_resolved: true }]
              }
            ]
          },
          { indent: 2 }
        );
        const cmManifest = yaml.dump(
          {
            apiVersion: 'v1',
            kind: 'ConfigMap',
            metadata: { name: configMapName, namespace },
            data: { 'alertmanager.yml': newAmYml }
          },
          { indent: 2 }
        );
        await this.clusterService.deployManifests(clusterName, cmManifest);
        log('success', `  ✓ ConfigMap ${namespace}/${configMapName} atualizado com webhook do Rocket.Chat.`);
      }

      // Patch existing Prometheus ConfigMap to add RabbitMQ scrape job
      if (td.patchPrometheusScrape) {
        const { configMapName, namespace, jobName, target } = td.patchPrometheusScrape;
        const { stdout } = await execAsync(
          `kubectl get configmap ${configMapName} -n ${namespace} --context ${context} -o json`
        );
        const cmObj = JSON.parse(stdout);
        const currentYml = yaml.load(cmObj.data?.['prometheus.yml'] || '') || {};
        currentYml.scrape_configs = currentYml.scrape_configs || [];
        if (!currentYml.scrape_configs.some(s => s.job_name === jobName)) {
          currentYml.scrape_configs.push({
            job_name: jobName,
            static_configs: [{ targets: [target] }]
          });
        }
        const updatedCm = yaml.dump(
          {
            apiVersion: 'v1',
            kind: 'ConfigMap',
            metadata: { name: configMapName, namespace },
            data: {
              ...(cmObj.data || {}),
              'prometheus.yml': yaml.dump(currentYml, { indent: 2 })
            }
          },
          { indent: 2 }
        );
        await this.clusterService.deployManifests(clusterName, updatedCm);
        log('success', `  ✓ ConfigMap ${namespace}/${configMapName} atualizado com target '${target}'.`);
      }

      // Restart Deployment so mounted ConfigMap changes take effect
      if (td.restartDeployment) {
        const rk = `${td.restartDeployment.namespace}/${td.restartDeployment.name}`;
        if (!restarted.has(rk)) {
          restarted.add(rk);
          await execAsync(
            `kubectl rollout restart deployment/${td.restartDeployment.name} -n ${td.restartDeployment.namespace} --context ${context}`
          );
          log('success', `  ✓ Rollout restart acionado em deployment/${td.restartDeployment.name} (${td.restartDeployment.namespace}).`);
        }
      }
    } catch (err) {
      log('error', `  ✗ Falha ao reconciliar pendência técnica (${td.id}): ${err.message}`);
    }
  }
}

// Real-time Card Advisor: computes integrations, technical debt, and recommendations per card (+ optional Ollama enrichment)
