import { Schema, model } from 'mongoose';

const transactionSchema = new Schema(
  {
    tranId: { type: String, required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orders: [{ type: Schema.Types.ObjectId, ref: 'Order' }],
    amount: { type: Number, required: true },
    method: { type: String, enum: ['COD', 'Stripe'], required: true },
    status: { type: String, enum: ['Unpaid', 'Paid'], default: 'Unpaid' },
    gatewayStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'cancelled'],
      default: 'pending',
    },
    stripeSessionId: { type: String, index: true },
    paymentIntentId: String,
    paidAt: Date,
  },
  { timestamps: true },
);

export const Transaction = model('Transaction', transactionSchema);
