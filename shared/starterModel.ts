// Reviewed official Ollama library tag, quantized build, and full registry manifest hash.
// https://ollama.com/library/qwen3.5:2b-q4_K_M
// https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE (Apache-2.0).
export const STARTER_MODEL = {
  id: 'qwen3.5:2b-q4_K_M',
  title: 'Qwen 3.5 · 2B Q4',
  sizeGb: 1.95,
  digest: '1e2d21a4f03ab9e4a9c1976a4b7e88f21de61d65f2c5485d8fde8942be73f1e7',
  manifest: 'https://registry.ollama.ai/v2/library/qwen3.5/manifests/2b-q4_K_M',
  license: 'Apache-2.0',
} as const;
export const STARTER_RAM_BYTES = 6 * 1024 ** 3; // ~8 GB nominal devices; never promise speed.
export const STARTER_DISK_BYTES = 7 * 1024 ** 3; // model plus 5 GiB+ reserve.
export const STARTER_CONTEXT = 4096;
export type StarterAction = 'start' | 'retry' | 'activate' | 'retry-check' | 'cancel';
