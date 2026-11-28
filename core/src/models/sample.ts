// Dữ liệu mẫu: 13 mô hình của một kho LM Studio, chỉ siêu dữ liệu từ `lms ls --json`, không có đường dẫn máy.
// Đi tắt: bản thật quét kho của người dùng ở vỏ; danh sách này chỉ để giao diện + test có số thật mà ước.
import type { Model } from './models.ts';

const L = (id: string, quant: string, params: string, paramsB: number, arch: string, sizeBytes: number): Model =>
  ({ id, quant, format: 'GGUF', params, paramsB, arch, sizeBytes, kind: 'llm' });

export const SAMPLE_CATALOG: readonly Model[] = [
  L('liquid/lfm2.5-1.2b', 'Q8_0', '1.2B', 1.2, 'lfm2', 1_246_331_840),
  L('qwen3-8b', 'Q4_K_M', '8B', 8, 'qwen3', 5_027_783_488),
  L('qwen3-14b', 'Q4_K_M', '14B', 14, 'qwen3', 9_001_752_960),
  L('ministral-3-8b-instruct-2512', 'Q4_K_M', '8B', 8, 'mistral3', 5_198_911_904),
  L('ministral-3-14b-instruct-2512', 'Q4_K_M', '14B', 14, 'mistral3', 8_239_593_024),
  L('qwen/qwen3.5-9b', 'Q4_K_M', '9B', 9, 'qwen35', 6_548_927_711),
  L('google/gemma-4-12b-qat', 'Q4_0', '12B', 12, 'gemma4', 7_151_067_268),
  L('zai-org/glm-4.6v-flash', 'Q4_K_M', '9.4B', 9.4, 'glm4', 7_953_555_436),
  L('qwen2.5-coder-7b-instruct', 'Q4_K_M', '7B', 7, 'qwen2', 4_683_073_536),
  L('qwen2.5-coder-14b-instruct', 'Q4_K_M', '14B', 14, 'qwen2', 8_988_110_272),
  L('qwen3.6-35b-a3b', 'IQ3_XXS', '35B-A3B', 35, 'qwen35moe', 13_211_155_424),
  // Kho ghi "64x994M" (cách ghi theo chuyên gia); ước KV dùng tổng ~7B (ƯỚC, chưa đối chiếu tệp).
  L('granite-4.0-h-tiny', 'Q4_K_M', '64x994M', 7, 'granitehybrid', 4_230_976_352),
  { id: 'text-embedding-nomic-embed-text-v1.5', quant: 'Q4_K_M', format: 'GGUF', params: '—', paramsB: 0.137,
    arch: 'nomic-bert', sizeBytes: 84_106_624, kind: 'embedding' },
];
