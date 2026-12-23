import { createMailTransport } from '@ballast-js/mail';
import { sesDelivery } from '@ballast-js/mail/ses';
import type { Transporter } from 'nodemailer';
import { env } from '~/.server/env';

/** Who the app's mail comes from */
export const MAIL_FROM = 'Larp Library <noreply@larplibrary.org>';

// Local development points SMTP_URL at a local SMTP catcher (e.g. Mailpit) so email never leaves the machine; deployed
// environments send through SES. EMAIL_OVERRIDE_RECIPIENT sends everything to one inbox, for stages that aren't
// production.
export const mailTransport: Transporter = createMailTransport({
  smtpUrl: env.SMTP_URL,
  delivery: sesDelivery({ region: env.AWS_REGION }),
  overrideRecipient: env.EMAIL_OVERRIDE_RECIPIENT,
});
