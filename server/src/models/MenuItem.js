import mongoose from 'mongoose';

export const MENU_CATEGORIES = [
  'Soups',
  'Starters',
  'Chinese',
  'Indian Main Course',
  'Biryani and Rice',
  'Momos',
  'Indian Breads',
  'Desserts',
  'Beverages',
];

const menuItemSchema = new mongoose.Schema(
  {
    itemCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    category: {
      type: String,
      required: true,
      enum: MENU_CATEGORIES,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
    },
    price: {
      type: Number,
      required: true,
      min: 1,
    },
    type: {
      type: String,
      required: true,
      enum: ['Veg', 'Non-Veg'],
    },
    imageUrl: {
      type: String,
      trim: true,
      default: '',
    },
    imageVerified: {
      type: Boolean,
      default: false,
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

menuItemSchema.index({ category: 1, type: 1 });
menuItemSchema.index({ name: 'text', description: 'text' });

export const MenuItem =
  mongoose.models.MenuItem || mongoose.model('MenuItem', menuItemSchema);
