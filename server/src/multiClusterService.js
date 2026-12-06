import { exec, spawn } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);
const KGATEWAY_NS = 'kgateway-system';

function sanitizeName(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

async function execKubectlJson(context, args) {
  try {
    const { stdout } = await execAsync(
      `kubectl --context ${context} ${args} -o json`,
      { timeout: 12000, maxBuffer: 5 * 1024 * 1024 }
    );
    return JSON.parse(stdout || '{}');
  } catch {
    return { items: [] };
  }
}

async function applyYamlToContext(context, yaml) {
  return new Promise((resolve, reject) => {
    const proc = spawn('kubectl', ['--context', context, 'apply', '-f', '-']);
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', d => { stdout += d.toString(); });
    proc.stderr.on('data', d => { stderr += d.toString(); });
    proc.on('close', code => {
      if (code === 0) resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
      else reject(new Error(stderr.trim() || `kubectl apply falhou (exit ${code})`));
    });
    proc.stdin.write(yaml);
    proc.stdin.end();
  });
}

export async function getClusterNodeIp(clusterName) {
  try {
    const { stdout } = await execAsync(
      `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' ${clusterName}-control-plane`,
      { timeout: 6000 }
    );
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

function evaluateRouteHealth(route) {
  const parents = route?.status?.parents || [];
  if (parents.length === 0) {
    return { health: 'error', reason: 'HTTPRoute sem parent status (Gateway não aceitou a rota)' };
  }
  for (const p of parents) {
    const conds = p.conditions || [];
    const accepted = conds.find(c => c.type === 'Accepted');
    const resolved = conds.find(c => c.type === 'ResolvedRefs');
    if (accepted && accepted.status !== 'True') {
      return { health: 'error', reason: `Accepted=False: ${accepted.message || accepted.reason || 'Rota rejeitada'}` };
    }
    if (resolved && resolved.status !== 'True') {
      return { health: 'error', reason: `ResolvedRefs=False: ${resolved.message || resolved.reason || 'Backend não resolvido'}` };
    }
  }
  return { health: 'ok', reason: 'Accepted & ResolvedRefs=True' };
}

export async function getMultiClusterTopology(clusterService) {
  const rawClusters = await clusterService.listClusters();

  const inspected = await Promise.all(
    rawClusters.map(async c => {
      const ctx = `kind-${c.name}`;
      if (c.status !== 'Running') {
        return {
          name: c.name,
          context: ctx,
          status: c.status,
          nodeIp: null,
          kgatewayInstalled: Boolean(c.kgatewayInstalled),
          gateway: null,
          workloadsCount: 0,
          localRoutes: [],
          health: 'error',
          _rawBackends: [],
          _rawRoutes: []
        };
      }

      const [nodeIp, gwList, svcList, backendList, routeList, deployList] = await Promise.all([
        getClusterNodeIp(c.name),
        execKubectlJson(ctx, `get gateways.gateway.networking.k8s.io -A`),
        execKubectlJson(ctx, `get svc -n ${KGATEWAY_NS}`),
        execKubectlJson(ctx, `get backends.gateway.kgateway.dev -A`),
        execKubectlJson(ctx, `get httproutes.gateway.networking.k8s.io -A`),
        execKubectlJson(ctx, `get deployments -A`)
      ]);

      const gateways = gwList.items || [];
      const primaryGw =
        gateways.find(g => g.metadata?.name === 'sandbox-gateway') || gateways[0] || null;

      let gatewayInfo = null;
      if (primaryGw) {
        const gwName = primaryGw.metadata?.name || 'sandbox-gateway';
        const gwNs = primaryGw.metadata?.namespace || KGATEWAY_NS;
        const listenerPort = primaryGw.spec?.listeners?.[0]?.port || 80;
        const programmedCond = (primaryGw.status?.conditions || []).find(
          cond => cond.type === 'Programmed'
        );
        const programmed = programmedCond?.status === 'True';
        const gwSvc = (svcList.items || []).find(s => s.metadata?.name === gwName);
        const svcPortObj =
          gwSvc?.spec?.ports?.find(p => p.port === listenerPort) || gwSvc?.spec?.ports?.[0];
        const nodePort = svcPortObj?.nodePort || null;
        gatewayInfo = {
          name: gwName,
          namespace: gwNs,
          port: listenerPort,
          nodePort,
          programmed,
          endpoint: nodeIp && nodePort ? `${nodeIp}:${nodePort}` : null
        };
      }

      const userDeploys = (deployList.items || []).filter(
        d => !['kube-system', 'local-path-storage', KGATEWAY_NS].includes(d.metadata?.namespace)
      );

      const allRoutes = routeList.items || [];
      const localRoutes = [];
      for (const r of allRoutes) {
        const refs = (r.spec?.rules || []).flatMap(rule => rule.backendRefs || []);
        const isCross =
          r.metadata?.labels?.['k8s-visual-sandbox/cross-cluster'] === 'true' ||
          refs.some(ref => ref.kind === 'Backend' || (ref.group || '').includes('kgateway'));
        if (!isCross) {
          const st = evaluateRouteHealth(r);
          localRoutes.push({
            name: r.metadata?.name,
            namespace: r.metadata?.namespace || 'default',
            hostnames: r.spec?.hostnames || [],
            backendService: refs[0]?.name || '',
            backendPort: refs[0]?.port || 80,
            health: st.health,
            healthReason: st.reason
          });
        }
      }

      const hasUnhealthyLocal = localRoutes.some(r => r.health === 'error');
      const health =
        gatewayInfo && !gatewayInfo.programmed
          ? 'error'
          : hasUnhealthyLocal
            ? 'degraded'
            : 'ok';

      return {
        name: c.name,
        context: ctx,
        status: c.status,
        nodeIp,
        kgatewayInstalled: Boolean(c.kgatewayInstalled || primaryGw),
        gateway: gatewayInfo,
        workloadsCount: userDeploys.length,
        localRoutes,
        health,
        _rawBackends: backendList.items || [],
        _rawRoutes: allRoutes
      };
    })
  );

  // Build endpoint -> cluster lookup
  const endpointToCluster = new Map();
  const ipToCluster = new Map();
  for (const cl of inspected) {
    if (cl.gateway?.endpoint) endpointToCluster.set(cl.gateway.endpoint, cl);
    if (cl.nodeIp) ipToCluster.set(cl.nodeIp, cl);
  }

  const links = [];
  for (const src of inspected) {
    const backendMap = new Map();
    for (const be of src._rawBackends) {
      const key = `${be.metadata?.namespace || KGATEWAY_NS}/${be.metadata?.name}`;
      backendMap.set(key, be);
    }

    for (const r of src._rawRoutes) {
      const rNs = r.metadata?.namespace || 'default';
      const refs = (r.spec?.rules || []).flatMap(rule => rule.backendRefs || []);
      const beRef = refs.find(
        ref => ref.kind === 'Backend' || (ref.group || '').includes('kgateway')
      );
      if (!beRef) continue;

      const beNs = beRef.namespace || rNs;
      const beObj = backendMap.get(`${beNs}/${beRef.name}`);
      const staticHost = beObj?.spec?.static?.hosts?.[0];
      const targetEndpoint = staticHost ? `${staticHost.host}:${staticHost.port}` : null;

      let targetClusterName =
        r.metadata?.labels?.['k8s-visual-sandbox/target-cluster'] ||
        beObj?.metadata?.labels?.['k8s-visual-sandbox/remote-cluster'] ||
        null;

      if (!targetClusterName && targetEndpoint && endpointToCluster.has(targetEndpoint)) {
        targetClusterName = endpointToCluster.get(targetEndpoint).name;
      }
      if (!targetClusterName && staticHost?.host && ipToCluster.has(staticHost.host)) {
        targetClusterName = ipToCluster.get(staticHost.host).name;
      }

      if (!targetClusterName) continue;

      const targetObj = inspected.find(c => c.name === targetClusterName);
      const routeHealth = evaluateRouteHealth(r);
      let linkHealth = routeHealth.health;
      let healthReason = routeHealth.reason;

      if (!targetObj || targetObj.status !== 'Running') {
        linkHealth = 'error';
        healthReason = `Cluster destino '${targetClusterName}' não está em execução.`;
      } else if (!targetObj.gateway?.programmed) {
        linkHealth = 'error';
        healthReason = `Gateway do cluster destino '${targetClusterName}' não está Programmed.`;
      } else if (
        targetEndpoint &&
        targetObj.gateway?.endpoint &&
        targetEndpoint !== targetObj.gateway.endpoint
      ) {
        linkHealth = 'error';
        healthReason = `Drift de endpoint: Backend aponta para ${targetEndpoint}, mas o Gateway de '${targetClusterName}' está em ${targetObj.gateway.endpoint}.`;
      }

      links.push({
        id: `${src.name}__${targetClusterName}__${r.metadata?.name}`,
        sourceCluster: src.name,
        targetCluster: targetClusterName,
        backendName: beRef.name,
        routeName: r.metadata?.name,
        namespace: rNs,
        hostnames: r.spec?.hostnames || [],
        targetEndpoint,
        health: linkHealth,
        healthReason
      });
    }
  }

  const clusters = inspected.map(({ _rawBackends, _rawRoutes, ...rest }) => rest);
  return {
    clusters,
    links,
    timestamp: new Date().toISOString()
  };
}

async function provisionDefaultEchoApp(clusterName, hostname, gatewayName = 'sandbox-gateway', gatewayNamespace = KGATEWAY_NS) {
  const ctx = `kind-${clusterName}`;
  const appName = sanitizeName(`${clusterName}-echo`);
  const routeName = `${appName}-route`;
  const yaml = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${appName}
  namespace: default
  labels:
    app: ${appName}
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ${appName}
  template:
    metadata:
      labels:
        app: ${appName}
    spec:
      containers:
        - name: echo
          image: python:3.12-alpine
          ports:
            - containerPort: 8080
          command:
            - python3
            - -c
            - |
              import http.server, json, socket
              class H(http.server.BaseHTTPRequestHandler):
                  def do_GET(self):
                      body = json.dumps({
                          "cluster": ${JSON.stringify(clusterName)},
                          "service": ${JSON.stringify(appName)},
                          "pod": socket.gethostname(),
                          "path": self.path,
                          "host": self.headers.get("Host", ""),
                          "status": "ok"
                      }).encode()
                      self.send_response(200)
                      self.send_header("Content-Type", "application/json")
                      self.end_headers()
                      self.wfile.write(body)
              http.server.HTTPServer(("0.0.0.0", 8080), H).serve_forever()
---
apiVersion: v1
kind: Service
metadata:
  name: ${appName}
  namespace: default
  labels:
    app: ${appName}
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  selector:
    app: ${appName}
  ports:
    - name: http
      port: 8080
      targetPort: 8080
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: ${routeName}
  namespace: default
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  parentRefs:
    - name: ${gatewayName}
      namespace: ${gatewayNamespace}
  hostnames:
    - ${hostname}
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ${appName}
          port: 8080
`;
  await applyYamlToContext(ctx, yaml);
  try {
    await execAsync(`kubectl --context ${ctx} rollout status deploy/${appName} -n default --timeout=45s`, {
      timeout: 50000
    });
  } catch {}
  return { appName, routeName, hostname };
}

export async function connectClusters(
  clusterService,
  { sourceCluster, targetCluster, hostname, routeName, autoProvisionEcho = true }
) {
  if (!sourceCluster || !targetCluster) {
    throw new Error('sourceCluster e targetCluster são obrigatórios.');
  }
  if (sourceCluster === targetCluster) {
    throw new Error('Cluster de origem e destino não podem ser o mesmo.');
  }

  let topo = await getMultiClusterTopology(clusterService);
  let src = topo.clusters.find(c => c.name === sourceCluster);
  let dst = topo.clusters.find(c => c.name === targetCluster);

  if (!src || src.status !== 'Running') {
    throw new Error(`Cluster origem '${sourceCluster}' não encontrado ou parado.`);
  }
  if (!dst || dst.status !== 'Running') {
    throw new Error(`Cluster destino '${targetCluster}' não encontrado ou parado.`);
  }

  // Auto-install kgateway on source or target if missing
  const autoActions = [];
  if (!src.gateway?.programmed && typeof clusterService.installKgateway === 'function') {
    await clusterService.installKgateway(sourceCluster);
    autoActions.push(`kgateway instalado automaticamente em '${sourceCluster}'`);
  }
  if (!dst.gateway?.nodePort && typeof clusterService.installKgateway === 'function') {
    await clusterService.installKgateway(targetCluster);
    autoActions.push(`kgateway instalado automaticamente em '${targetCluster}'`);
  }
  if (autoActions.length > 0) {
    topo = await getMultiClusterTopology(clusterService);
    src = topo.clusters.find(c => c.name === sourceCluster);
    dst = topo.clusters.find(c => c.name === targetCluster);
  }

  if (!dst?.nodeIp || !dst?.gateway?.nodePort) {
    throw new Error(
      `Cluster destino '${targetCluster}' não possui Gateway kgateway com NodePort ativo.`
    );
  }

  const resolvedHost =
    (hostname || '').trim() ||
    dst.localRoutes?.[0]?.hostnames?.[0] ||
    `app.${targetCluster}.local`;

  // Auto-provision default echo app on targetCluster if no local route handles resolvedHost
  const hasMatchingLocalRoute = (dst.localRoutes || []).some(r =>
    (r.hostnames || []).includes(resolvedHost)
  );
  let provisionedEcho = null;
  if (autoProvisionEcho && !hasMatchingLocalRoute) {
    provisionedEcho = await provisionDefaultEchoApp(
      targetCluster,
      resolvedHost,
      dst.gateway.name,
      dst.gateway.namespace
    );
    autoActions.push(
      `App echo '${provisionedEcho.appName}' + HTTPRoute '${provisionedEcho.routeName}' (${resolvedHost}) provisionados em '${targetCluster}'`
    );
  }

  const safeTarget = sanitizeName(targetCluster);
  const backendName = `remote-${safeTarget}`;

  // Multi-route support: avoid overwriting existing route for the same target with a different hostname
  const existingLinksForPair = (topo.links || []).filter(
    l => l.sourceCluster === sourceCluster && l.targetCluster === targetCluster
  );
  const exactSameHostLink = existingLinksForPair.find(l => (l.hostnames || []).includes(resolvedHost));
  const defaultRouteName = sanitizeName(`cross-cluster-${safeTarget}`);
  const hostSlug = sanitizeName(resolvedHost.split('.')[0] || 'route').slice(0, 16);

  let finalRouteName = sanitizeName(routeName || '');
  if (!finalRouteName) {
    if (exactSameHostLink) {
      finalRouteName = exactSameHostLink.routeName;
    } else if (existingLinksForPair.some(l => l.routeName === defaultRouteName)) {
      finalRouteName = sanitizeName(`cross-cluster-${safeTarget}-${hostSlug}`);
    } else {
      finalRouteName = defaultRouteName;
    }
  }

  const yaml = `apiVersion: gateway.kgateway.dev/v1alpha1
kind: Backend
metadata:
  name: ${backendName}
  namespace: ${KGATEWAY_NS}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
    k8s-visual-sandbox/remote-cluster: ${targetCluster}
    k8s-visual-sandbox/remote-gateway: ${dst.gateway.name}
spec:
  static:
    hosts:
      - host: ${dst.nodeIp}
        port: ${dst.gateway.nodePort}
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: ${finalRouteName}
  namespace: ${KGATEWAY_NS}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
    k8s-visual-sandbox/cross-cluster: "true"
    k8s-visual-sandbox/target-cluster: ${targetCluster}
spec:
  parentRefs:
    - name: ${src.gateway?.name || 'sandbox-gateway'}
      namespace: ${src.gateway?.namespace || KGATEWAY_NS}
  hostnames:
    - ${resolvedHost}
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - group: gateway.kgateway.dev
          kind: Backend
          name: ${backendName}
`;

  await applyYamlToContext(`kind-${sourceCluster}`, yaml);

  // Brief wait for kgateway controller to update HTTPRoute status
  await new Promise(r => setTimeout(r, 1200));
  const updatedTopology = await getMultiClusterTopology(clusterService);

  return {
    ok: true,
    sourceCluster,
    targetCluster,
    backendName,
    routeName: finalRouteName,
    hostname: resolvedHost,
    targetEndpoint: `${dst.nodeIp}:${dst.gateway.nodePort}`,
    provisionedEcho,
    autoActions,
    topology: updatedTopology
  };
}

export async function disconnectClusters(
  clusterService,
  { sourceCluster, targetCluster, backendName, routeName, namespace = KGATEWAY_NS }
) {
  if (!sourceCluster) throw new Error('sourceCluster é obrigatório.');
  const ctx = `kind-${sourceCluster}`;
  const safeTarget = sanitizeName(targetCluster || '');
  const rName = routeName || `cross-cluster-${safeTarget}`;
  const bName = backendName || `remote-${safeTarget}`;

  try {
    await execAsync(
      `kubectl --context ${ctx} delete httproute ${rName} -n ${namespace} --ignore-not-found`,
      { timeout: 10000 }
    );
  } catch {}

  // Only delete the shared Backend if no other cross-cluster HTTPRoute in sourceCluster still uses it
  const midTopo = await getMultiClusterTopology(clusterService);
  const stillReferenced = (midTopo.links || []).some(
    l => l.sourceCluster === sourceCluster && l.backendName === bName
  );
  if (!stillReferenced) {
    try {
      await execAsync(
        `kubectl --context ${ctx} delete backends.gateway.kgateway.dev ${bName} -n ${namespace} --ignore-not-found`,
        { timeout: 10000 }
      );
    } catch {}
  }

  const topology = stillReferenced ? midTopo : await getMultiClusterTopology(clusterService);
  return { ok: true, deletedRoute: rName, deletedBackend: stillReferenced ? null : bName, topology };
}

export async function testCrossClusterLink(
  clusterService,
  { sourceCluster, targetCluster, hostname, path = '/' }
) {
  if (!sourceCluster || !hostname) {
    throw new Error('sourceCluster e hostname são obrigatórios para o teste E2E.');
  }

  const ctx = `kind-${sourceCluster}`;
  const safePath = path.startsWith('/') ? path : `/${path}`;
  const startedAt = Date.now();

  // Discover active gateway listener port on sourceCluster
  let gwPort = 80;
  try {
    const { stdout } = await execAsync(
      `kubectl --context ${ctx} get gateway sandbox-gateway -n ${KGATEWAY_NS} -o jsonpath='{.spec.listeners[0].port}'`,
      { timeout: 6000 }
    );
    const parsed = parseInt(stdout.trim(), 10);
    if (!Number.isNaN(parsed) && parsed > 0) gwPort = parsed;
  } catch {}

  const targetUrl = `http://sandbox-gateway.${KGATEWAY_NS}.svc.cluster.local:${gwPort}${safePath}`;

  // Prefer fast exec inside an existing Python pod on sourceCluster if available
  let fastPod = null;
  try {
    const { stdout } = await execAsync(
      `kubectl --context ${ctx} get pods -A --field-selector=status.phase=Running -o json`,
      { timeout: 6000, maxBuffer: 2 * 1024 * 1024 }
    );
    const pods = JSON.parse(stdout || '{}').items || [];
    const pyPod = pods.find(p =>
      (p.spec?.containers || []).some(c => (c.image || '').includes('python'))
    );
    if (pyPod) {
      fastPod = { name: pyPod.metadata.name, ns: pyPod.metadata.namespace };
    }
  } catch {}

  try {
    if (fastPod) {
      const pyScript = `import urllib.request, urllib.error, json
req = urllib.request.Request(${JSON.stringify(targetUrl)}, headers={"Host": ${JSON.stringify(hostname)}})
try:
    with urllib.request.urlopen(req, timeout=6) as r:
        print(json.dumps({"code": r.status, "body": r.read().decode("utf-8", "replace")[:1500]}))
except urllib.error.HTTPError as e:
    print(json.dumps({"code": e.code, "body": e.read().decode("utf-8", "replace")[:1500]}))
except Exception as e:
    print(json.dumps({"code": 0, "body": str(e)}))`;

      const { stdout } = await execAsync(
        `kubectl --context ${ctx} exec -n ${fastPod.ns} ${fastPod.name} -- python3 -c '${pyScript.replace(/'/g, "'\\''")}'`,
        { timeout: 12000 }
      );
      const parsed = JSON.parse(stdout.trim());
      const ok = parsed.code >= 200 && parsed.code < 400;
      return {
        ok,
        httpCode: parsed.code,
        latencyMs: Date.now() - startedAt,
        sourceCluster,
        targetCluster,
        hostname,
        path: safePath,
        gatewayPort: gwPort,
        probePod: `${fastPod.ns}/${fastPod.name}`,
        responseBody: parsed.body
      };
    }

    // Fallback: ephemeral curl pod
    const probeName = `mc-probe-${Date.now().toString(36)}`;
    const { stdout } = await execAsync(
      `kubectl --context ${ctx} run ${probeName} --rm -i --restart=Never --image=curlimages/curl:8.11.1 -- -sS -m 6 -w "\\n__HTTP__:%{http_code}" -H "Host: ${hostname}" "${targetUrl}"`,
      { timeout: 30000 }
    );
    const match = stdout.match(/__HTTP__:(\d+)/);
    const httpCode = match ? parseInt(match[1], 10) : 0;
    const body = stdout.replace(/\n?__HTTP__:\d+[\s\S]*$/, '').trim();
    return {
      ok: httpCode >= 200 && httpCode < 400,
      httpCode,
      latencyMs: Date.now() - startedAt,
      sourceCluster,
      targetCluster,
      hostname,
      path: safePath,
      gatewayPort: gwPort,
      probePod: `default/${probeName}`,
      responseBody: body.slice(0, 1500)
    };
  } catch (err) {
    return {
      ok: false,
      httpCode: 0,
      latencyMs: Date.now() - startedAt,
      sourceCluster,
      targetCluster,
      hostname,
      path: safePath,
      gatewayPort: gwPort,
      responseBody: '',
      error: err.stderr || err.message
    };
  }
}
