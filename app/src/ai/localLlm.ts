import { AppState, Platform } from 'react-native';

export type LlmModelFamily = 'qwen' | 'deepseek' | 'hunyuan' | 'custom';

export type LlmModelSource = {
  label: string;
  url: string;
};

export type LlmModelOption = {
  id: string;
  family: LlmModelFamily;
  name: string;
  tierLabel: string;
  filename: string;
  sizeLabel: string;
  expectedBytes: number;
  minValidBytes: number;
  recommendedDevices: string;
  summary: string;
  recommended?: boolean;
  sources: readonly LlmModelSource[];
};

export type InstalledLlmModel = LlmModelOption & {
  installed: boolean;
  sizeBytes: number;
  active: boolean;
  source: 'documents' | 'bundle' | null;
  isCustom?: boolean;
};

export type ModelDownloadProgress = {
  modelId: string;
  writtenBytes: number;
  totalBytes: number;
  progress: number;
  sourceLabel: string;
  speedBytesPerSec?: number;
};

export const DEFAULT_LLM_MODEL_ID = 'qwen3-4b-q4_k_m';

export const LLM_MODELS: readonly LlmModelOption[] = [
  {
    id: 'qwen3-0.6b-q8_0',
    family: 'qwen',
    name: 'Qwen3-0.6B (Q8_0)',
    tierLabel: '轻量极速',
    filename: 'Qwen3-0.6B-Q8_0.gguf',
    sizeLabel: '约 640 MB',
    expectedBytes: 639_000_000,
    minValidBytes: 400_000_000,
    recommendedDevices: 'iPhone 12 / 13 / SE 3（4GB 内存）',
    summary: '体积最小、加载极快，适合老机型与日常拓词',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/Qwen/Qwen3-0.6B-GGUF/resolve/master/Qwen3-0.6B-Q8_0.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/Qwen/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q8_0.gguf',
      },
    ],
  },
  {
    id: 'qwen3-1.7b-q4_k_m',
    family: 'qwen',
    name: 'Qwen3-1.7B (Q4_K_M)',
    tierLabel: '均衡稳定',
    filename: 'Qwen3-1.7B-Q4_K_M.gguf',
    sizeLabel: '约 1.28 GB',
    expectedBytes: 1_280_000_000,
    minValidBytes: 800_000_000,
    recommendedDevices: 'iPhone 13 Pro / 14 / 15（6GB 内存）',
    summary: '速度与精度均衡，6GB 内存机型稳妥不易闪退',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 源',
        url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
      },
      {
        label: 'HF 官方镜像',
        url: 'https://hf-mirror.com/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'qwen3-4b-q4_k_m',
    family: 'qwen',
    name: 'Qwen3-4B (Q4_K_M)',
    tierLabel: '推荐主力',
    filename: 'Qwen3-4B-Q4_K_M.gguf',
    sizeLabel: '约 2.50 GB',
    expectedBytes: 2_500_000_000,
    minValidBytes: 1_800_000_000,
    recommendedDevices: 'iPhone 15 Pro / 16 / 17 系列（8GB+ 内存）',
    summary: '深度思考与复杂账单解析大幅增强，综合体验最佳',
    recommended: true,
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/Qwen/Qwen3-4B-GGUF/resolve/master/Qwen3-4B-Q4_K_M.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'qwen3-4b-q6_k',
    family: 'qwen',
    name: 'Qwen3-4B (Q6_K)',
    tierLabel: '高精旗舰',
    filename: 'Qwen3-4B-Q6_K.gguf',
    sizeLabel: '约 3.31 GB',
    expectedBytes: 3_310_000_000,
    minValidBytes: 2_500_000_000,
    recommendedDevices: 'iPhone 16 Pro / 17 Pro 旗舰（8–12GB 内存）',
    summary: '6-bit 接近无损量化，规则归纳最精准（需更多空闲内存）',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/Qwen3-4B-GGUF/resolve/master/Qwen3-4B-Q6_K.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q6_K.gguf',
      },
      {
        label: 'HuggingFace 源',
        url: 'https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q6_K.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-qwen-1.5b-q4_k_m',
    family: 'deepseek',
    name: 'DeepSeek-R1-1.5B (Q4_K_M)',
    tierLabel: '推理轻量',
    filename: 'DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',
    sizeLabel: '约 1.12 GB',
    expectedBytes: 1_117_321_312,
    minValidBytes: 750_000_000,
    recommendedDevices: 'iPhone 13 Pro / 14 / 15（6GB 内存）',
    summary: 'DeepSeek-R1 蒸馏推理模型，思考链清晰、6GB 机型可稳跑',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/master/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-qwen-1.5b-q8_0',
    family: 'deepseek',
    name: 'DeepSeek-R1-1.5B (Q8_0)',
    tierLabel: '推理高精',
    filename: 'DeepSeek-R1-Distill-Qwen-1.5B-Q8_0.gguf',
    sizeLabel: '约 1.89 GB',
    expectedBytes: 1_894_532_416,
    minValidBytes: 1_300_000_000,
    recommendedDevices: 'iPhone 13 Pro / 14 / 15（6–8GB 内存）',
    summary: 'DeepSeek-R1 8-bit 高精度蒸馏版，规则推敲更严谨',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/master/DeepSeek-R1-Distill-Qwen-1.5B-Q8_0.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q8_0.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q8_0.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-0528-qwen3-8b-ud-iq2_xxs',
    family: 'deepseek',
    name: 'DeepSeek-R1-8B (IQ2_XXS)',
    tierLabel: '8B 轻量',
    filename: 'DeepSeek-R1-0528-Qwen3-8B-UD-IQ2_XXS.gguf',
    sizeLabel: '约 2.60 GB',
    expectedBytes: 2_601_683_456,
    minValidBytes: 1_900_000_000,
    recommendedDevices: 'iPhone 15 Pro / 16 / 17 系列（8GB 内存）',
    summary: 'DeepSeek-R1-0528 轻量 8B 蒸馏版，兼顾体积与长链推理',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/master/DeepSeek-R1-0528-Qwen3-8B-UD-IQ2_XXS.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-UD-IQ2_XXS.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-UD-IQ2_XXS.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-0528-qwen3-8b-q2_k',
    family: 'deepseek',
    name: 'DeepSeek-R1-8B (Q2_K)',
    tierLabel: '8B 均衡',
    filename: 'DeepSeek-R1-0528-Qwen3-8B-Q2_K.gguf',
    sizeLabel: '约 3.28 GB',
    expectedBytes: 3_281_734_144,
    minValidBytes: 2_400_000_000,
    recommendedDevices: 'iPhone 15 Pro / 16 / 17 系列（8GB+ 内存）',
    summary: 'DeepSeek-R1-0528 均衡量化版，账单归类与规则分析更稳定',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/master/DeepSeek-R1-0528-Qwen3-8B-Q2_K.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-Q2_K.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-Q2_K.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-qwen-7b-q3_k_m',
    family: 'deepseek',
    name: 'DeepSeek-R1-7B (Q3_K_M)',
    tierLabel: '7B 强推理',
    filename: 'DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf',
    sizeLabel: '约 3.81 GB',
    expectedBytes: 3_808_390_880,
    minValidBytes: 2_800_000_000,
    recommendedDevices: 'iPhone 15 Pro / 16 Pro / 17 系列（8–12GB 内存）',
    summary: '7B 参数深层逻辑推理，疑难账单复杂规则归因更强',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/master/DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q3_K_M.gguf',
      },
    ],
  },
  {
    id: 'deepseek-r1-0528-qwen3-8b-q4_k_m',
    family: 'deepseek',
    name: 'DeepSeek-R1-0528-8B (Q4_K_M)',
    tierLabel: '8B 旗舰',
    filename: 'DeepSeek-R1-0528-Qwen3-8B-Q4_K_M.gguf',
    sizeLabel: '约 5.03 GB',
    expectedBytes: 5_027_785_216,
    minValidBytes: 3_800_000_000,
    recommendedDevices: 'iPhone 16 Pro Max / 17 Pro 旗舰（12GB 内存）',
    summary: 'DeepSeek-R1-0528 新版 8B 蒸馏旗舰，综合推理能力最强',
    sources: [
      {
        label: '魔搭国内源',
        url: 'https://modelscope.cn/models/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/master/DeepSeek-R1-0528-Qwen3-8B-Q4_K_M.gguf',
      },
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/unsloth/DeepSeek-R1-0528-Qwen3-8B-GGUF/resolve/main/DeepSeek-R1-0528-Qwen3-8B-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-0.5b-q8_0',
    family: 'hunyuan',
    name: '混元 Hunyuan-0.5B (Q8_0)',
    tierLabel: '中文极速',
    filename: 'tencent_Hunyuan-0.5B-Instruct-Q8_0.gguf',
    sizeLabel: '约 578 MB',
    expectedBytes: 577_953_216,
    minValidBytes: 350_000_000,
    recommendedDevices: 'iPhone 12 / 13 / SE 3（4GB 内存）',
    summary: '腾讯混元超轻量端侧模型，秒级响应、4GB 内存流畅跑',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-0.5B-Instruct-GGUF/resolve/main/tencent_Hunyuan-0.5B-Instruct-Q8_0.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-0.5B-Instruct-GGUF/resolve/main/tencent_Hunyuan-0.5B-Instruct-Q8_0.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-1.8b-q4_k_m',
    family: 'hunyuan',
    name: '混元 Hunyuan-1.8B (Q4_K_M)',
    tierLabel: '中文轻量',
    filename: 'tencent_Hunyuan-1.8B-Instruct-Q4_K_M.gguf',
    sizeLabel: '约 1.13 GB',
    expectedBytes: 1_133_084_864,
    minValidBytes: 750_000_000,
    recommendedDevices: 'iPhone 13 Pro / 14 / 15（6GB 内存）',
    summary: '腾讯混元端侧模型，中文账单语境理解自然、响应迅速',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-1.8B-Instruct-GGUF/resolve/main/tencent_Hunyuan-1.8B-Instruct-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-1.8B-Instruct-GGUF/resolve/main/tencent_Hunyuan-1.8B-Instruct-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-1.8b-q8_0',
    family: 'hunyuan',
    name: '混元 Hunyuan-1.8B (Q8_0)',
    tierLabel: '中文高精',
    filename: 'tencent_Hunyuan-1.8B-Instruct-Q8_0.gguf',
    sizeLabel: '约 1.91 GB',
    expectedBytes: 1_908_532_640,
    minValidBytes: 1_300_000_000,
    recommendedDevices: 'iPhone 14 / 15 / 15 Pro（6–8GB 内存）',
    summary: '腾讯混元 1.8B 8-bit 量化版，中文格式指令遵循更稳定',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-1.8B-Instruct-GGUF/resolve/main/tencent_Hunyuan-1.8B-Instruct-Q8_0.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-1.8B-Instruct-GGUF/resolve/main/tencent_Hunyuan-1.8B-Instruct-Q8_0.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-4b-q4_k_m',
    family: 'hunyuan',
    name: '混元 Hunyuan-4B (Q4_K_M)',
    tierLabel: '中文主力',
    filename: 'tencent_Hunyuan-4B-Instruct-Q4_K_M.gguf',
    sizeLabel: '约 2.61 GB',
    expectedBytes: 2_607_709_696,
    minValidBytes: 1_800_000_000,
    recommendedDevices: 'iPhone 15 Pro / 16 / 17 系列（8GB+ 内存）',
    summary: '腾讯混元 4B 混合思考版，中文账单与规则归纳能力强',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-4B-Instruct-GGUF/resolve/main/tencent_Hunyuan-4B-Instruct-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-4B-Instruct-GGUF/resolve/main/tencent_Hunyuan-4B-Instruct-Q4_K_M.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-4b-q6_k',
    family: 'hunyuan',
    name: '混元 Hunyuan-4B (Q6_K)',
    tierLabel: '中文高精',
    filename: 'tencent_Hunyuan-4B-Instruct-Q6_K.gguf',
    sizeLabel: '约 3.47 GB',
    expectedBytes: 3_469_000_192,
    minValidBytes: 2_500_000_000,
    recommendedDevices: 'iPhone 16 Pro / 17 Pro 旗舰（8–12GB 内存）',
    summary: '腾讯混元 4B 6-bit 接近无损版，复杂账单摘要与规则归纳更精准',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-4B-Instruct-GGUF/resolve/main/tencent_Hunyuan-4B-Instruct-Q6_K.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-4B-Instruct-GGUF/resolve/main/tencent_Hunyuan-4B-Instruct-Q6_K.gguf',
      },
    ],
  },
  {
    id: 'hunyuan-7b-q4_k_m',
    family: 'hunyuan',
    name: '混元 Hunyuan-7B (Q4_K_M)',
    tierLabel: '7B 旗舰',
    filename: 'tencent_Hunyuan-7B-Instruct-Q4_K_M.gguf',
    sizeLabel: '约 4.62 GB',
    expectedBytes: 4_621_992_960,
    minValidBytes: 3_500_000_000,
    recommendedDevices: 'iPhone 16 Pro Max / 17 Pro 旗舰（12GB 内存）',
    summary: '腾讯混元 7B 旗舰端侧模型，中文长文本与多规则理解顶尖',
    sources: [
      {
        label: 'HF 国内镜像',
        url: 'https://hf-mirror.com/bartowski/tencent_Hunyuan-7B-Instruct-GGUF/resolve/main/tencent_Hunyuan-7B-Instruct-Q4_K_M.gguf',
      },
      {
        label: 'HuggingFace 官方',
        url: 'https://huggingface.co/bartowski/tencent_Hunyuan-7B-Instruct-GGUF/resolve/main/tencent_Hunyuan-7B-Instruct-Q4_K_M.gguf',
      },
    ],
  },
] as const;

