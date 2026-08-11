import type { Request, Response } from 'express';
import { asyncHandler } from '@commerce/shared';
import { PaymentService } from '../services/payment.service';
import type { InitiatePaymentBody } from '../schemas';

export function createPaymentController(paymentService: PaymentService) {
  return {
    initiate: asyncHandler(async (req: Request, res: Response) => {
      const payment = await paymentService.initiate(req.body as InitiatePaymentBody);
      res.status(201).json({ data: payment });
    })
  };
}
