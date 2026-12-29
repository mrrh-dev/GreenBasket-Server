import { Router, raw, type Response } from 'express';
import type Stripe from 'stripe';
import { env } from '../config/env.js';
import {
  abandonCheckout,
  finalizePayment,
  releaseTransaction,
} from '../services/payments.js';
import { stripe } from '../services/stripe.js';

const router = Router();

const toClient = (res: Response, result: 'success' | 'fail' | 'cancel') =>
  res.redirect(303, `${env.CLIENT_URL}/payment/${result}`);

// The redirect is only a hint: the result is always read back from Stripe.
router.get('/success', async (req, res) => {
  try {
    const checkout = await stripe.checkout.sessions.retrieve(
      String(req.query.session_id),
    );
    toClient(res, (await finalizePayment(checkout)) ? 'success' : 'fail');
  } catch (error) {
    console.error(error);
    toClient(res, 'fail');
  }
});

router.get('/cancel', async (req, res) => {
  try {
    await abandonCheckout(String(req.query.tran));
    toClient(res, 'cancel');
  } catch (error) {
    console.error(error);
    toClient(res, 'fail');
  }
});

router.post('/webhook', raw({ type: 'application/json' }), async (req, res) => {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      String(req.headers['stripe-signature']),
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    res.status(400).json({ message: 'Invalid signature' });
    return;
  }

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await finalizePayment(event.data.object);
      break;
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const tranId = event.data.object.metadata?.tranId;
      if (tranId) await releaseTransaction(tranId, 'failed');
      break;
    }
  }
  res.json({ received: true });
});

export default router;
