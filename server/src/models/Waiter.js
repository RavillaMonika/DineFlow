import mongoose from 'mongoose';

const waiterSchema = new mongoose.Schema(
  {
    employeeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    shift: {
      type: String,
      enum: ['Morning', 'Evening', 'Full Day'],
      default: 'Full Day',
    },
    section: {
      type: String,
      trim: true,
      default: 'Main Dining',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const Waiter =
  mongoose.models.Waiter || mongoose.model('Waiter', waiterSchema);