export const BUNDLED_MODEL = LLM_MODELS.find((m) => m.id === DEFAULT_LLM_MODEL_ID)!;

type LlamaModule = typeof import('llama.rn');
type LlamaCtx = Awaited<ReturnType<LlamaModule['initLlama']>>;

type DownloadTask = {
  downloadAsync: () => Promise<{ uri?: string; status?: number } | undefined>;
  cancelAsync: () => Promise<void>;
};

type FsCompat = {
  bundleDirectory?: string | null;
  documentDirectory?: string | null;
  getInfoAsync?: (uri: string) => Promise<{ exists: boolean; size?: number }>;
  readDirectoryAsync?: (uri: string) => Promise<string[]>;
  makeDirectoryAsync?: (uri: string, options?: { intermediates?: boolean }) => Promise<void>;
  deleteAsync?: (uri: string, options?: { idempotent?: boolean }) => Promise<void>;
  moveAsync?: (options: { from: string; to: string }) => Promise<void>;
  copyAsync?: (options: { from: string; to: string }) => Promise<void>;
  createDownloadResumable?: (
    uri: string,
    fileUri: string,
    options?: Record<string, any>,
    callback?: (data: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void
  ) => DownloadTask;
};

function getFs(): FsCompat | undefined {
  try {
    const legacy = require('expo-file-system/legacy');
    if (legacy) return legacy as FsCompat;
  } catch {
    // ignore
  }
  try {
    return require('expo-file-system') as FsCompat;
  } catch {
    return undefined;
  }
}

function getLlamaModule(): LlamaModule | undefined {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return undefined;
  try {
    const mod = require('llama.rn') as LlamaModule;
    if (mod && typeof mod.initLlama === 'function') return mod;
  } catch {
    // 原生模块未链接（如 Expo Go 或 Node 测试环境）
  }
  return undefined;
}

/** 从模型输出中剥离 `<think>`（含 `thinking_forced_open` 下无开标签的 `</think>`）、`<answer>` 包裹标签、markdown 代码块并容错提取合法 JSON */
export function parseJsonFromLlmOutput<T = any>(raw: string): T | null {
  if (!raw || typeof raw !== 'string') return null;
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const strayClose = s.toLowerCase().lastIndexOf('</think>');
  if (strayClose >= 0) {
    s = s.slice(strayClose + 8).trim();
  }
  const ansMatch = s.match(/<answer>([\s\S]*?)<\/answer>/i);
  if (ansMatch) {
    s = ansMatch[1].trim();
  } else {
    s = s.replace(/<\/?answer>/gi, '').trim();
  }
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();

  const tryParse = (candidate: string): T | null => {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      try {
        // 去掉对象/数组结尾多余逗号
        const fixed = candidate.replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(fixed) as T;
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(s);
  if (direct !== null) return direct;

  const firstObj = s.indexOf('{');
  const lastObj = s.lastIndexOf('}');
  if (firstObj >= 0 && lastObj > firstObj) {
    const sliced = tryParse(s.slice(firstObj, lastObj + 1));
    if (sliced !== null) return sliced;
  }

  const firstArr = s.indexOf('[');
  const lastArr = s.lastIndexOf(']');
  if (firstArr >= 0 && lastArr > firstArr) {
    const sliced = tryParse(s.slice(firstArr, lastArr + 1));
    if (sliced !== null) return sliced;
  }

  return null;
}

let activeContext: LlamaCtx | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let chain: Promise<unknown> = Promise.resolve();
let appStateSubAdded = false;
let inferringCount = 0;
let pendingRelease = false;

const IDLE_RELEASE_MS = 60_000;

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function extractThinkBlock(raw?: string): string {
  if (!raw) return '';
  const closed = raw.match(/<think>([\s\S]*?)<\/think>/i);
  if (closed) return closed[1].trim();
  const closeIdx = raw.toLowerCase().indexOf('</think>');
  if (closeIdx >= 0) return raw.slice(0, closeIdx).trim();
  const openIdx = raw.toLowerCase().indexOf('<think>');
  if (openIdx >= 0) return raw.slice(openIdx + 7).trim();
  return '';
}

/**
 * 安全中断 llama.rn 当前推理：
 * llama.rn 底层 JSI `llamaStopCompletion` 实际为同步返回 undefined 的主机函数，
 * 不能假设其必返回 Promise，否则在流式 token 回调里调用 `.catch()` 会直接抛未捕获 TypeError 锁死 JS 线程。
 */
function safeStopContext(ctx: LlamaCtx | null | undefined): void {
  if (!ctx || typeof ctx.stopCompletion !== 'function') return;
  try {
    const ret = ctx.stopCompletion() as unknown;
    if (ret && typeof (ret as Promise<unknown>).catch === 'function') {
      (ret as Promise<unknown>).catch(() => {});
    }
  } catch {
    // 忽略底层中断异常，确保永不阻塞或崩溃 JS 线程
  }
}

export async function stopLocalLlmCompletion(): Promise<void> {
  safeStopContext(activeContext);
}

export async function releaseLocalLlm(): Promise<void> {
  clearIdleTimer();
  if (inferringCount > 0) {
    pendingRelease = true;
    // 切后台或强制释放时立即安全中断正在运行的 Metal 推理，避免后台 GPU 执行触发系统挂起/崩溃
    safeStopContext(activeContext);
    return;
  }
  pendingRelease = false;
  const ctx = activeContext;
  activeContext = null;
  if (ctx) {
    try {
      await ctx.release();
    } catch {
      // ignore
    }
  }
}

function scheduleIdleRelease() {
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    void releaseLocalLlm();
  }, IDLE_RELEASE_MS);
}

function ensureAppStateListener() {
  if (appStateSubAdded) return;
  appStateSubAdded = true;
  try {
    AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        void releaseLocalLlm();
      }
    });
  } catch {
    // ignore in non-RN environments
  }
}

