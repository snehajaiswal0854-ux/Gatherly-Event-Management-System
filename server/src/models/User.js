import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: false, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  emailVerified: { type: Boolean, default: false },
  securityQuestion: { type: String, trim: true, maxlength: 200, default: null },
  securityAnswerHash: { type: String, select: false, default: null },
  securityQuestionSetAt: { type: Date, default: null },
  passwordResetTokenHash: { type: String, select: false, default: null },
  passwordResetExpiresAt: { type: Date, default: null },
  passwordResetUsedAt: { type: Date, default: null },
  securityAnswerFailedAttempts: { type: Number, default: 0 },
  securityAnswerLockedUntil: { type: Date, default: null },
  sessions: {
    type: [
      {
        sessionId: { type: String, required: true },
        createdAt: { type: Date, default: Date.now },
        expiresAt: { type: Date, required: true },
        revokedAt: { type: Date, default: null },
        rememberMe: { type: Boolean, default: false },
      },
    ],
    default: [],
  },
}, { timestamps: true });

export default mongoose.model('User', userSchema);