import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema(
  {
    menuItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MenuItem',
      required: true,
    },
    itemCode: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    type: { type: String, enum: ['Veg', 'Non-Veg'], required: true },
    imageUrl: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 99 },
    specialInstructions: { type: String, trim: true, default: '', maxlength: 240 },
    itemTotal: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['New', 'Preparing', 'Ready', 'Served'],
      default: 'New',
    },
    statusUpdatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    billNumber: {
      type: String,
      trim: true,
      default: '',
    },
    clientRequestId: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    table: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Table',
      required: true,
    },
    tableNumber: {
      type: Number,
      required: true,
    },
    customerDetails: {
      name: { type: String, required: true, trim: true, maxlength: 100 },
      guests: { type: Number, required: true, min: 1, max: 20 },
    },
    customerSessionId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    waiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Waiter',
      default: null,
    },
    waiterName: {
      type: String,
      trim: true,
      default: 'Self-Service QR',
    },
    items: {
      type: [orderItemSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'Order must contain at least one menu item.',
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    taxRate: {
      type: Number,
      default: 0.05,
    },
    tax: {
      type: Number,
      required: true,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ['Pending', 'Preparing', 'Ready', 'Served', 'Completed'],
      default: 'Pending',
    },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Paid'],
      default: 'Pending',
    },
    paymentTiming: {
      type: String,
      enum: ['before_serving', 'after_serving'],
      default: 'after_serving',
    },
    source: {
      type: String,
      enum: ['customer', 'admin', 'waiter'],
      default: 'customer',
    },
    paidAt: {
      type: Date,
      default: null,
    },
    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            status: { type: String, required: true, trim: true },
            actor: { type: String, enum: ['customer', 'kitchen', 'waiter', 'admin', 'system'], default: 'system' },
            note: { type: String, trim: true, default: '', maxlength: 200 },
            timestamp: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ table: 1, status: 1 });

export const Order =
  mongoose.models.Order || mongoose.model('Order', orderSchema);