let activeModelId: string = DEFAULT_LLM_MODEL_ID;
let activeCustomFilename: string | undefined;
let activeDownloadSession: {
  modelId: string;
  cancelled: boolean;
  task: DownloadTask | null;
} | null = null;
let currentDownloadProgress: ModelDownloadProgress | null = null;
const downloadListeners = new Set<(p: ModelDownloadProgress | null) => void>();

function emitDownloadProgress(p: ModelDownloadProgress | null): void {
  currentDownloadProgress = p;
  for (const listener of downloadListeners) {
    try {
      listener(p);
    } catch {
      // ignore
    }
  }
}

export function getLlmDownloadProgress(): ModelDownloadProgress | null {
  return currentDownloadProgress;
}

export function subscribeLlmDownloadProgress(
  listener: (p: ModelDownloadProgress | null) => void
): () => void {
  downloadListeners.add(listener);
  return () => {
    downloadListeners.delete(listener);
  };
}

function ensureTrailingSlash(dir: string): string {
  return dir.endsWith('/') ? dir : `${dir}/`;
}

export function getModelsDirectoryUri(): string | null {
  const fs = getFs();
  if (!fs?.documentDirectory) return null;
  return `${ensureTrailingSlash(fs.documentDirectory)}models/`;
}

export function getActiveLlmModelId(): string {
  return activeModelId;
}

function extractCustomFilename(modelId?: string, customFilename?: string): string | undefined {
  if (modelId && modelId.startsWith('custom:')) {
    return modelId.slice('custom:'.length) || customFilename;
  }
  if (modelId === 'custom') return customFilename;
  return undefined;
}

export function setActiveLlmModel(modelId?: string, customFilename?: string): void {
  const customFile = extractCustomFilename(modelId, customFilename);
  const nextId = customFile
    ? `custom:${customFile}`
    : LLM_MODELS.some((m) => m.id === modelId)
      ? modelId!
      : DEFAULT_LLM_MODEL_ID;
  const changed = nextId !== activeModelId || customFile !== activeCustomFilename;
  activeModelId = nextId;
  activeCustomFilename = customFile;
  if (changed && activeContext) {
    void releaseLocalLlm();
  }
}

function getCatalogModelById(id?: string): LlmModelOption {
  return LLM_MODELS.find((m) => m.id === id) ?? BUNDLED_MODEL;
}

function formatByteSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `约 ${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `约 ${Math.round(bytes / (1024 * 1024))} MB`;
}

async function inspectModelFile(
  filename: string,
  minValidBytes: number
): Promise<{
  uri: string;
  sizeBytes: number;
  found: boolean;
  source: 'documents' | 'bundle' | null;
}> {
  const fs = getFs();
  if (!fs?.getInfoAsync) {
    return { uri: '', sizeBytes: 0, found: false, source: null };
  }
  const modelsDir = getModelsDirectoryUri();
  if (modelsDir) {
    const docUri = `${modelsDir}${filename}`;
    try {
      const info = await fs.getInfoAsync(docUri);
      const size = info.size ?? 0;
      if (info.exists && (size === 0 || size >= minValidBytes)) {
        return { uri: docUri, sizeBytes: size, found: true, source: 'documents' };
      }
    } catch {
      // ignore
    }
  }
  if (fs.bundleDirectory) {
    const bundleUri = `${ensureTrailingSlash(fs.bundleDirectory)}${filename}`;
    try {
      const info = await fs.getInfoAsync(bundleUri);
      const size = info.size ?? 0;
      if (info.exists) {
        return { uri: bundleUri, sizeBytes: size, found: true, source: 'bundle' };
      }
    } catch {
      // ignore
    }
  }
  return { uri: '', sizeBytes: 0, found: false, source: null };
}

async function listCustomModelFiles(): Promise<string[]> {
  const fs = getFs();
  const modelsDir = getModelsDirectoryUri();
  if (!fs?.readDirectoryAsync || !modelsDir) {
    return activeCustomFilename ? [activeCustomFilename] : [];
  }
  const catalogNames = new Set(LLM_MODELS.map((m) => m.filename.toLowerCase()));
  try {
    const entries = await fs.readDirectoryAsync(modelsDir);
    const customFiles = entries.filter(
      (name) => /\.gguf$/i.test(name) && !catalogNames.has(name.toLowerCase())
    );
    if (
      activeCustomFilename &&
      !customFiles.some((n) => n.toLowerCase() === activeCustomFilename!.toLowerCase())
    ) {
      customFiles.unshift(activeCustomFilename);
    }
    return customFiles;
  } catch {
    return activeCustomFilename ? [activeCustomFilename] : [];
  }
}

const FALLBACK_MODEL_ORDER = [
  'qwen3-4b-q4_k_m',
  'hunyuan-4b-q4_k_m',
  'qwen3-4b-q6_k',
  'deepseek-r1-0528-qwen3-8b-q2_k',
  'deepseek-r1-0528-qwen3-8b-ud-iq2_xxs',
  'deepseek-r1-qwen-7b-q3_k_m',
  'qwen3-1.7b-q4_k_m',
  'hunyuan-1.8b-q4_k_m',
  'deepseek-r1-qwen-1.5b-q8_0',
  'deepseek-r1-qwen-1.5b-q4_k_m',
  'qwen3-0.6b-q8_0',
] as const;

async function resolveModelLocation(): Promise<{
  uri: string;
  isAsset: boolean;
  found: boolean;
  modelId: string;
  modelName: string;
  sizeLabel: string;
}> {
  if (activeCustomFilename) {
    const customHit = await inspectModelFile(activeCustomFilename, 50_000_000);
    if (customHit.found) {
      return {
        uri: customHit.uri,
        isAsset: false,
        found: true,
        modelId: `custom:${activeCustomFilename}`,
        modelName: activeCustomFilename.replace(/\.gguf$/i, ''),
        sizeLabel: formatByteSize(customHit.sizeBytes),
      };
    }
  }

  const preferred = getCatalogModelById(activeModelId);
  const preferredHit = await inspectModelFile(preferred.filename, preferred.minValidBytes);
  if (preferredHit.found) {
    return {
      uri: preferredHit.uri,
      isAsset: false,
      found: true,
      modelId: preferred.id,
      modelName: preferred.name,
      sizeLabel: preferred.sizeLabel,
    };
  }

  // 若当前选中档位未安装，并行探测备选档位与自定义模型，按原优先级命中
  const fallbackCandidates = FALLBACK_MODEL_ORDER.filter((id) => id !== preferred.id).map((id) =>
    getCatalogModelById(id)
  );
  const [fallbackHits, customFiles] = await Promise.all([
    Promise.all(fallbackCandidates.map((m) => inspectModelFile(m.filename, m.minValidBytes))),
    listCustomModelFiles(),
  ]);

  for (let i = 0; i < fallbackCandidates.length; i++) {
    if (fallbackHits[i]?.found) {
      const m = fallbackCandidates[i];
      return {
        uri: fallbackHits[i].uri,
        isAsset: false,
        found: true,
        modelId: m.id,
        modelName: m.name,
        sizeLabel: m.sizeLabel,
      };
    }
  }

  if (customFiles.length > 0) {
    const customHits = await Promise.all(
      customFiles.map((filename) => inspectModelFile(filename, 50_000_000))
    );
    for (let i = 0; i < customFiles.length; i++) {
      const hit = customHits[i];
      if (hit?.found) {
        const filename = customFiles[i];
        return {
          uri: hit.uri,
          isAsset: false,
          found: true,
          modelId: `custom:${filename}`,
          modelName: filename.replace(/\.gguf$/i, ''),
          sizeLabel: formatByteSize(hit.sizeBytes),
        };
      }
    }
  }

  return {
    uri: '',
    isAsset: false,
    found: false,
    modelId: preferred.id,
    modelName: preferred.name,
    sizeLabel: preferred.sizeLabel,
  };
}

export async function listInstalledLlmModels(): Promise<InstalledLlmModel[]> {
  const customFiles = await listCustomModelFiles();
  const [catalogHits, customHits] = await Promise.all([
    Promise.all(LLM_MODELS.map((m) => inspectModelFile(m.filename, m.minValidBytes))),
    Promise.all(customFiles.map((filename) => inspectModelFile(filename, 50_000_000))),
  ]);

  const catalogById = new Map<
    string,
    { model: LlmModelOption; hit: Awaited<ReturnType<typeof inspectModelFile>> }
  >();
  for (let i = 0; i < LLM_MODELS.length; i++) {
    catalogById.set(LLM_MODELS[i].id, { model: LLM_MODELS[i], hit: catalogHits[i] });
  }
  const customHitByName = new Map<string, Awaited<ReturnType<typeof inspectModelFile>>>();
  for (let i = 0; i < customFiles.length; i++) {
    customHitByName.set(customFiles[i], customHits[i]);
  }

  // 直接基于并行扫描结果按与 resolveModelLocation 相同优先级确定当前激活模型，避免重复 FS 扫描
  let resolvedActiveId: string | null = null;
  if (activeCustomFilename) {
    const hit =
      customHitByName.get(activeCustomFilename) ??
      (await inspectModelFile(activeCustomFilename, 50_000_000));
    if (hit.found) {
      resolvedActiveId = `custom:${activeCustomFilename}`;
    }
  }
  if (!resolvedActiveId) {
    const preferred = getCatalogModelById(activeModelId);
    if (catalogById.get(preferred.id)?.hit.found) {
      resolvedActiveId = preferred.id;
    }
  }
  if (!resolvedActiveId) {
    for (const id of FALLBACK_MODEL_ORDER) {
      if (catalogById.get(id)?.hit.found) {
        resolvedActiveId = id;
        break;
      }
    }
  }
  if (!resolvedActiveId) {
    for (let i = 0; i < customFiles.length; i++) {
      if (customHits[i]?.found) {
        resolvedActiveId = `custom:${customFiles[i]}`;
        break;
      }
    }
  }

  const list: InstalledLlmModel[] = LLM_MODELS.map((m, i) => {
    const hit = catalogHits[i];
    return {
      ...m,
      installed: hit.found,
      sizeBytes: hit.sizeBytes,
      active: hit.found && resolvedActiveId === m.id,
      source: hit.source,
    };
  });

  for (let i = 0; i < customFiles.length; i++) {
    const filename = customFiles[i];
    const customHit = customHits[i];
    if (!customHit?.found) continue;
    const customId = `custom:${filename}`;
    list.push({
      id: customId,
      family: 'custom',
      name: filename.replace(/\.gguf$/i, ''),
      tierLabel: '本地导入',
      filename,
      sizeLabel: formatByteSize(customHit.sizeBytes),
      expectedBytes: customHit.sizeBytes,
      minValidBytes: 50_000_000,
      recommendedDevices: '自定义导入权重',
      summary: '你从系统「文件」手动导入的 GGUF 模型',
      sources: [],
      installed: true,
      sizeBytes: customHit.sizeBytes,
      active: resolvedActiveId === customId,
      source: customHit.source,
      isCustom: true,
    });
  }

  return list;
}

export async function cleanupStaleModelParts(): Promise<void> {
  if (activeDownloadSession) return;
  const fs = getFs();
  const modelsDir = getModelsDirectoryUri();
  if (!fs?.readDirectoryAsync || !fs.deleteAsync || !modelsDir) return;
  try {
    const entries = await fs.readDirectoryAsync(modelsDir);
    for (const name of entries) {
      if (name.endsWith('.part')) {
        await fs.deleteAsync(`${modelsDir}${name}`, { idempotent: true }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

export async function cancelLlmModelDownload(): Promise<void> {
  const session = activeDownloadSession;
  if (!session) return;
  session.cancelled = true;
  emitDownloadProgress(null);
  try {
    await session.task?.cancelAsync();
  } catch {
    // ignore
  }
}

function orderSourcesByRegion(
  sources: readonly LlmModelSource[],
  region: 'cn' | 'global'
): LlmModelSource[] {
  const isCnUrl = (u: string) => u.includes('modelscope.cn') || u.includes('hf-mirror.com');
  const primary = sources.filter((s) => (region === 'cn' ? isCnUrl(s.url) : !isCnUrl(s.url)));
  const secondary = sources.filter((s) => (region === 'cn' ? !isCnUrl(s.url) : isCnUrl(s.url)));
  return [...primary, ...secondary];
}

export async function downloadLlmModel(
  modelId: string,
  onProgress?: (p: ModelDownloadProgress) => void,
  region: 'cn' | 'global' = 'cn'
): Promise<
  | { ok: true; modelId: string; sizeBytes: number }
  | { ok: false; error: string; cancelled?: boolean }
> {
  if (activeDownloadSession) {
    return { ok: false, error: '当前已有模型正在下载，请等待完成或先取消' };
  }
  const model = LLM_MODELS.find((m) => m.id === modelId);
  if (!model) {
    return { ok: false, error: '未找到指定模型' };
  }
  const fs = getFs();
  const modelsDir = getModelsDirectoryUri();
  if (!fs?.createDownloadResumable || !fs.getInfoAsync || !fs.moveAsync || !modelsDir) {
    return { ok: false, error: '当前环境不支持模型下载（请在 iOS 安装包中使用）' };
  }

  if (fs.makeDirectoryAsync) {
    await fs.makeDirectoryAsync(modelsDir, { intermediates: true }).catch(() => {});
  }

  const finalUri = `${modelsDir}${model.filename}`;
  const partUri = `${finalUri}.part`;
  let lastError = '下载失败，请检查网络连接';
  const session: { modelId: string; cancelled: boolean; task: DownloadTask | null } = {
    modelId: model.id,
    cancelled: false,
    task: null,
  };
  activeDownloadSession = session;
  const orderedSources = orderSourcesByRegion(model.sources, region);

  emitDownloadProgress({
    modelId: model.id,
    writtenBytes: 0,
    totalBytes: model.expectedBytes,
    progress: 0,
    sourceLabel: orderedSources[0]?.label ?? '准备连接',
    speedBytesPerSec: 0,
  });

  try {
    for (const src of orderedSources) {
      if (session.cancelled) {
        return { ok: false, cancelled: true, error: '已取消下载' };
      }
      if (fs.deleteAsync) {
        await fs.deleteAsync(partUri, { idempotent: true }).catch(() => {});
      }

      let lastEmit = 0;
      let prevBytes = 0;
      let prevTime = Date.now();
      let smoothSpeed = 0;

      const task = fs.createDownloadResumable(src.url, partUri, {}, (data) => {
        if (session.cancelled) return;
        const now = Date.now();
        if (
          now - lastEmit < 200 &&
          data.totalBytesWritten < data.totalBytesExpectedToWrite
        ) {
          return;
        }
        const dtSec = Math.max(0.05, (now - prevTime) / 1000);
        const deltaBytes = Math.max(0, data.totalBytesWritten - prevBytes);
        const instantSpeed = deltaBytes / dtSec;
        smoothSpeed = smoothSpeed > 0 ? smoothSpeed * 0.65 + instantSpeed * 0.35 : instantSpeed;
        prevBytes = data.totalBytesWritten;
        prevTime = now;
        lastEmit = now;

        const total =
          data.totalBytesExpectedToWrite > 0
            ? data.totalBytesExpectedToWrite
            : model.expectedBytes;
        const progress = total > 0 ? Math.min(1, Math.max(0, data.totalBytesWritten / total)) : 0;
        const prog: ModelDownloadProgress = {
          modelId: model.id,
          writtenBytes: data.totalBytesWritten,
          totalBytes: total,
          progress,
          sourceLabel: src.label,
          speedBytesPerSec: Math.round(smoothSpeed),
        };
        emitDownloadProgress(prog);
        onProgress?.(prog);
      });

      session.task = task;

      try {
        const result = await task.downloadAsync();
        if (session.cancelled) {
          return { ok: false, cancelled: true, error: '已取消下载' };
        }

        const status = typeof result?.status === 'number' ? result.status : 200;
        if (status < 200 || status >= 300) {
          lastError = `${src.label} 返回状态码 ${status}`;
          continue;
        }

        const info = await fs.getInfoAsync(partUri);
        const sizeBytes = info.size ?? 0;
        if (!info.exists || sizeBytes < model.minValidBytes) {
          lastError = `${src.label} 下载文件不完整，尝试备用源`;
          continue;
        }

        if (fs.deleteAsync) {
          await fs.deleteAsync(finalUri, { idempotent: true }).catch(() => {});
        }
        await fs.moveAsync({ from: partUri, to: finalUri });
        const doneProg: ModelDownloadProgress = {
          modelId: model.id,
          writtenBytes: sizeBytes,
          totalBytes: sizeBytes,
          progress: 1,
          sourceLabel: src.label,
          speedBytesPerSec: 0,
        };
        onProgress?.(doneProg);
        setActiveLlmModel(model.id);
        return { ok: true, modelId: model.id, sizeBytes };
      } catch (e: any) {
        if (session.cancelled) {
          return { ok: false, cancelled: true, error: '已取消下载' };
        }
        lastError = `${src.label} 连接失败：${String(e?.message ?? e)}`;
      }
    }

    return { ok: false, error: lastError };
  } finally {
    if (activeDownloadSession === session) {
      activeDownloadSession = null;
    }
    emitDownloadProgress(null);
    if (fs.deleteAsync) {
      await fs.deleteAsync(partUri, { idempotent: true }).catch(() => {});
    }
  }
}

export async function deleteLlmModel(modelId: string, customFilename?: string): Promise<void> {
  const customFile = extractCustomFilename(modelId, customFilename);
  const filename = customFile ?? LLM_MODELS.find((m) => m.id === modelId)?.filename;
  if (!filename) return;
  if (
    activeModelId === modelId ||
    (customFile && activeCustomFilename === customFile)
  ) {
    await releaseLocalLlm();
  }
  const fs = getFs();
  const modelsDir = getModelsDirectoryUri();
  if (!fs?.deleteAsync || !modelsDir) return;
  const target = `${modelsDir}${filename}`;
  await fs.deleteAsync(target, { idempotent: true }).catch(() => {});
  await fs.deleteAsync(`${target}.part`, { idempotent: true }).catch(() => {});
}

export async function importLlmModelFromUri(
  sourceUri: string,
  originalName: string
): Promise<
  | { ok: true; modelId: string; filename: string; customFilename?: string; sizeBytes: number }
  | { ok: false; error: string }
> {
  const cleanName = (originalName || '').trim();
  if (!/\.gguf$/i.test(cleanName)) {
    return { ok: false, error: '请选择以 .gguf 结尾的量化模型文件' };
  }
  const fs = getFs();
  const modelsDir = getModelsDirectoryUri();
  if (!fs?.getInfoAsync || !modelsDir || (!fs.moveAsync && !fs.copyAsync)) {
    return { ok: false, error: '当前环境不支持导入本地模型' };
  }

  const srcInfo = await fs.getInfoAsync(sourceUri).catch(() => ({ exists: false, size: 0 }));
  const sizeBytes = srcInfo.size ?? 0;
  if (!srcInfo.exists) {
    return { ok: false, error: '无法读取所选文件，请重试' };
  }
  if (sizeBytes > 0 && sizeBytes < 50_000_000) {
    return { ok: false, error: '所选文件过小，不像有效的 GGUF 权重文件' };
  }

  if (fs.makeDirectoryAsync) {
    await fs.makeDirectoryAsync(modelsDir, { intermediates: true }).catch(() => {});
  }

  const matchedCatalog = LLM_MODELS.find(
    (m) => m.filename.toLowerCase() === cleanName.toLowerCase()
  );
  const safeBase = cleanName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const targetFilename = matchedCatalog ? matchedCatalog.filename : safeBase || 'custom-model.gguf';
  const finalUri = `${modelsDir}${targetFilename}`;

  if (fs.deleteAsync) {
    await fs.deleteAsync(finalUri, { idempotent: true }).catch(() => {});
  }

  try {
    if (fs.moveAsync) {
      await fs.moveAsync({ from: sourceUri, to: finalUri });
    } else if (fs.copyAsync) {
      await fs.copyAsync({ from: sourceUri, to: finalUri });
    }
  } catch {
    if (fs.copyAsync) {
      await fs.copyAsync({ from: sourceUri, to: finalUri });
      if (fs.deleteAsync) {
        await fs.deleteAsync(sourceUri, { idempotent: true }).catch(() => {});
      }
    } else {
      return { ok: false, error: '导入文件失败，请检查手机剩余空间' };
    }
  }

  const modelId = matchedCatalog ? matchedCatalog.id : `custom:${targetFilename}`;
  const customFilename = matchedCatalog ? undefined : targetFilename;
  setActiveLlmModel(modelId, customFilename);
  return {
    ok: true,
    modelId,
    filename: targetFilename,
    customFilename,
    sizeBytes,
  };
}

let loadedModelFamily: LlmModelFamily = 'qwen';

async function getOrInitContext(): Promise<LlamaCtx> {
  ensureAppStateListener();
  clearIdleTimer();
  if (activeContext) return activeContext;

  const llama = getLlamaModule();
  if (!llama) {
    throw new Error('当前环境未内置离线推理引擎（请在 iOS 安装包中运行）');
  }

  const loc = await resolveModelLocation();
  if (!loc.found || !loc.uri) {
    throw new Error('尚未下载离线模型，请前往「我的 → 离线大模型」按机型下载或导入');
  }
  loadedModelFamily =
    LLM_MODELS.find((m) => m.id === loc.modelId)?.family ??
    (loc.modelId.startsWith('custom:') ? 'custom' : 'qwen');
  const baseParams = {
    model: loc.uri,
    is_model_asset: loc.isAsset,
    use_mmap: true,
    n_ctx: 4096,
    n_gpu_layers: 99,
  };
  let ctx: LlamaCtx;
  try {
    ctx = await llama.initLlama({
      ...baseParams,
      flash_attn_type: 'on',
      cache_type_k: 'q8_0',
      cache_type_v: 'q8_0',
    });
  } catch {
    try {
      ctx = await llama.initLlama(baseParams);
    } catch {
      // 低内存机型兜底降级上下文窗口，避免初始化 OOM
      ctx = await llama.initLlama({ ...baseParams, n_ctx: 3072 });
    }
  }
  activeContext = ctx;
  scheduleIdleRelease();
  return ctx;
}

export async function getLocalLlmStatus(): Promise<{
  engineAvailable: boolean;
  modelBundled: boolean;
  loaded: boolean;
  modelName: string;
  sizeLabel: string;
  activeModelId: string;
}> {
  const engineAvailable = !!getLlamaModule();
  const loc = await resolveModelLocation();
  return {
    engineAvailable,
    modelBundled: loc.found,
    loaded: activeContext !== null,
    modelName: loc.modelName,
    sizeLabel: loc.sizeLabel,
    activeModelId: loc.modelId,
  };
}

export async function completeStructuredJson<T>(opts: {
  system: string;
  user: string;
  schema: object;
  thinking?: boolean;
  maxTokens?: number;
  temperature?: number;
  signal?: { cancelled: boolean };
}): Promise<{ ok: true; data: T; rawText: string } | { ok: false; error: string }> {
  const run = async (): Promise<
    { ok: true; data: T; rawText: string } | { ok: false; error: string }
  > => {
    if (opts.signal?.cancelled) {
      return { ok: false, error: '已取消' };
    }
    inferringCount += 1;
    try {
      const ctx = await getOrInitContext();
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }
      const supportsThinkingToggle = loadedModelFamily !== 'deepseek';
      let stopRequested = false;
      const res = await ctx.completion(
        {
          messages: [
            { role: 'system', content: opts.system },
            { role: 'user', content: opts.user },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              strict: true,
              schema: opts.schema,
            },
          },
          ...(supportsThinkingToggle
            ? {
                enable_thinking: opts.thinking ?? false,
                chat_template_kwargs: {
                  enable_thinking: opts.thinking ?? false,
                },
              }
            : {}),
          n_predict: opts.maxTokens ?? 320,
          temperature: opts.temperature ?? 0.2,
        },
        opts.signal
          ? () => {
              try {
                if (opts.signal?.cancelled && !stopRequested) {
                  stopRequested = true;
                  safeStopContext(ctx);
                }
              } catch {
                // 严禁在 JSI 回调内向外抛未捕获异常
              }
            }
          : undefined
      );

      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }
      const rawText = (res.content || res.text || '').trim();
      const parsed =
        parseJsonFromLlmOutput<T>(rawText) ??
        (res.text ? parseJsonFromLlmOutput<T>(res.text) : null);
      if (!parsed) {
        return { ok: false, error: '模型返回结构未能解析为有效 JSON' };
      }
      return { ok: true, data: parsed, rawText };
    } catch (e: any) {
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }
      return { ok: false, error: String(e?.message ?? e) };
    } finally {
      inferringCount = Math.max(0, inferringCount - 1);
      if (pendingRelease && inferringCount === 0) {
        pendingRelease = false;
        await releaseLocalLlm();
      } else {
        scheduleIdleRelease();
      }
    }
  };

  const next = chain.then(run, run);
  chain = next;
  return next;
}

/**
 * 深度思考通道（不加 json_schema 语法锁），让 Qwen3 真正展开 `<think>...</think>` 推理并实时流式回传思考过程。
 */
export async function completeWithThinkingJson<T>(opts: {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  fallbackSchema?: object;
  onProgress?: (info: { thinking: string; content: string }) => void;
  signal?: { cancelled: boolean };
}): Promise<
  | { ok: true; data: T; thinkingText: string; rawText: string }
  | { ok: false; error: string; thinkingText: string }
> {
  const run = async (): Promise<
    | { ok: true; data: T; thinkingText: string; rawText: string }
    | { ok: false; error: string; thinkingText: string }
  > => {
    if (opts.signal?.cancelled) {
      return { ok: false, error: '已取消', thinkingText: '' };
    }
    inferringCount += 1;
    let streamThinking = '';
    let rawChunks = '';
    let lastEmit = 0;
    try {
      const ctx = await getOrInitContext();
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消', thinkingText: '' };
      }
      const supportsThinkingToggle = loadedModelFamily !== 'deepseek';
      let stopRequested = false;
      const res = await ctx.completion(
        {
          messages: [
            { role: 'system', content: opts.system },
            { role: 'user', content: opts.user },
          ],
          reasoning_format: 'auto',
          ...(supportsThinkingToggle
            ? {
                enable_thinking: true,
                chat_template_kwargs: {
                  enable_thinking: true,
                },
              }
            : {}),
          n_predict: opts.maxTokens ?? 1400,
          temperature: opts.temperature ?? 0.25,
        },
        (data) => {
          try {
            if (opts.signal?.cancelled) {
              if (!stopRequested) {
                stopRequested = true;
                safeStopContext(ctx);
              }
              return;
            }
            if (data.token) rawChunks += data.token;
            const acc = data.accumulated_text ?? rawChunks;
            if (typeof data.reasoning_content === 'string' && data.reasoning_content) {
              streamThinking = data.reasoning_content;
            } else {
              const parsedThink = extractThinkBlock(acc);
              if (parsedThink) {
                streamThinking = parsedThink;
              } else if (
                acc &&
                !acc.trimStart().startsWith('{') &&
                !acc.trimStart().startsWith('```') &&
                !acc.toLowerCase().includes('</think>')
              ) {
                streamThinking = acc;
              }
            }
            const now = Date.now();
            if (opts.onProgress && now - lastEmit >= 120) {
              lastEmit = now;
              opts.onProgress({
                thinking: streamThinking.trim(),
                content: (data.content ?? acc).trim(),
              });
            }
          } catch {
            // 流式回调运行在 C++ JSI invokeAsync 内，严禁向外抛未捕获异常
          }
        }
      );

      const finalRaw = ((res as any).content || res.text || rawChunks || '').trim();
      const thinkingText = (res.reasoning_content || extractThinkBlock(res.text) || streamThinking).trim();
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消', thinkingText };
      }
      if (opts.onProgress) {
        opts.onProgress({ thinking: thinkingText, content: finalRaw });
      }
      const parsed =
        parseJsonFromLlmOutput<T>(finalRaw) ??
        (res.text ? parseJsonFromLlmOutput<T>(res.text) : null) ??
        (rawChunks ? parseJsonFromLlmOutput<T>(rawChunks) : null);
      if (parsed) {
        return { ok: true, data: parsed, thinkingText, rawText: finalRaw };
      }

      // 思考链耗尽 token 导致 JSON 被截断或未输出时，自动做一次极短的无思考结构化收口提取
      const reasoningSeed = (thinkingText || finalRaw || rawChunks).trim();
      if (reasoningSeed.length >= 16 && !opts.signal?.cancelled) {
        try {
          let recStopRequested = false;
          const recoveryRes = await ctx.completion(
            {
              messages: [
                {
                  role: 'system',
                  content:
                    '请根据下方已经完成的推理结论，直接输出严格合法的纯 JSON 对象，不要包含任何解释文字或 <think> 标签。',
                },
                {
                  role: 'user',
                  content: [
                    '【任务概要】',
                    opts.user.slice(0, 1400),
                    '',
                    '【已完成推理结论】',
                    reasoningSeed.slice(-1600),
                    '',
                    '请直接输出最终 JSON：',
                  ].join('\n'),
                },
              ],
              ...(opts.fallbackSchema
                ? {
                    response_format: {
                      type: 'json_schema',
                      json_schema: {
                        strict: true,
                        schema: opts.fallbackSchema,
                      },
                    },
                  }
                : {}),
              ...(supportsThinkingToggle
                ? {
                    enable_thinking: false,
                    chat_template_kwargs: {
                      enable_thinking: false,
                    },
                  }
                : {}),
              n_predict: 360,
              temperature: 0.1,
            },
            () => {
              try {
                if (opts.signal?.cancelled && !recStopRequested) {
                  recStopRequested = true;
                  safeStopContext(ctx);
                }
              } catch {
                // 严禁在 JSI token 回调中向外抛异常
              }
            }
          );
          if (opts.signal?.cancelled) {
            return { ok: false, error: '已取消', thinkingText };
          }
          const recRaw = ((recoveryRes as any).content || recoveryRes.text || '').trim();
          const recParsed =
            parseJsonFromLlmOutput<T>(recRaw) ??
            (recoveryRes.text ? parseJsonFromLlmOutput<T>(recoveryRes.text) : null);
          if (recParsed) {
            return { ok: true, data: recParsed, thinkingText, rawText: recRaw };
          }
        } catch {
          // 收口失败则按原逻辑返回错误交由下一轮重试
        }
      }

      return {
        ok: false,
        error: '模型本次思考后未能输出有效的 JSON 规则格式',
        thinkingText,
      };
    } catch (e: any) {
      return {
        ok: false,
        error: String(e?.message ?? e),
        thinkingText: streamThinking.trim(),
      };
    } finally {
      inferringCount = Math.max(0, inferringCount - 1);
      if (pendingRelease && inferringCount === 0) {
        pendingRelease = false;
        await releaseLocalLlm();
      } else {
        scheduleIdleRelease();
      }
    }
  };

  const next = chain.then(run, run);
  chain = next;
  return next;
}

