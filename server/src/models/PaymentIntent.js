import mongoose from 'mongoose';

const paymentIntentSchema = new mongoose.Schema(
  {
    intentId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    orderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    tableNumber: {
      type: Number,
      required: true,
    },
    customerSessionId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    method: {
      type: String,
      enum: ['UPI', 'Card', 'Cash'],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    upiUri: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['Pending', 'Confirmed', 'Expired', 'Cancelled'],
      default: 'Pending',
    },
    paymentTiming: {
      type: String,
      enum: ['before_serving', 'after_serving'],
      default: 'after_serving',
    },
    referenceNote: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

export const PaymentIntent =
  mongoose.models.PaymentIntent || mongoose.model('PaymentIntent', paymentIntentSchema);
