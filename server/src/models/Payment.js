import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true,
    },
    orderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    billNumber: {
      type: String,
      required: true,
      trim: true,
    },
    tableNumber: {
      type: Number,
      required: true,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    method: {
      type: String,
      enum: ['Cash', 'Card', 'UPI'],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ['Pending', 'Paid'],
      default: 'Paid',
    },
    referenceNote: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    paidBy: {
      type: String,
      enum: ['customer', 'waiter', 'admin'],
      default: 'waiter',
    },
    paymentTiming: {
      type: String,
      enum: ['before_serving', 'after_serving'],
      default: 'after_serving',
    },
    clientRequestId: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    paidAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

export const Payment =
  mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