export type LlmChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export function splitChatOutput(
  text: string,
  isReasoningTemplate = false
): { content: string; thinking: string } {
  const raw = text || '';
  if (!raw) return { content: '', thinking: '' };

  const lower = raw.toLowerCase();
  const closeTag = '</think>';
  const openTag = '<think>';
  const lastCloseIdx = lower.lastIndexOf(closeTag);

  if (lastCloseIdx >= 0) {
    const beforeClose = raw.slice(0, lastCloseIdx);
    const afterClose = raw.slice(lastCloseIdx + closeTag.length);
    const thinking = beforeClose.replace(/<\/?think>/gi, '').trim();
    const openInAfter = afterClose.toLowerCase().indexOf(openTag);
    const content = (openInAfter >= 0 ? afterClose.slice(0, openInAfter) : afterClose)
      .replace(/<\/?think>/gi, '')
      .trim();
    return { content, thinking };
  }

  const openIdx = lower.indexOf(openTag);
  if (openIdx >= 0) {
    return {
      content: raw.slice(0, openIdx).trim(),
      thinking: raw.slice(openIdx + openTag.length).trim(),
    };
  }

  // DeepSeek-R1 等推理模型对话模板会在 prompt 末尾自动注入 <think>\n，
  // 生成结果在尚未输出 </think> 前全属于内部思考，绝不能直接回显为正式回复。
  if (isReasoningTemplate) {
    return { content: '', thinking: raw.trim() };
  }

  return { content: raw.trim(), thinking: '' };
}

