export interface FirstLaunchBenchmark {
  schema: 1;
  at: number;
  platform: string;
  arch: string;
  logicalCores: number;
  memoryGiB: number;
  freeMemoryGiB: number;
  diskFreeGiB: number | null;
  cpuHashMiBPerSecond: number;
  serverUptimeMsAtSample: number;
  buildId: string;
  modelInference: 'not-measured';
  recommendation: { profile: 'quiet'|'balanced'; summary: string };
}
