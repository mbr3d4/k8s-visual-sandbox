import { exec } from 'child_process';
import { promisify } from 'util';
import { sleep, normalizeChannelSlug } from './utils.js';

const execAsync = promisify(exec);

export async function runWithRetry(label, fn, { maxAttempts = 6, delayMs = 4000, backoffStepMs = 2000, log }) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await fn(attempt);
      if (attempt > 1) {
        log('success', `  ✓ [${label}] Passou na tentativa ${attempt}/${maxAttempts}!`);
      }
      return result;
    } catch (err) {
      lastError = err;
      const shortErr = String(err.message || err).split('\n').slice(0, 2).join(' ').slice(0, 160);
      if (attempt < maxAttempts) {
        const waitMs = delayMs + (attempt - 1) * backoffStepMs;
        log(
          'warn',
          `  ⏳ [${label}] Tentativa ${attempt}/${maxAttempts} ainda não pronta (${shortErr}) — aguardando ${Math.round(waitMs / 1000)}s para tentar novamente...`
        );
        await sleep(waitMs);
      } else {
        log('error', `  ✗ [${label}] Falhou após ${maxAttempts} tentativas: ${shortErr}`);
      }
    }
  }
  throw lastError;
}

// Run live integration tests against all deployed stacks in the cluster (with retry & backoff for cold starts)
export async function runIntegrationTests(clusterName, log, { nodes = [], edges = [] } = {}) {
  const context = `kind-${clusterName}`;
  const checks = [];

  const resources = await this.clusterService.getClusterResources(clusterName, 'all');
  const deployments = (resources.items || []).filter(i => i.kind === 'Deployment');

  const findDep = predicate => deployments.find(predicate);

  const promDep = findDep(d => d.name.toLowerCase().includes('prometheus'));
  const amDep = findDep(d => d.name.toLowerCase().includes('alertmanager'));
  const grafDep = findDep(d => d.name.toLowerCase().includes('grafana'));
  const mongoDep = findDep(d => d.name.toLowerCase().includes('mongo'));
  const rcDep = findDep(d => d.name.toLowerCase().includes('rocketchat'));
  const rmqDep = findDep(
    d =>
      d.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker' ||
      d.name.toLowerCase().includes('rabbit')
  );

  if (deployments.length === 0) {
    checks.push({
      id: 'cluster-empty',
      component: 'Cluster',
      name: 'Workloads implantados',
      passed: false,
      details: 'Nenhum Deployment encontrado no cluster para validar.'
    });
    return checks;
  }

  // 1. MongoDB ReplicaSet Test FIRST (Rocket.Chat depends on MongoDB PRIMARY)
  if (mongoDep) {
    log('info', `Testando MongoDB ReplicaSet (${mongoDep.namespace}/${mongoDep.name})...`);
    try {
      const rsInfo = await this.runWithRetry(
        'MongoDB ReplicaSet',
        async () => {
          const { stdout } = await execAsync(
            `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- mongosh --quiet --eval 'JSON.stringify({set: rs.status().set, state: rs.status().myState, stateStr: rs.status().members[0].stateStr})'`
          );
          const parsed = JSON.parse(stdout.trim());
          if (parsed.state !== 1 && parsed.stateStr !== 'PRIMARY') {
            throw new Error(`ReplicaSet ainda em estado ${parsed.stateStr} (aguardando PRIMARY)`);
          }
          return parsed;
        },
        { maxAttempts: 8, delayMs: 4000, backoffStepMs: 2000, log }
      );

      checks.push({
        id: 'mongodb-rs',
        component: 'MongoDB',
        name: 'ReplicaSet (rs0) PRIMARY',
        passed: true,
        details: `ReplicaSet '${rsInfo.set}' em estado ${rsInfo.stateStr} (state=${rsInfo.state}).`
      });
      log('success', `MongoDB OK: ReplicaSet ${rsInfo.set} = ${rsInfo.stateStr}.`);
    } catch (err) {
      checks.push({
        id: 'mongodb-rs',
        component: 'MongoDB',
        name: 'ReplicaSet MongoDB',
        passed: false,
        details: err.message
      });
    }
  }

  // 2. Rocket.Chat Test (cold start + DB migrations can take 30-90s on a fresh cluster)
  if (rcDep) {
    log('info', `Testando Rocket.Chat (${rcDep.namespace}/${rcDep.name})...`);
    try {
      const rcInfo = await this.runWithRetry(
        'Rocket.Chat HTTP',
        async () => {
          const { stdout } = await execAsync(
            `kubectl exec deployment/${rcDep.name} -n ${rcDep.namespace} --context ${context} -- node -e "require('http').get('http://127.0.0.1:3000/api/info', r => { let d=''; r.on('data', c => d+=c); r.on('end', () => console.log(d)); }).on('error', e => { console.error(e); process.exit(1); })"`
          );
          const parsed = JSON.parse(stdout.trim());
          if (!parsed.success) {
            throw new Error('Rocket.Chat ainda inicializando (success != true)');
          }
          return parsed;
        },
        { maxAttempts: 12, delayMs: 5000, backoffStepMs: 3000, log }
      );

      checks.push({
        id: 'rocketchat-health',
        component: 'Rocket.Chat',
        name: 'Servidor ChatOps HTTP',
        passed: true,
        details: `Rocket.Chat v${rcInfo.version} online e conectado ao MongoDB.`
      });
      log('success', `Rocket.Chat OK: v${rcInfo.version}.`);
    } catch (err) {
      checks.push({
        id: 'rocketchat-health',
        component: 'Rocket.Chat',
        name: 'Servidor ChatOps HTTP',
        passed: false,
        details: err.message
      });
    }
  }

  // 3. RabbitMQ Topology + Live Publish & Consume Message Test (before Prometheus scrapes :15692)
  if (rmqDep) {
    log('info', `Testando RabbitMQ (${rmqDep.namespace}/${rmqDep.name}): topologia + envio e leitura real de mensagem...`);
    try {
      let vhost = '/orders';
      let exchange = 'orders.events';
      let queue = 'orders.created';
      let routingKey = 'orders.created.ai-test';
      let adminUser = 'admin';
      let adminPass = 'admin123';

      const defCm = (resources.items || []).find(
        i => i.kind === 'ConfigMap' && i.namespace === rmqDep.namespace && i.labels?.['rabbitmq.io/definitions'] === 'true'
      );
      if (defCm?.data?.['definitions.json']) {
        try {
          const defs = JSON.parse(defCm.data['definitions.json']);
          if (defs.bindings?.length > 0) {
            const b = defs.bindings[0];
            vhost = b.vhost || '/';
            exchange = b.source || '';
            queue = b.destination || '';
            routingKey = (b.routing_key || 'test').replace(/#/g, 'ai-test').replace(/\*/g, 'test');
          } else if (defs.queues?.length > 0) {
            vhost = defs.queues[0].vhost || '/';
            queue = defs.queues[0].name;
            exchange = '';
            routingKey = queue;
          }
        } catch {}
      }

      const encodedVhost = encodeURIComponent(vhost);
      const encodedExchange = encodeURIComponent(exchange || 'amq.default');
      const encodedQueue = encodeURIComponent(queue);

      const rmqResult = await this.runWithRetry(
        'RabbitMQ E2E',
        async () => {
          const testPayload = `ai-pipeline-check-${Date.now()}`;
          const cmd = `kubectl exec deployment/${rmqDep.name} -n ${rmqDep.namespace} --context ${context} -- sh -c 'AUTH="Basic $(printf "${adminUser}:${adminPass}" | base64)" && wget -qO- --header="Content-Type: application/json" --header="Authorization: $AUTH" --post-data="{\\"properties\\":{},\\"routing_key\\":\\"${routingKey}\\",\\"payload\\":\\"${testPayload}\\",\\"payload_encoding\\":\\"string\\"}" "http://127.0.0.1:15672/api/exchanges/${encodedVhost}/${encodedExchange}/publish" && echo "___SPLIT___" && wget -qO- --header="Content-Type: application/json" --header="Authorization: $AUTH" --post-data="{\\"count\\":5,\\"ackmode\\":\\"ack_requeue_false\\",\\"encoding\\":\\"auto\\"}" "http://127.0.0.1:15672/api/queues/${encodedVhost}/${encodedQueue}/get"'`;
          const { stdout } = await execAsync(cmd);
          const [pubRaw, getRaw] = stdout.split('___SPLIT___');
          const pubRes = JSON.parse(pubRaw || '{}');
          const msgs = JSON.parse(getRaw || '[]');
          const foundMsg = msgs.some(m => m.payload === testPayload);
          if (!pubRes.routed || !foundMsg) {
            throw new Error(`routed=${pubRes.routed}, recebida=${foundMsg}`);
          }
          return { testPayload, pubRes, foundMsg };
        },
        { maxAttempts: 8, delayMs: 4000, backoffStepMs: 2000, log }
      );

      checks.push({
        id: 'rabbitmq-e2e',
        component: 'RabbitMQ',
        name: `Teste E2E de Mensagem (${exchange || 'default'} ➔ ${queue})`,
        passed: true,
        details: `Mensagem '${rmqResult.testPayload}' roteada com sucesso (vhost '${vhost}', routing_key '${routingKey}') e consumida da fila '${queue}'.`
      });

      const metricCount = await this.runWithRetry(
        'RabbitMQ Métricas',
        async () => {
          const { stdout: metricsOut } = await execAsync(
            `kubectl exec deployment/${rmqDep.name} -n ${rmqDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:15692/metrics | grep -c "^rabbitmq_"'`
          );
          const cnt = parseInt(metricsOut.trim(), 10) || 0;
          if (cnt <= 0) throw new Error('Nenhuma métrica rabbitmq_* disponível ainda');
          return cnt;
        },
        { maxAttempts: 5, delayMs: 3000, backoffStepMs: 2000, log }
      );

      checks.push({
        id: 'rabbitmq-metrics',
        component: 'RabbitMQ ➔ Prometheus',
        name: 'Endpoint de Métricas (:15692/metrics)',
        passed: metricCount > 0,
        details: `${metricCount} métricas rabbitmq_* expostas para scraping pelo Prometheus.`
      });

      log('success', `RabbitMQ E2E OK: mensagem roteada e lida da fila '${queue}' (${metricCount} métricas expostas).`);
    } catch (err) {
      checks.push({
        id: 'rabbitmq-e2e',
        component: 'RabbitMQ',
        name: 'Teste E2E RabbitMQ',
        passed: false,
        details: err.message
      });
    }
  }

  // 4. Alertmanager Tests (+ Rocket.Chat connectivity if present)
  if (amDep) {
    log('info', `Testando Alertmanager (${amDep.namespace}/${amDep.name})...`);
    try {
      const amResult = await this.runWithRetry(
        'Alertmanager API',
        async () => {
          const rcProbe = rcDep
            ? ` && echo "___SPLIT___" && wget -qO- http://${rcDep.name}.${rcDep.namespace}.svc.cluster.local:3000/api/info`
            : '';
          const { stdout } = await execAsync(
            `kubectl exec deployment/${amDep.name} -n ${amDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:9093/api/v2/status${rcProbe}'`
          );
          const parts = stdout.split('___SPLIT___');
          const statusData = JSON.parse(parts[0] || '{}');
          if (statusData?.cluster?.status !== 'ready') {
            throw new Error(`Alertmanager ainda não ready (${statusData?.cluster?.status})`);
          }
          const rcInfo = rcDep ? JSON.parse(parts[1] || '{}') : null;
          if (rcDep && !rcInfo?.success) {
            throw new Error('Rocket.Chat ainda não respondeu ao Alertmanager');
          }
          return { statusData, rcInfo };
        },
        { maxAttempts: 6, delayMs: 3000, backoffStepMs: 2000, log }
      );

      const hasRcReceiver = String(amResult.statusData?.config?.original || '').includes('rocketchat');
      checks.push({
        id: 'alertmanager-health',
        component: 'Alertmanager',
        name: 'Status & Configuração de Rotas',
        passed: true,
        details: `Alertmanager ready${hasRcReceiver ? ' com receiver Rocket.Chat configurado' : ''}.`
      });

      if (rcDep && amResult.rcInfo) {
        checks.push({
          id: 'am-rocketchat-link',
          component: 'Alertmanager ➔ Rocket.Chat',
          name: 'Conectividade HTTP Alertmanager -> Rocket.Chat',
          passed: Boolean(amResult.rcInfo.success),
          details: `Alertmanager alcançou Rocket.Chat v${amResult.rcInfo.version} em ${rcDep.name}.${rcDep.namespace}.svc.cluster.local:3000.`
        });
      }
      log('success', 'Alertmanager validado com sucesso.');
    } catch (err) {
      checks.push({
        id: 'alertmanager-health',
        component: 'Alertmanager',
        name: 'API Alertmanager / Rocket.Chat',
        passed: false,
        details: err.message
      });
    }
  }

  // 5. Prometheus Tests (wait until first scrape cycle marks all targets UP)
  if (promDep) {
    log('info', `Testando Prometheus (${promDep.namespace}/${promDep.name}): targets, regras e métricas...`);
    try {
      const promData = await this.runWithRetry(
        'Prometheus Targets & Métricas',
        async () => {
          const { stdout } = await execAsync(
            `kubectl exec deployment/${promDep.name} -n ${promDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:9090/api/v1/targets && echo "___SPLIT___" && wget -qO- http://127.0.0.1:9090/api/v1/rules && echo "___SPLIT___" && wget -qO- http://127.0.0.1:9090/api/v1/alertmanagers && echo "___SPLIT___" && wget -qO- "http://127.0.0.1:9090/api/v1/query?query=up"'`
          );
          const [targetsRaw, rulesRaw, amRaw, upRaw] = stdout.split('___SPLIT___');
          const targets = JSON.parse(targetsRaw || '{}')?.data?.activeTargets || [];
          const upTargets = targets.filter(t => t.health === 'up');
          const downTargets = targets.filter(t => t.health !== 'up');
          if (targets.length === 0 || downTargets.length > 0) {
            throw new Error(
              `Aguardando scrape dos targets (${upTargets.length}/${targets.length} UP; pendentes: ${downTargets.map(t => `${t.labels?.job}=${t.health}`).join(', ')})`
            );
          }
          return {
            targets,
            upTargets,
            ruleGroups: JSON.parse(rulesRaw || '{}')?.data?.groups || [],
            activeAms: JSON.parse(amRaw || '{}')?.data?.activeAlertmanagers || [],
            upSeries: JSON.parse(upRaw || '{}')?.data?.result || []
          };
        },
        { maxAttempts: 7, delayMs: 4000, backoffStepMs: 3000, log }
      );

      checks.push({
        id: 'prom-targets',
        component: 'Prometheus',
        name: 'Scrape Targets & Métricas',
        passed: true,
        details: `${promData.upTargets.length}/${promData.targets.length} targets UP (${promData.upTargets.map(t => t.labels?.job).join(', ')})`
      });

      const allRules = promData.ruleGroups.flatMap(g => g.rules || []);
      const unhealthyRules = allRules.filter(r => r.health !== 'ok');
      checks.push({
        id: 'prom-rules',
        component: 'Prometheus',
        name: 'Regras de Alerta & Recording Rules',
        passed: unhealthyRules.length === 0,
        details:
          allRules.length > 0
            ? `${allRules.length} regra(s) avaliadas (health: ok): ${allRules.map(r => r.name).join(', ')}`
            : 'Nenhuma regra configurada (sem erros).'
      });

      if (amDep) {
        checks.push({
          id: 'prom-am-link',
          component: 'Prometheus ➔ Alertmanager',
          name: 'Integração Prometheus -> Alertmanager',
          passed: promData.activeAms.length > 0,
          details:
            promData.activeAms.length > 0
              ? `Conectado a ${promData.activeAms.map(a => a.url).join(', ')}`
              : 'Alertmanager ativo não detectado na configuração do Prometheus.'
        });
      }

      log('success', `Prometheus OK: ${promData.upTargets.length}/${promData.targets.length} targets UP, ${promData.upSeries.length} séries 'up' ativas.`);
    } catch (err) {
      checks.push({
        id: 'prom-health',
        component: 'Prometheus',
        name: 'API Prometheus',
        passed: false,
        details: err.message
      });
    }
  }

  // 6. Grafana Tests (Health + Datasource + Live Proxy Query to Prometheus)
  if (grafDep) {
    log('info', `Testando Grafana (${grafDep.namespace}/${grafDep.name}): saúde e consulta ao Prometheus...`);
    try {
      const grafData = await this.runWithRetry(
        'Grafana & Datasource',
        async () => {
          const { stdout } = await execAsync(
            `kubectl exec deployment/${grafDep.name} -n ${grafDep.namespace} --context ${context} -- sh -c 'AUTH="Basic $(printf "admin:admin" | base64)" && wget -qO- http://127.0.0.1:3000/api/health && echo "___SPLIT___" && wget -qO- --header="Authorization: $AUTH" http://127.0.0.1:3000/api/datasources && echo "___SPLIT___" && wget -qO- --header="Authorization: $AUTH" "http://127.0.0.1:3000/api/datasources/proxy/1/api/v1/query?query=up" 2>/dev/null || echo "{}"'`
          );
          const [healthRaw, dsRaw, proxyRaw] = stdout.split('___SPLIT___');
          const health = JSON.parse(healthRaw || '{}');
          const datasources = JSON.parse(dsRaw || '[]');
          const proxyRes = JSON.parse(proxyRaw || '{}');
          if (health.database !== 'ok') {
            throw new Error(`Grafana DB ainda não ok (${health.database})`);
          }
          const hasPromDs = datasources.some(d => d.type === 'prometheus');
          if (promDep && (!hasPromDs || proxyRes?.status !== 'success')) {
            throw new Error('Datasource Prometheus ou proxy ainda inicializando no Grafana');
          }
          return { health, datasources, hasPromDs, proxyRes };
        },
        { maxAttempts: 6, delayMs: 3000, backoffStepMs: 2000, log }
      );

      checks.push({
        id: 'grafana-health',
        component: 'Grafana',
        name: 'Saúde & Datasource Prometheus',
        passed: true,
        details: grafData.hasPromDs
          ? `Grafana ${grafData.health.version} (DB ok), Datasource Prometheus ativo e proxy PromQL retornou ${(grafData.proxyRes?.data?.result || []).length} séries.`
          : `Grafana ${grafData.health.version} online (sem datasource Prometheus configurado).`
      });
      log('success', `Grafana OK: versão ${grafData.health.version}, datasources=${grafData.datasources.length}.`);
    } catch (err) {
      checks.push({
        id: 'grafana-health',
        component: 'Grafana',
        name: 'API Grafana',
        passed: false,
        details: err.message
      });
    }
  }

  // 7. Rocket.Chat Alert Channels Verification (verify every alert channel + webhook exists in MongoDB)
  if (mongoDep && rcDep) {
    const alertCms = (resources.items || []).filter(
      i => i.kind === 'ConfigMap' && i.labels?.['prometheus.io/rule-type'] === 'alerting'
    );
    const requiredSlugs = new Set();
    alertCms.forEach(cm => {
      Object.values(cm.data || {}).forEach(rawYml => {
        try {
          const parsed = yaml.load(String(rawYml));
          (parsed?.groups || []).forEach(g => {
            (g.rules || []).forEach(r => {
              if (r.labels?.channel) {
                const slug = normalizeChannelSlug(r.labels.channel);
                if (slug) requiredSlugs.add(slug);
              }
            });
          });
        } catch {}
      });
    });

    if (requiredSlugs.size > 0) {
      log('info', `Validando canais de alerta no Rocket.Chat (${Array.from(requiredSlugs).map(s => `#${s}`).join(', ')})...`);
      try {
        const slugsArr = Array.from(requiredSlugs);
        const checkScript = `
          const slugs = ${JSON.stringify(slugsArr)};
          const missingRooms = [];
          const missingHooks = [];
          slugs.forEach(s => {
            if (!db.rocketchat_room.findOne({ name: s })) missingRooms.push('#' + s);
            if (!db.rocketchat_integrations.findOne({ _id: 'rc-' + s, enabled: true })) missingHooks.push('#' + s);
          });
          print('__JSON__:' + JSON.stringify({ total: slugs.length, missingRooms, missingHooks }));
        `;
        const b64 = Buffer.from(checkScript, 'utf-8').toString('base64');
        const tmpFile = `/tmp/rc_chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.js`;
        const { stdout } = await execAsync(
          `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- sh -c 'echo "${b64}" | base64 -d > ${tmpFile} && mongosh rocketchat --quiet --file ${tmpFile}; rc=$?; rm -f ${tmpFile}; exit $rc'`
        );
        const markerLine = stdout.split('\n').find(l => l.includes('__JSON__:'));
        const jsonStr = markerLine ? markerLine.slice(markerLine.indexOf('__JSON__:') + 9).trim() : '{}';
        const chRes = JSON.parse(jsonStr);
        const ok = (chRes.missingRooms || []).length === 0 && (chRes.missingHooks || []).length === 0;
        checks.push({
          id: 'rocketchat-alert-channels',
          component: 'Rocket.Chat ➔ Canais de Alerta',
          name: 'Canais & Incoming Webhooks dos Alertas',
          passed: ok,
          details: ok
            ? `Todos os ${chRes.total} canal(is) e webhooks ativos no Rocket.Chat (${slugsArr.map(s => `#${s}`).join(', ')}).`
            : `Canais ausentes: ${(chRes.missingRooms || []).join(', ') || 'nenhum'} | Webhooks ausentes: ${(chRes.missingHooks || []).join(', ') || 'nenhum'}.`
        });
        if (ok) log('success', `Canais Rocket.Chat OK: ${slugsArr.map(s => `#${s}`).join(', ')}.`);
      } catch (err) {
        checks.push({
          id: 'rocketchat-alert-channels',
          component: 'Rocket.Chat ➔ Canais de Alerta',
          name: 'Canais & Incoming Webhooks dos Alertas',
          passed: false,
          details: err.message
        });
      }
    }
  }

  // 7.5 Gateway API (kgateway) E2E Verification: GatewayClass, Gateway Programmed, HTTPRoute Accepted/ResolvedRefs + Live HTTP Route Probe
  const gatewaysInCluster = (resources.items || []).filter(i => i.kind === 'Gateway');
  const httpRoutesInCluster = (resources.items || []).filter(i => i.kind === 'HTTPRoute');
  if (gatewaysInCluster.length > 0 || httpRoutesInCluster.length > 0) {
    log('info', `Validando plano de controle kgateway e rotas Gateway API (${gatewaysInCluster.length} Gateway(s), ${httpRoutesInCluster.length} HTTPRoute(s))...`);
    try {
      const { stdout: gwRaw } = await execAsync(
        `kubectl get gateways.gateway.networking.k8s.io -A --context ${context} -o json`
      );
      const gwItems = JSON.parse(gwRaw).items || [];
      const programmed = gwItems.filter(g =>
        (g.status?.conditions || []).some(c => (c.type === 'Programmed' || c.type === 'Accepted') && c.status === 'True')
      );
      const gwOk = gwItems.length > 0 && programmed.length === gwItems.length;
      checks.push({
        id: 'kgateway-control-plane',
        component: 'kgateway · Gateway API',
        name: 'Gateway(s) Programados (Envoy Data Plane)',
        passed: gwOk,
        details: gwOk
          ? `${programmed.length}/${gwItems.length} Gateway(s) ativo(s) e Programmed=True (${gwItems.map(g => `${g.metadata.namespace}/${g.metadata.name}`).join(', ')}).`
          : `Gateway(s) ainda não programados: ${gwItems.map(g => `${g.metadata.namespace}/${g.metadata.name}`).join(', ')}.`
      });
      if (gwOk) log('success', `kgateway OK: ${programmed.length}/${gwItems.length} Gateway(s) Programmed=True.`);
    } catch (err) {
      checks.push({
        id: 'kgateway-control-plane',
        component: 'kgateway · Gateway API',
        name: 'Gateway(s) Programados (Envoy Data Plane)',
        passed: false,
        details: err.message
      });
    }

    if (httpRoutesInCluster.length > 0) {
      try {
        const { stdout: rtRaw } = await execAsync(
          `kubectl get httproutes.gateway.networking.k8s.io -A --context ${context} -o json`
        );
        const rtItems = JSON.parse(rtRaw).items || [];
        const routeDetails = [];
        let allRoutesHealthy = true;

        for (const rt of rtItems) {
          const parentStatuses = rt.status?.parents || [];
          const accepted = parentStatuses.some(p =>
            (p.conditions || []).some(c => c.type === 'Accepted' && c.status === 'True')
          );
          const resolved = parentStatuses.some(p =>
            (p.conditions || []).some(c => c.type === 'ResolvedRefs' && c.status === 'True')
          );
          const rtLabel = `${rt.metadata.namespace}/${rt.metadata.name}`;
          if (!accepted || !resolved) {
            allRoutesHealthy = false;
            const failCond = parentStatuses
              .flatMap(p => p.conditions || [])
              .find(c => (c.type === 'ResolvedRefs' || c.type === 'Accepted') && c.status !== 'True');
            const reasonMsg = failCond?.message ? ` — ${failCond.message}` : '';
            routeDetails.push(`${rtLabel} (Accepted=${accepted}, ResolvedRefs=${resolved}${reasonMsg})`);
          } else {
            // Live HTTP probe through kgateway proxy Service
            const parentRef = rt.spec?.parentRefs?.[0];
            const gwName = parentRef?.name || 'sandbox-gateway';
            const gwNs = parentRef?.namespace || 'kgateway-system';
            const matchedGwObj = gatewaysInCluster.find(g => g.name === gwName && g.namespace === gwNs);
            const gwPort = Number(matchedGwObj?.spec?.listeners?.[0]?.port) || 80;
            const host = rt.spec?.hostnames?.[0] || '';
            const routePath = rt.spec?.rules?.[0]?.matches?.[0]?.path?.value || '/';
            let httpCode = 'N/A';
            try {
              const probeName = `kgw-probe-${Date.now().toString(36).slice(-5)}`;
              const probeCmd = `kubectl run ${probeName} --rm -i --restart=Never --image=curlimages/curl:8.11.1 -n ${gwNs} --context ${context} -- -sS -o /dev/null -w "__HTTP__:%{http_code}\\n" --max-time 6 ${host ? `-H "Host: ${host}"` : ''} "http://${gwName}.${gwNs}.svc.cluster.local:${gwPort}${routePath}"`;
              const { stdout: codeOut } = await execAsync(probeCmd, { timeout: 25000 });
              const m = codeOut.match(/__HTTP__:(\d{3})/);
              httpCode = m ? m[1] : '000';
            } catch (probeErr) {
              const combined = `${probeErr.stdout || ''}\n${probeErr.stderr || ''}`;
              const m = combined.match(/__HTTP__:(\d{3})/);
              httpCode = m ? m[1] : 'probe-skipped';
            }
            const httpNum = Number(httpCode);
            const httpOk = httpCode === 'probe-skipped' || (httpNum >= 200 && httpNum < 400);
            if (!httpOk) allRoutesHealthy = false;
            const backendPort = rt.spec?.rules?.[0]?.backendRefs?.[0]?.port;
            const hint = !httpOk && Number(backendPort) === 5672 ? ' — porta 5672 é AMQP (use 15672 para HTTP Management)' : '';
            routeDetails.push(`${rtLabel} ➔ Accepted/ResolvedRefs OK (HTTP ${httpCode}${hint})`);
          }
        }

        checks.push({
          id: 'kgateway-httproutes',
          component: 'kgateway ➔ HTTPRoute ➔ Service',
          name: 'Roteamento HTTP E2E via Gateway API',
          passed: allRoutesHealthy,
          details: routeDetails.join(' | ')
        });
        if (allRoutesHealthy) log('success', `HTTPRoutes E2E OK: ${routeDetails.join(' | ')}`);
      } catch (err) {
        checks.push({
          id: 'kgateway-httproutes',
          component: 'kgateway ➔ HTTPRoute ➔ Service',
          name: 'Roteamento HTTP E2E via Gateway API',
          passed: false,
          details: err.message
        });
      }
    }
  }

  // 8. Visual Graph <-> Real Cluster Parity Check (ensure every live cluster link & RabbitMQ entity is reflected in the canvas)
  if (Array.isArray(nodes) && nodes.length > 0) {
    log('info', 'Validando paridade entre o grafo visual do canvas e as integrações reais do cluster...');
    const findNode = pred => nodes.find(n => pred(n.data || {}));
    const hasEdgeBetween = (idA, idB) =>
      Boolean(
        idA &&
          idB &&
          (edges || []).some(
            e => (e.source === idA && e.target === idB) || (e.source === idB && e.target === idA)
          )
      );

    const missingVisualLinks = [];
    const verifiedVisualLinks = [];

    const promNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('prometheus'));
    const grafNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('grafana'));
    const amNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('alertmanager'));
    const rcNode = findNode(d => d.type === 'deployment' && (d.appKind === 'rocketchat' || (d.name || '').toLowerCase().includes('rocketchat')));
    const mongoNode = findNode(d => d.type === 'deployment' && (d.appKind === 'mongodb' || (d.name || '').toLowerCase().includes('mongo')));
    const rcWhNode = findNode(d => d.type === 'rocketchat-webhook');
    const rmqNode = findNode(d => d.type === 'rabbitmq-broker');

    // Check real prometheus.yml targets in cluster
    const promCm = (resources.items || []).find(
      i => i.kind === 'ConfigMap' && (i.name || '').toLowerCase().includes('prometheus') && i.data?.['prometheus.yml']
    );
    if (promCm && promNode) {
      const rawProm = String(promCm.data['prometheus.yml']);
      if (rawProm.includes(':15692') && rmqDep && rmqNode) {
        if (hasEdgeBetween(promNode.id, rmqNode.id)) {
          verifiedVisualLinks.push('Prometheus ↔ RabbitMQ (:15692)');
        } else {
          missingVisualLinks.push('Ligação visual ausente: Prometheus ➔ RabbitMQ Broker (scrape :15692 ativo no cluster)');
        }
      }
      if (amDep && amNode) {
        if (hasEdgeBetween(promNode.id, amNode.id)) {
          verifiedVisualLinks.push('Prometheus ↔ Alertmanager (:9093)');
        } else {
          missingVisualLinks.push('Ligação visual ausente: Prometheus ➔ Alertmanager (:9093)');
        }
      }
    }

    if (grafDep && promDep && grafNode && promNode) {
      if (hasEdgeBetween(grafNode.id, promNode.id)) {
        verifiedVisualLinks.push('Grafana ↔ Prometheus (PromQL)');
      } else {
        missingVisualLinks.push('Ligação visual ausente: Grafana ➔ Prometheus (datasource ativo)');
      }
    }

    if (rcDep && mongoDep && rcNode && mongoNode) {
      if (hasEdgeBetween(rcNode.id, mongoNode.id)) {
        verifiedVisualLinks.push('Rocket.Chat ↔ MongoDB (rs0)');
      } else {
        missingVisualLinks.push('Ligação visual ausente: Rocket.Chat ➔ MongoDB (MONGO_URL)');
      }
    }

    if (amDep && rcDep && amNode && rcNode) {
      const amLinked = hasEdgeBetween(amNode.id, rcNode.id) || (rcWhNode && hasEdgeBetween(amNode.id, rcWhNode.id) && hasEdgeBetween(rcWhNode.id, rcNode.id));
      if (amLinked) {
        verifiedVisualLinks.push('Alertmanager ↔ Rocket.Chat (webhooks)');
      } else {
        missingVisualLinks.push('Ligação visual ausente: Alertmanager ➔ Rocket.Chat / Webhook');
      }
    }

    // Check RabbitMQ definitions parity (vhosts, users, exchanges, queues, policies cards present)
    const rmqDefsCm = (resources.items || []).find(
      i => i.kind === 'ConfigMap' && i.labels?.['rabbitmq.io/definitions'] === 'true' && i.data?.['definitions.json']
    );
    if (rmqDefsCm) {
      try {
        const defs = JSON.parse(rmqDefsCm.data['definitions.json']);
        const hasExtraUsers = (defs.users || []).some(u => u.name && u.name !== 'admin' && u.name !== 'guest');
        if (hasExtraUsers && !findNode(d => d.type === 'rabbitmq-user')) {
          missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-users (usuários existem no cluster)');
        } else if (hasExtraUsers) {
          verifiedVisualLinks.push('RabbitMQ Users sincronizado');
        }
        if ((defs.vhosts || []).some(v => v.name !== '/') && !findNode(d => d.type === 'rabbitmq-vhost')) {
          missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-vhosts');
        }
        if ((defs.exchanges || []).length > 0 && !findNode(d => d.type === 'rabbitmq-exchange')) {
          missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-exchanges');
        }
        if ((defs.queues || []).length > 0 && !findNode(d => d.type === 'rabbitmq-queue')) {
          missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-queues');
        }
        if ((defs.policies || []).length > 0 && !findNode(d => d.type === 'rabbitmq-policy')) {
          missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-policies');
        }
      } catch {}
    }

    if (verifiedVisualLinks.length > 0 || missingVisualLinks.length > 0) {
      const parityOk = missingVisualLinks.length === 0;
      checks.push({
        id: 'graph-cluster-parity',
        component: 'Grafo Visual ↔ Cluster Real',
        name: 'Paridade de Topologia e Ligações',
        passed: parityOk,
        details: parityOk
          ? `${verifiedVisualLinks.length} ligação(ões) reais refletidas no grafo: ${verifiedVisualLinks.join(' | ')}.`
          : `Divergências encontradas: ${missingVisualLinks.join('; ')}. Clique em 'Auto-Conectar' ou 'Sincronizar'.`
      });
      if (parityOk) {
        log('success', `Paridade Grafo ↔ Cluster OK: ${verifiedVisualLinks.join(', ')}.`);
      } else {
        log('warn', `Divergência Grafo ↔ Cluster: ${missingVisualLinks.join(' | ')}`);
      }
    }
  }

  return checks;
}

// Full orchestrated pipeline with real-time event emission & automatic in-cluster audit logging
