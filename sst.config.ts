/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="./.sst/platform/config.d.ts" />

// Everything lives in us-east-1 (the production RDS instance, the uploads bucket and the Lambdas), in the NEIL AWS
// account. The infrastructure this deploys into (the GitHub OIDC deploy role, the production database role, the
// Cloudflare zone) is managed in the neil-terraform repo.

// The production RDS instance forces SSL, and Node doesn't trust RDS's CA by default. Every Lambda that talks to the
// database gets the CA bundle copied in and pointed at by NODE_EXTRA_CA_CERTS (which Node reads at process start).
const RDS_CA_BUNDLE = { from: 'rds-global-bundle.pem', to: './rds-global-bundle.pem' };
const COPY_FILES = [{ from: 'drizzle', to: './drizzle' }, RDS_CA_BUNDLE];

// Maps a Lambda bundle's stack frames back to source in Sentry: injects debug IDs, uploads the source maps and strips the
// .map files from the deployed zip. The browser's are handled in react-router.config.ts. The release is finalized by the
// one function that owns it (the web server).
async function processSentrySourceMaps(dir: string, finalizeRelease: boolean) {
  const { uploadSourceMaps } = await import('@ballast-js/errors/sentry/sourcemaps');
  await uploadSourceMaps(dir, { finalizeRelease });
}

export default $config({
  app(input) {
    return {
      name: 'larp-library',
      removal: input?.stage === 'production' ? 'retain' : 'remove',
      protect: ['production'].includes(input?.stage),
      home: 'aws',
      providers: {
        aws: { region: 'us-east-1' },
      },
    };
  },
  async run() {
    // Production's bucket already exists (and is managed by neil-terraform, including its CORS rules), so it's imported
    // rather than created.  Other stages get a bucket of their own.
    const uploadsBucket =
      $app.stage === 'production'
        ? sst.aws.Bucket.get('Uploads', 'larp-library-production')
        : new sst.aws.Bucket('Uploads', { access: 'public' });

    const sentryRelease = process.env['SENTRY_RELEASE'] ?? process.env['GITHUB_SHA'];

    // Not a secret: it ships to the browser
    const sentryDsn = 'https://29f53aa57e6984c5f905eb0dad4630a4@o4506357087076352.ingest.us.sentry.io/4512023434166272';

    // The secrets and environment variables come from the manifest the app validates its settings against
    // (app/.server/envManifest.ts). Every Lambda that runs app code gets all of both (web now, and later the job
    // handlers): each loads the whole of app/.server/env.ts, so a function given only what it "currently uses" would
    // break the day its code reaches a module that wants another one.
    const { configInfra } = await import('@ballast-js/config/sst');
    const { manifest } = await import('./app/.server/envManifest');
    const config = configInfra(manifest, {
      INTERCODE_URL: 'https://www.neilhosting.net',
      SENTRY_DSN: sentryDsn,
      AWS_S3_BUCKET: uploadsBucket.name,
      // A stage other than production has no domain of its own. To sign in on one, give the address it's reached at (its
      // CloudFront address, which is known only after the first deploy) as APP_URL_BASE in the environment of the deploy.
      APP_URL_BASE:
        $app.stage === 'production'
          ? 'https://www.larplibrary.org'
          : (process.env['APP_URL_BASE'] ?? 'http://localhost:3042'),
    });
    const appEnvironment = {
      ...config.environment,
      NODE_EXTRA_CA_CERTS: '/var/task/rds-global-bundle.pem',
      // Read by the Sentry SDK itself, which otherwise tags every event as the default environment, with no release
      SENTRY_ENVIRONMENT: $app.stage,
      ...(sentryRelease ? { SENTRY_RELEASE: sentryRelease } : {}),
    };

    // Runs every pending Drizzle migration before the web function is deployed (and, since the web function depends on this
    // invocation, before it starts serving the new code).
    const { databaseMigratorInfra } = await import('@ballast-js/database/sst');
    const migrator = databaseMigratorInfra({
      handler: 'app/.server/handlers/migrate.handler',
      // The migrations folder is bundled too, by databaseMigratorInfra
      copyFiles: [RDS_CA_BUNDLE],
      environment: appEnvironment,
      link: config.links,
      runtime: 'nodejs22.x',
      nodejs: { sourcemap: true },
      hook: { postbuild: (dir) => processSentrySourceMaps(dir, false) },
    });

    new sst.aws.React(
      'LarpLibrary',
      {
        buildCommand: 'yarn build',
        // Without this, files that drop out of the build linger in the bucket, and in CloudFront's routing, serving stale
        // content for those paths after the code no longer produces them.
        assets: { purge: true },
        // Gives the web function access to the uploads bucket: presigning uploads, checking they arrived, deleting files.
        // The secrets are linked to the server function alone (see `transform` below), except under `sst dev`, where the
        // dev server is the command this component's links are given to.
        link: $dev ? [uploadsBucket, ...config.links] : [uploadsBucket],
        permissions: [
          // Sending the brand emails through SES (larplibrary.org is a verified SES identity, managed in neil-terraform)
          { actions: ['ses:SendEmail', 'ses:SendRawEmail'], resources: ['*'] },
        ],
        domain:
          $app.stage === 'production'
            ? {
                name: 'www.larplibrary.org',
                dns: sst.cloudflare.dns(),
                // The apex (larplibrary.org) already redirects to www, through neil-terraform's Cloudflare setup
                redirects: ['library.interactiveliterature.org'],
              }
            : undefined,
        environment: {
          ...appEnvironment,
          // Built into the browser bundle: see app/entry.client.tsx
          VITE_SENTRY_DSN: sentryDsn,
          VITE_SENTRY_ENVIRONMENT: $app.stage,
          ...(sentryRelease ? { VITE_SENTRY_RELEASE: sentryRelease } : {}),
        },
        server: {
          runtime: 'nodejs22.x',
          architecture: 'arm64',
          memory: '1024 MB',
          timeout: '20 seconds',
        },
        transform: {
          server(args) {
            // The secrets are linked to the server function alone. Linking them to the component would also put their
            // values in the build command's environment, where `sst diff` prints them.
            args.link = $resolve([args.link]).apply(([link]) => [...(link ?? []), ...config.links]);
            const existing = Array.isArray(args.copyFiles) ? args.copyFiles : [];
            args.copyFiles = [...existing, ...COPY_FILES];
            // The production RDS instance is shared with other apps and caps out at 100 connections. Each concurrent
            // container holds its own pool (see app/.server/db/index.ts), so unbounded concurrency lets a burst of traffic
            // (a crawler, say) exhaust the database and take the other apps down with it. Beyond this, requests are
            // throttled instead.
            args.concurrency = { reserved: 15 };
            args.nodejs = $resolve([args.nodejs]).apply(([nodejs]) => ({ ...nodejs, sourcemap: true }));
            args.hook = { postbuild: (dir) => processSentrySourceMaps(dir, true) };
          },
        },
      },
      { dependsOn: [migrator.invocation] },
    );
  },
});
