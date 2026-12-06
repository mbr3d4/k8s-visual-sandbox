import { getConfig, getStatus, createLlm, invokeLangChain } from './ai/llmClient.js';
import { analyzePlan, buildDeploymentWaves, detectTechnicalDebt } from './ai/planAnalyzer.js';
import {
  getRocketChatChannels,
  analyzeRocketChatChannels,
  applyChannelTypoRemapsToDocs,
  reconcileRocketChatChannels,
  reconcileTechnicalDebt
} from './ai/reconcilers.js';
import { adviseTopology, inferActionForAdvisory, adviseTopologyStream } from './ai/advisors.js';
import { analyzePodLogs } from './ai/logAnalyzer.js';
import { chatWithSandbox } from './ai/chatAgent.js';
import { validateManualYaml } from './ai/validators.js';
import { runWithRetry, runIntegrationTests } from './ai/e2eProbes.js';
import { runPipeline } from './ai/pipelineRunner.js';

/**
 * Facade fina do Motor SRE IA — delega para os módulos coesos em server/src/ai/.
 * Preserva 100% dos contratos públicos consumidos por server/src/index.js.
 */
export class AiPipelineService {
  constructor(clusterService, auditService = null) {
    this.clusterService = clusterService;
    this.auditService = auditService;
  }
}

Object.assign(AiPipelineService.prototype, {
  getConfig,
  getStatus,
  createLlm,
  invokeLangChain,
  analyzePlan,
  buildDeploymentWaves,
  detectTechnicalDebt,
  getRocketChatChannels,
  analyzeRocketChatChannels,
  applyChannelTypoRemapsToDocs,
  reconcileRocketChatChannels,
  reconcileTechnicalDebt,
  adviseTopology,
  inferActionForAdvisory,
  adviseTopologyStream,
  analyzePodLogs,
  chatWithSandbox,
  validateManualYaml,
  runWithRetry,
  runIntegrationTests,
  runPipeline
});
