import mongoose from 'mongoose';

const tableSchema = new mongoose.Schema(
  {
    tableNumber: {
      type: Number,
      required: true,
      unique: true,
      min: 1,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
    },
    section: {
      type: String,
      enum: ['Main Hall', 'Window Side', 'Family Lounge', 'Patio'],
      default: 'Main Hall',
    },
    qrSecret: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['Available', 'Occupied', 'Reserved'],
      default: 'Available',
    },
    customerDetails: {
      name: { type: String, trim: true, default: '' },
      guests: { type: Number, min: 0, max: 20, default: 0 },
      assignedAt: { type: Date, default: null },
    },
    assignedWaiter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Waiter',
      default: null,
    },
    currentOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
  },
  { timestamps: true }
);

export const Table =
  mongoose.models.Table || mongoose.model('Table', tableSchema);
