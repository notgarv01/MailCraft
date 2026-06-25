import mongoose from 'mongoose';

const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/mailcraft';

mongoose.connect(mongoURI)
  .then(() => console.log('Connected to MongoDB successfully at mailcraft database.'))
  .catch((err) => console.error('MongoDB connection error:', err));

const campaignSchema = new mongoose.Schema({
  name: { type: String, required: true },
  subject: { type: String, required: true },
  template: { type: String, required: true },
  status: { 
    type: String, 
    enum: ['draft', 'scheduled', 'processing', 'completed', 'failed', 'paused'], 
    default: 'draft' 
  },
  totalRecipients: { type: Number, default: 0 },
  sentCount: { type: Number, default: 0 },
  bounceCount: { type: Number, default: 0 },
  failedCount: { type: Number, default: 0 },
  clickCount: { type: Number, default: 0 },
  scheduledAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
  startedAt: { type: Date },
  completedAt: { type: Date },
  simulatedErrorRate: { type: Number, default: 0 }, // 0 to 1 representing percentage
  activeGateway: { type: String, default: 'AWS_SES_PRIMARY' }
});

const recipientSchema = new mongoose.Schema({
  email: { type: String, required: true },
  name: { type: String },
  variables: { type: Map, of: String },
  campaignId: { type: mongoose.Schema.Types.ObjectId, ref: 'Campaign', required: true },
  status: { 
    type: String, 
    enum: ['pending', 'sent', 'bounced', 'failed', 'clicked'], 
    default: 'pending' 
  },
  sentAt: { type: Date },
  clickedAt: { type: Date },
  errorMessage: { type: String },
  gatewayUsed: { type: String }
});

// Index recipient for quick campaign search and status filtering
recipientSchema.index({ campaignId: 1, status: 1 });

const systemLogSchema = new mongoose.Schema({
  message: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
  level: { type: String, enum: ['info', 'warn', 'error'], default: 'info' },
  campaignId: { type: mongoose.Schema.Types.ObjectId, ref: 'Campaign' }
});

export const Campaign = mongoose.model('Campaign', campaignSchema);
export const Recipient = mongoose.model('Recipient', recipientSchema);
export const SystemLog = mongoose.model('SystemLog', systemLogSchema);

export default mongoose;
