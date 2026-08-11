import type { Request, Response } from 'express';
import { asyncHandler } from '@commerce/shared';
import { WebhookService } from '../services/webhook.service';

export function createWebhookController(webhookService: WebhookService) {
  return {
    handle: asyncHandler(async (req: Request, res: Response) => {
      const result = await webhookService.handle(req.rawBody ?? '', req.headers['stripe-signature'] as string | undefined);
      res.status(200).json(result);
    })
  };
}
