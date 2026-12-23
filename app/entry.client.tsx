import { appClient } from '@ballast-js/app/client';
import transforms from 'virtual:ballast/client';

// Bootstrap's JavaScript attaches to `document` as soon as it's imported, so it's loaded here (browser only) rather
// than in root.tsx, which is also run in Node to produce the static HTML shell.
import 'bootstrap/js/dist/alert';
import 'bootstrap/js/dist/dropdown';

// Sentry comes from the plugin in ballast.config.ts, with its settings in sentry.client.ts
appClient({ transforms }).hydrate();
