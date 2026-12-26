import 'dotenv/config';
import { loadEnv } from '@ballast-js/config/env';
import { sstSecrets } from '@ballast-js/config/sst-secrets';
import { manifest } from '~/.server/envManifest';

export const env = loadEnv(manifest, { secrets: sstSecrets });
