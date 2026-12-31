/** The facts Mission Control opens with, loaded once and shared by the status strip and the Safety tab. */
import { useCallback, useEffect, useState } from 'react';
import {
  getCollectiveGraph,
  getRouterBenchmarks,
  getRouterPolicies,
  getTrustStatus,
  listCollectiveGraphs,
  type CollectiveGraphDetailResponse,
  type ModelBenchmarkSummary,
  type RoutingPolicyDefinition,
  type RoutingPolicyName,
  type TaskGraphSummary,
  type TrustStatusResponse,
} from '../../lib/missionApi';
import { formatErr } from './format';

export type Overview = ReturnType<typeof useOverview>;

/** Loads the safety summary, the shared task plans and how U1 picks models: the facts the status strip and the Safety tab show. */
export function useOverview() {
  const [trustStatus, setTrustStatus] = useState<TrustStatusResponse | null>(null);
  const [trustLoading, setTrustLoading] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);

  const [graphs, setGraphs] = useState<TaskGraphSummary[]>([]);
  const [graphDetails, setGraphDetails] = useState<Record<string, CollectiveGraphDetailResponse>>({});
  const [graphDetailErrors, setGraphDetailErrors] = useState<Record<string, string>>({});
  const [graphsLoading, setGraphsLoading] = useState(false);
  const [graphsError, setGraphsError] = useState<string | null>(null);

  const [policies, setPolicies] = useState<RoutingPolicyDefinition[]>([]);
  const [activeDefaultPolicy, setActiveDefaultPolicy] = useState<RoutingPolicyName | null>(null);
  const [benchmarks, setBenchmarks] = useState<ModelBenchmarkSummary[]>([]);
  const [modelsTracked, setModelsTracked] = useState(0);
  const [totalSamples, setTotalSamples] = useState(0);
  const [routerLoading, setRouterLoading] = useState(false);
  const [routerError, setRouterError] = useState<string | null>(null);

  const loadTrustStatus = useCallback(async () => {
    setTrustLoading(true);
    setTrustError(null);
    try {
      const data = await getTrustStatus();
      setTrustStatus(data);
    } catch (err) {
      setTrustError(formatErr(err));
    } finally {
      setTrustLoading(false);
    }
  }, []);

  const loadCollectiveGraphs = useCallback(async () => {
    setGraphsLoading(true);
    setGraphsError(null);
    try {
      const data = await listCollectiveGraphs();
      setGraphs(data.graphs);
      const detailMap: Record<string, CollectiveGraphDetailResponse> = {};
      const errMap: Record<string, string> = {};
      const settled = await Promise.allSettled(
        data.graphs.map(async (g) => {
          const detail = await getCollectiveGraph(g.id);
          return { id: g.id, detail };
        }),
      );
      settled.forEach((result, idx) => {
        const g = data.graphs[idx];
        if (result.status === 'fulfilled') {
          detailMap[result.value.id] = result.value.detail;
        } else if (g) {
          errMap[g.id] = formatErr(result.reason);
        }
      });
      setGraphDetails(detailMap);
      setGraphDetailErrors(errMap);
    } catch (err) {
      setGraphsError(formatErr(err));
    } finally {
      setGraphsLoading(false);
    }
  }, []);

  const loadRouterData = useCallback(async () => {
    setRouterLoading(true);
    setRouterError(null);
    try {
      const [polRes, benchRes] = await Promise.all([getRouterPolicies(), getRouterBenchmarks()]);
      setPolicies(polRes.policies);
      setActiveDefaultPolicy(polRes.activeDefault);
      setBenchmarks(benchRes.benchmarks);
      setModelsTracked(benchRes.modelsTracked);
      setTotalSamples(benchRes.totalSamples);
    } catch (err) {
      setRouterError(formatErr(err));
    } finally {
      setRouterLoading(false);
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    await Promise.all([loadTrustStatus(), loadCollectiveGraphs(), loadRouterData()]);
  }, [loadTrustStatus, loadCollectiveGraphs, loadRouterData]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  return {
    trustStatus,
    setTrustStatus,
    trustLoading,
    trustError,
    loadTrustStatus,
    graphs,
    graphDetails,
    graphDetailErrors,
    graphsLoading,
    graphsError,
    loadCollectiveGraphs,
    policies,
    activeDefaultPolicy,
    benchmarks,
    modelsTracked,
    totalSamples,
    routerLoading,
    routerError,
    loadRouterData,
    refreshOverview,
    busy: trustLoading || graphsLoading || routerLoading,
  };
}
