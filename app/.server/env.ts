import 'dotenv/config';
import { loadEnv } from '@ballast-js/config/env';
import { manifest } from '~/.server/envManifest';

export const env = loadEnv(manifest);
