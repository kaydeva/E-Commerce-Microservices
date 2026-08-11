import { env, fromCents, logger } from '@commerce/shared';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface SmsMessage {
  to: string;
  body: string;
}

/**
 * Outbound communication adapter. In `console` mode (default) it logs the
 * message instead of delivering — ideal for development and CI. In `smtp`
 * mode it delivers real email through the configured SMTP server.
 *
 * Exactly-once email delivery is impossible in distributed systems; we
 * guarantee at-least-once delivery backed by the event retry ladder and the
 * inbox (see the notification consumer).
 */
export class Messenger {
  private transporter: Transporter | null = null;

  constructor() {
    if (env.SMTP_TRANSPORT === 'smtp') {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth:
          env.SMTP_USER && env.SMTP_PASS
            ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
            : undefined
      });
    }
  }

  async sendEmail(message: MailMessage): Promise<void> {
    if (this.transporter) {
      await this.transporter.sendMail({
        from: env.NOTIFICATION_FROM,
        to: message.to,
        subject: message.subject,
        text: message.body
      });
      return;
    }
    logger.info(
      { to: message.to, subject: message.subject },
      `[email:console] ${message.subject}\n${message.body}`
    );
  }

  async sendSms(message: SmsMessage): Promise<void> {
    // Plug a real SMS provider (Twilio, etc.) here; log for dev/test.
    logger.info({ to: message.to }, `[sms:console] ${message.body}`);
  }
}

/** Notification templates keyed by template name. */
export const templates = {
  payment_received: (d: { checkoutId: string; amountCents: number; currency: string }): { subject: string; body: string } => ({
    subject: `Payment received for checkout ${d.checkoutId}`,
    body: `Thank you! We received your payment of ${fromCents(d.amountCents)} ${d.currency} for checkout ${d.checkoutId}.`
  }),
  payment_failed: (d: { checkoutId: string; reason: string }): { subject: string; body: string } => ({
    subject: 'Payment failed',
    body: `Your payment for checkout ${d.checkoutId} could not be completed: ${d.reason}. Please try again.`
  }),
  order_confirmation: (d: { orderId: string; totalAmountCents: number; currency: string }): { subject: string; body: string } => ({
    subject: `Order ${d.orderId} confirmed`,
    body: `Your order ${d.orderId} for ${fromCents(d.totalAmountCents)} ${d.currency} has been confirmed.`
  }),
  order_cancelled: (d: { orderId: string; reason: string }): { subject: string; body: string } => ({
    subject: `Order ${d.orderId} cancelled`,
    body: `Your order ${d.orderId} was cancelled: ${d.reason}.`
  })
} as const;

export type TemplateName = keyof typeof templates;
