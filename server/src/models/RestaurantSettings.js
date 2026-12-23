import mongoose from 'mongoose';

const restaurantSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
    },
    restaurantName: {
      type: String,
      trim: true,
      default: 'DineFlow Kitchen & Dining',
      maxlength: 120,
    },
    address: {
      type: String,
      trim: true,
      default: '14 Residency Road, Indiranagar · Bengaluru 560038',
      maxlength: 240,
    },
    phone: {
      type: String,
      trim: true,
      default: '+91 80 4128 7700',
      maxlength: 40,
    },
    gstin: {
      type: String,
      trim: true,
      default: '29AABCD1234E1Z5',
      maxlength: 32,
    },
    upiId: {
      type: String,
      trim: true,
      default: 'dineflow@icici',
      maxlength: 100,
    },
    taxRate: {
      type: Number,
      default: 0.05,
      min: 0,
      max: 0.28,
    },
    allowPrepay: {
      type: Boolean,
      default: true,
    },
    allowPostpay: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const RestaurantSettings =
  mongoose.models.RestaurantSettings ||
  mongoose.model('RestaurantSettings', restaurantSettingsSchema);
