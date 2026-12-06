import yaml from 'js-yaml';
import { extractJsonBlock, stripThinkTags } from './utils.js';

export async function validateManualYaml({ nodeId, editedYaml, nodes = [], edges = [] }) {
  const errors = [];
  const warnings = [];
  const impacts = [];
  const propagations = [];
  const syncedNodeData = {};

  const targetNode = nodes.find(n => n.id === nodeId);
  if (!targetNode) {
    return { valid: false, errors: ['Card alvo não encontrado na topologia.'], warnings, impacts, propagations, syncedNodeData };
  }

  let docs = [];
  try {
    docs = yaml.loadAll(editedYaml || '').filter(d => d && typeof d === 'object');
  } catch (err) {
    return {
      valid: false,
      errors: [`Erro de sintaxe YAML: ${err.message}`],
      warnings,
      impacts,
      propagations,
      syncedNodeData
    };
  }

  if (docs.length === 0) {
    return {
      valid: false,
      errors: ['YAML vazio ou sem nenhum manifesto Kubernetes válido.'],
      warnings,
      impacts,
      propagations,
      syncedNodeData
    };
  }

  const primary = docs[0];
  if (!primary.apiVersion) errors.push('Campo obrigatório ausente: apiVersion.');
  if (!primary.kind) errors.push('Campo obrigatório ausente: kind.');
  if (!primary.metadata?.name) errors.push('Campo obrigatório ausente: metadata.name.');

  const oldData = targetNode.data || {};
  const oldName = oldData.name || '';
  const oldNs = oldData.namespace || 'default';
  const newName = primary.metadata?.name || oldName;
  const newNs = primary.metadata?.namespace || oldNs;

  if (newName !== oldName) syncedNodeData.name = newName;
  if (newNs !== oldNs) syncedNodeData.namespace = newNs;

  // Sync specific fields back into node.data so future added resources stay consistent
  if (primary.kind === 'Service') {
    const firstPort = primary.spec?.ports?.[0];
    if (firstPort?.port) syncedNodeData.port = Number(firstPort.port);
    if (firstPort?.targetPort) syncedNodeData.targetPort = Number(firstPort.targetPort);
    if (primary.spec?.type) syncedNodeData.serviceType = primary.spec.type;
    if (/(mongo|postgres|mysql|redis)/.test(newName.toLowerCase()) && primary.spec?.type && primary.spec.type !== 'ClusterIP') {
      warnings.push(`Service de banco '${newName}' alterado para '${primary.spec.type}' — bancos devem permanecer internos (ClusterIP).`);
    }
  } else if (primary.kind === 'Deployment' || primary.kind === 'StatefulSet') {
    if (typeof primary.spec?.replicas === 'number') syncedNodeData.replicas = primary.spec.replicas;
    const c = primary.spec?.template?.spec?.containers?.[0];
    if (c?.image) syncedNodeData.image = c.image;
    if (c?.ports?.[0]?.containerPort) syncedNodeData.port = Number(c.ports[0].containerPort);
  } else if (primary.kind === 'Gateway') {
    if (primary.spec?.gatewayClassName) syncedNodeData.gatewayClassName = primary.spec.gatewayClassName;
    const listener = primary.spec?.listeners?.[0];
    if (listener?.port) syncedNodeData.port = Number(listener.port);
    if (listener?.protocol) syncedNodeData.protocol = listener.protocol;
    if (primary.spec?.gatewayClassName && primary.spec.gatewayClassName !== 'kgateway') {
      warnings.push(`gatewayClassName alterado para '${primary.spec.gatewayClassName}' — este cluster provisiona nativamente 'kgateway'.`);
    }
  } else if (primary.kind === 'HTTPRoute') {
    const pRef = primary.spec?.parentRefs?.[0];
    const bRef = primary.spec?.rules?.[0]?.backendRefs?.[0];
    const pathVal = primary.spec?.rules?.[0]?.matches?.[0]?.path?.value;
    if (pRef?.name) syncedNodeData.parentGateway = pRef.name;
    if (pRef?.namespace) syncedNodeData.parentNamespace = pRef.namespace;
    if (primary.spec?.hostnames?.[0]) syncedNodeData.hostname = primary.spec.hostnames[0];
    if (pathVal) syncedNodeData.path = pathVal;
    if (bRef?.name) syncedNodeData.backendService = bRef.name;
    if (bRef?.port) syncedNodeData.backendPort = Number(bRef.port);

    // Verify referenced Gateway & Service exist
    if (pRef?.name) {
      const gwFound = nodes.some(n => n.data?.type === 'gateway' && n.data?.name === pRef.name);
      if (!gwFound) {
        errors.push(`parentRefs aponta para Gateway '${pRef.name}', que não existe no canvas.`);
      }
    }
    if (bRef?.name) {
      const svcFound = nodes.some(
        n => (n.data?.type === 'service' || n.data?.type === 'headless-service') && n.data?.name === bRef.name && (n.data?.namespace || 'default') === newNs
      );
      if (!svcFound) {
        errors.push(`backendRefs aponta para Service '${newNs}/${bRef.name}', que não existe neste namespace.`);
      }
    }
  } else if (primary.kind === 'ConfigMap' && oldData.type === 'rocketchat-webhook') {
    if (primary.data?.ROCKETCHAT_CHANNEL) syncedNodeData.channel = primary.data.ROCKETCHAT_CHANNEL;
    if (primary.data?.ROCKETCHAT_BOT_USERNAME) syncedNodeData.botUsername = primary.data.ROCKETCHAT_BOT_USERNAME;
    if (primary.data?.ROCKETCHAT_WEBHOOK_PATH) syncedNodeData.webhookPath = primary.data.ROCKETCHAT_WEBHOOK_PATH;
    if (
      (primary.data?.ROCKETCHAT_WEBHOOK_PATH && primary.data.ROCKETCHAT_WEBHOOK_PATH !== oldData.webhookPath) ||
      (primary.data?.ROCKETCHAT_CHANNEL && primary.data.ROCKETCHAT_CHANNEL !== oldData.channel)
    ) {
      impacts.push({
        severity: 'info',
        targetName: 'alertmanager-config',
        message: `Alteração no webhook (${primary.data?.ROCKETCHAT_CHANNEL || oldData.channel} · ${primary.data?.ROCKETCHAT_WEBHOOK_PATH || oldData.webhookPath}) será refletida automaticamente no Alertmanager e em novos recursos conectados.`
      });
    }
  }

  // Cross-resource blast radius & automatic propagation proposals
  if (primary.kind === 'Service') {
    const newPort = syncedNodeData.port || Number(oldData.port) || 80;
    const portChanged = syncedNodeData.port && Number(syncedNodeData.port) !== Number(oldData.port);
    const nameChanged = newName !== oldName;

    nodes
      .filter(n => n.id !== nodeId && n.data?.type === 'httproute')
      .forEach(rt => {
        const refsOldSvc =
          (rt.data?.backendService || '').toLowerCase() === oldName.toLowerCase() &&
          (rt.data?.namespace || 'default') === oldNs;
        if (refsOldSvc && (nameChanged || portChanged || newNs !== oldNs)) {
          impacts.push({
            severity: 'warn',
            targetName: rt.data.name,
            message: `HTTPRoute '${rt.data.name}' apontava para '${oldNs}/${oldName}:${oldData.port || 80}'. Sem atualizar a rota, o tráfego via kgateway retornará 503.`
          });
          propagations.push({
            nodeId: rt.id,
            nodeName: rt.data.name,
            reason: `Atualizar backendRefs de '${rt.data.name}' para '${newNs}/${newName}:${newPort}'`,
            patch: {
              namespace: newNs,
              backendService: newName,
              backendPort: newPort,
              customYaml: undefined
            }
          });
        }
      });
  }

  if (primary.kind === 'Gateway' && (newName !== oldName || newNs !== oldNs)) {
    nodes
      .filter(n => n.id !== nodeId && n.data?.type === 'httproute')
      .forEach(rt => {
        if ((rt.data?.parentGateway || '') === oldName) {
          impacts.push({
            severity: 'warn',
            targetName: rt.data.name,
            message: `HTTPRoute '${rt.data.name}' referencia parentGateway '${oldNs}/${oldName}'. Precisa ser atualizado para '${newNs}/${newName}'.`
          });
          propagations.push({
            nodeId: rt.id,
            nodeName: rt.data.name,
            reason: `Atualizar parentRefs de '${rt.data.name}' para '${newNs}/${newName}'`,
            patch: {
              parentGateway: newName,
              parentNamespace: newNs,
              customYaml: undefined
            }
          });
        }
      });
  }

  return {
    valid: errors.length === 0,
    summary:
      errors.length > 0
        ? `Encontrados ${errors.length} erro(s) bloqueante(s) no YAML editado.`
        : propagations.length > 0
        ? `YAML válido! Detectado impacto em ${propagations.length} recurso(s) dependente(s) com correção automática pronta.`
        : 'YAML válido e compatível com toda a topologia atual (zero quebras detectadas).',
    errors,
    warnings,
    impacts,
    propagations,
    syncedNodeData
  };
}

// Maps any AI/Ollama advisory into a safe, deterministic 1-click auto-fix action
