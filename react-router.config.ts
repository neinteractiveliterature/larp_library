import path from 'node:path';
import type { Config } from '@react-router/dev/config';

export default {
  buildDirectory: 'build',
  ssr: true,
  async buildEnd({ reactRouterConfig }) {
    // Only the browser bundle: SST re-bundles the server build, and its hook in sst.config.ts handles that
    const { uploadSourceMaps } = await import('@ballast-js/errors/sentry/sourcemaps');
    // Also deletes the browser's maps, so they aren't deployed to the CDN
    await uploadSourceMaps(path.join(reactRouterConfig.buildDirectory, 'client'), { createRelease: true });
  },
} satisfies Config;
