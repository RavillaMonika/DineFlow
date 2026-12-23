import mongoose from 'mongoose';

const staffAccountSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['admin', 'kitchen'],
      required: true,
      unique: true,
    },
    username: {
      type: String,
      trim: true,
      required: true,
      maxlength: 80,
    },
    passwordHash: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

export const StaffAccount =
  mongoose.models.StaffAccount || mongoose.model('StaffAccount', staffAccountSchema);
