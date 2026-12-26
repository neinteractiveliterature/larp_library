/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="./.sst/platform/config.d.ts" />

// Everything lives in us-east-1 (the production RDS instance, the uploads bucket and the Lambdas), in the NEIL AWS
// account. The infrastructure this deploys into (the GitHub OIDC deploy role, the production database role, the
// Cloudflare zone) is managed in the neil-terraform repo.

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

    // Not a secret: it ships to the browser
    const sentryDsn = 'https://29f53aa57e6984c5f905eb0dad4630a4@o4506357087076352.ingest.us.sentry.io/4512023434166272';

    // The secrets and environment variables come from the manifest the app validates its settings against
    // (app/.server/envManifest.ts). Every Lambda that runs app code gets all of both: each loads the whole of
    // app/.server/env.ts, so a function given only what it "currently uses" would break the day its code reaches a module
    // that wants another one.
    // The migrator, the permission to send mail through SES (larplibrary.org is a verified SES identity, managed in
    // neil-terraform) and Sentry come from the plugins in ballast.config.ts.
    // Production's secrets come from neil-terraform, which writes them to SSM (its larp_library.tf). They're read at deploy
    // time, so changing one there needs only a deploy here. Other stages have no parameters, and use `sst secret set`.
    const fromSsm = (name: string) =>
      aws.ssm.getParameterOutput({ name: `/larp-library/production/${name}`, withDecryption: true }).value;
    const productionSecrets =
      $app.stage === 'production'
        ? {
            BETTER_AUTH_SECRET: fromSsm('BETTER_AUTH_SECRET'),
            DATABASE_URL: fromSsm('DATABASE_URL'),
            INTERCODE_APP_ID: fromSsm('INTERCODE_APP_ID'),
            INTERCODE_APP_SECRET: fromSsm('INTERCODE_APP_SECRET'),
          }
        : {};

    const { sstAppInfra } = await import('@ballast-js/app/sst');
    const { default: config } = await import('./ballast.config');
    await sstAppInfra({
      config,
      values: {
        ...productionSecrets,
        INTERCODE_URL: 'https://www.neilhosting.net',
        SENTRY_DSN: sentryDsn,
        AWS_S3_BUCKET: uploadsBucket.name,
        // A stage other than production has no domain of its own. To sign in on one, give the address it's reached at (its
        // CloudFront address, which is known only after the first deploy) as APP_URL_BASE in the environment of the deploy.
        APP_URL_BASE:
          $app.stage === 'production'
            ? 'https://www.larplibrary.org'
            : (process.env['APP_URL_BASE'] ?? 'http://localhost:3042'),
      },
      // Presigning uploads, checking they arrived, deleting files
      links: [uploadsBucket],
      // The production RDS instance forces SSL, and Node doesn't trust RDS's CA by default. Every Lambda that talks to the
      // database gets the CA bundle copied in and pointed at by NODE_EXTRA_CA_CERTS (which Node reads at process start).
      copyFiles: [{ from: 'rds-global-bundle.pem', to: './rds-global-bundle.pem' }],
      environment: { NODE_EXTRA_CA_CERTS: '/var/task/rds-global-bundle.pem' },
      web: {
        name: 'LarpLibrary',
        // The production RDS instance is shared with other apps and caps out at 100 connections. Each concurrent
        // container holds its own pool (see app/.server/db/index.ts), so unbounded concurrency lets a burst of traffic
        // (a crawler, say) exhaust the database and take the other apps down with it. Beyond this, requests are
        // throttled instead.
        concurrency: 15,
        args: {
          buildCommand: 'yarn build',
          // Without this, files that drop out of the build linger in the bucket, and in CloudFront's routing, serving stale
          // content for those paths after the code no longer produces them.
          assets: { purge: true },
          domain:
            $app.stage === 'production'
              ? {
                  name: 'www.larplibrary.org',
                  dns: sst.cloudflare.dns(),
                  // The apex (larplibrary.org) already redirects to www, through neil-terraform's Cloudflare setup
                  redirects: ['library.interactiveliterature.org'],
                }
              : undefined,
          server: {
            runtime: 'nodejs22.x',
            architecture: 'arm64',
            memory: '1024 MB',
            timeout: '20 seconds',
          },
        },
        copyFiles: [{ from: 'drizzle', to: './drizzle' }],
      },
    });
  },
});
