import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Gi? tr? b? m?t ? ??y l? gi? tr? TH?, ch? d?ng trong test c?c b?.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          PUSH_KEY: 'khoa-thu-chi-de-test-0123456789abcdef',
          DEVICE_TOKEN_HASHES: 'ace6736b8f2f7114634c2a9a577219387a56ec0f7b7f61dbf97daf5c95387949',
          OWNER_KEY_HASH: 'a834ba3881a474aec58205ea6a2bcbd70e6b4a32e8173be9bf40787c0b9a71e7',
        },
      },
    }),
  ],
});