function stripThinkBlocks(text: string, isReasoningTemplate = false): string {
  return splitChatOutput(text, isReasoningTemplate).content;
}

/**
 * 本地离线对话流式通道：
 * 用于「咘咔 AI」自然语言查账点评、消费复盘与自由问答；
 * 支持将 DeepSeek-R1 等推理模型的思考过程与正式回答彻底分离，内置安全中断与全回调异常隔离。
 */
export async function completeChatStream(opts: {
  messages: LlmChatMessage[];
  maxTokens?: number;
  temperature?: number;
  thinking?: boolean;
  onToken?: (visibleText: string) => void;
  onThinking?: (thinkingText: string, elapsedMs: number) => void;
  signal?: { cancelled: boolean };
}): Promise<
  | { ok: true; text: string; thinkingText?: string; thinkingMs?: number }
  | { ok: false; error: string }
> {
  const run = async (): Promise<
    | { ok: true; text: string; thinkingText?: string; thinkingMs?: number }
    | { ok: false; error: string }
  > => {
    if (opts.signal?.cancelled) {
      return { ok: false, error: '已取消' };
    }
    inferringCount += 1;
    let rawChunks = '';
    let lastEmit = 0;
    let lastVisible = '';
    let lastThinking = '';
    let thinkingStartAt = 0;
    let thinkingEndAt = 0;
    const streamStartAt = Date.now();
    try {
      const ctx = await getOrInitContext();
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }
      const isDeepSeekReasoning = loadedModelFamily === 'deepseek';
      const supportsThinkingToggle = !isDeepSeekReasoning;
      const effectiveMaxTokens = isDeepSeekReasoning
        ? Math.max(opts.maxTokens ?? 420, 768)
        : (opts.maxTokens ?? 420);
      let stopRequested = false;
      const res = await ctx.completion(
        {
          messages: opts.messages,
          reasoning_format: 'auto',
          ...(supportsThinkingToggle
            ? {
                enable_thinking: opts.thinking ?? false,
                chat_template_kwargs: {
                  enable_thinking: opts.thinking ?? false,
                },
              }
            : {}),
          n_predict: effectiveMaxTokens,
          temperature: opts.temperature ?? 0.45,
        },
        (data) => {
          try {
            if (opts.signal?.cancelled) {
              if (!stopRequested) {
                stopRequested = true;
                safeStopContext(ctx);
              }
              return;
            }
            if (data.token) rawChunks += data.token;
            const now = Date.now();
            if (now - lastEmit < 80) return;
            lastEmit = now;

            const hasStructuredRc =
              typeof data.reasoning_content === 'string' && data.reasoning_content.trim().length > 0;
            const hasStructuredContent =
              typeof data.content === 'string' && data.content.trim().length > 0;
            const rawSoFar = data.accumulated_text ?? rawChunks;
            const closedSoFar = rawSoFar.toLowerCase().includes('</think>');

            let visible = '';
            let thinking = '';

            if (hasStructuredRc) {
              thinking = data.reasoning_content!.replace(/<\/?think>/gi, '').trim();
              visible = hasStructuredContent
                ? splitChatOutput(data.content!, false).content
                : '';
            } else if (hasStructuredContent) {
              // 若未提供 reasoning_content，则对 DeepSeek 家族按是否已闭合 </think> 严格防泄露
              const split = splitChatOutput(
                data.content!,
                isDeepSeekReasoning && !closedSoFar
              );
              visible = split.content;
              thinking = split.thinking;
            } else {
              const split = splitChatOutput(rawSoFar, isDeepSeekReasoning);
              visible = split.content;
              thinking = split.thinking;
            }

            if (thinking) {
              if (!thinkingStartAt) thinkingStartAt = now;
              if (thinking !== lastThinking) {
                lastThinking = thinking;
                if (!visible && opts.onThinking) {
                  opts.onThinking(thinking, Math.max(1000, now - thinkingStartAt));
                }
              }
            }

            if (visible) {
              if (thinkingStartAt && !thinkingEndAt) thinkingEndAt = now;
              if (visible !== lastVisible) {
                lastVisible = visible;
                opts.onToken?.(visible);
              }
            }
          } catch {
            // 严禁在 JSI 流式回调内向外抛未捕获异常
          }
        }
      );

      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }

      const resContent = typeof (res as any).content === 'string' ? (res as any).content : '';
      const resReasoning =
        typeof (res as any).reasoning_content === 'string'
          ? (res as any).reasoning_content.replace(/<\/?think>/gi, '').trim()
          : '';
      const fullRaw = res.text || rawChunks || '';
      const closedInRaw = fullRaw.toLowerCase().includes('</think>');
      const fallbackSplit = splitChatOutput(fullRaw, isDeepSeekReasoning);
      const contentSplit = resContent.trim()
        ? splitChatOutput(
            resContent,
            isDeepSeekReasoning && !resReasoning && !closedInRaw
          )
        : { content: '', thinking: '' };

      const finalText = resContent.trim() ? contentSplit.content : fallbackSplit.content;
      const finalThinking = (
        resReasoning ||
        contentSplit.thinking ||
        fallbackSplit.thinking ||
        lastThinking
      ).trim();
      const thinkingMs = finalThinking
        ? Math.max(1000, (thinkingEndAt || Date.now()) - (thinkingStartAt || streamStartAt))
        : undefined;

      if (opts.onToken && finalText && finalText !== lastVisible) {
        try {
          opts.onToken(finalText);
        } catch {
          // ignore
        }
      }
      if (!finalText) {
        return { ok: false, error: '模型本次思考未完成正式回复' };
      }
      return {
        ok: true,
        text: finalText,
        ...(finalThinking ? { thinkingText: finalThinking, thinkingMs } : {}),
      };
    } catch (e: any) {
      if (opts.signal?.cancelled) {
        return { ok: false, error: '已取消' };
      }
      return { ok: false, error: String(e?.message ?? e) };
    } finally {
      inferringCount = Math.max(0, inferringCount - 1);
      if (pendingRelease && inferringCount === 0) {
        pendingRelease = false;
        await releaseLocalLlm();
      } else {
        scheduleIdleRelease();
      }
    }
  };

  const next = chain.then(run, run);
  chain = next;
  return next;
}

export async function runLocalLlmSelfTest(): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  const res = await completeStructuredJson<{ status: string; note: string }>({
    system: '你是一个记账助手，只输出 JSON，不要有多余文字。',
    user: '请输出 {"status":"ready","note":"离线引擎工作正常"}',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['status', 'note'],
      additionalProperties: false,
    },
    thinking: false,
    maxTokens: 64,
    temperature: 0,
  });
  const latencyMs = Date.now() - start;
  if (!res.ok) {
    return { ok: false, latencyMs, message: res.error };
  }
  return {
    ok: true,
    latencyMs,
    message: `${BUNDLED_MODEL.name} 推理正常（耗时 ${(latencyMs / 1000).toFixed(1)} 秒）`,
  };
}
