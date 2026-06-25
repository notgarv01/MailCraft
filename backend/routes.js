import express from 'express';
import { Campaign, Recipient, SystemLog } from './db.js';
import { addCampaignJob, getQueueStatus } from './queue.js';

const router = express.Router();

// Helper to write logs
async function logActivity(campaignId, level, message) {
  const campaignShortId = campaignId ? campaignId.toString().slice(-4) : 'SYS';
  const formattedMessage = `[System API #${campaignShortId}] ${message}`;
  await SystemLog.create({
    message: formattedMessage,
    level,
    campaignId
  });
}

// GET all campaigns
router.get('/campaigns', async (req, res) => {
  try {
    const campaigns = await Campaign.find().sort({ createdAt: -1 });
    res.json(campaigns);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET campaign by ID
router.get('/campaigns/:id', async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create campaign
router.post('/campaigns', async (req, res) => {
  try {
    const { name, subject, template, scheduledAt, simulatedErrorRate } = req.body;
    
    if (!name || !subject || !template) {
      return res.status(400).json({ error: 'Name, subject, and template are required' });
    }

    const campaign = new Campaign({
      name,
      subject,
      template,
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      status: scheduledAt ? 'scheduled' : 'draft',
      simulatedErrorRate: Number(simulatedErrorRate) || 0
    });

    await campaign.save();
    await logActivity(campaign._id, 'info', `Campaign "${name}" created successfully.`);

    // If campaign is scheduled for future, check how we queue it, or if it is instant
    if (campaign.scheduledAt && campaign.scheduledAt > new Date()) {
      const delayMs = campaign.scheduledAt.getTime() - Date.now();
      setTimeout(async () => {
        try {
          await addCampaignJob(campaign._id);
        } catch (e) {
          console.error('Failed to trigger scheduled campaign:', e);
        }
      }, delayMs);
      await logActivity(campaign._id, 'info', `Campaign scheduled to execute at ${campaign.scheduledAt.toISOString()}`);
    }

    res.status(201).json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST upload/attach recipients to campaign
router.post('/campaigns/:id/recipients', async (req, res) => {
  try {
    const campaignId = req.params.id;
    const { recipients } = req.body; // Array of { email, name, variables }

    const campaign = await Campaign.findById(campaignId);
    if (!campaign) {
      return res.status(404).json({ error: 'Campaign not found' });
    }

    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'Recipients must be a non-empty array' });
    }

    // Validate and format recipients
    const formattedRecipients = [];
    const invalidRecipients = [];

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    recipients.forEach((rec, idx) => {
      if (!rec.email || !emailRegex.test(rec.email)) {
        invalidRecipients.push({ index: idx, data: rec, reason: 'Invalid or missing email' });
      } else {
        formattedRecipients.push({
          email: rec.email.trim(),
          name: rec.name ? rec.name.trim() : '',
          variables: rec.variables || {},
          campaignId,
          status: 'pending'
        });
      }
    });

    if (formattedRecipients.length === 0) {
      return res.status(400).json({ 
        error: 'No valid recipients found', 
        invalidCount: invalidRecipients.length,
        invalid: invalidRecipients 
      });
    }

    // Bulk insert
    await Recipient.insertMany(formattedRecipients);

    // Update campaign recipient counts
    campaign.totalRecipients += formattedRecipients.length;
    await campaign.save();

    await logActivity(
      campaignId, 
      'info', 
      `Imported ${formattedRecipients.length} recipients. Ignored ${invalidRecipients.length} invalid rows.`
    );

    res.json({
      success: true,
      importedCount: formattedRecipients.length,
      invalidCount: invalidRecipients.length,
      invalid: invalidRecipients,
      totalRecipients: campaign.totalRecipients
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST start campaign instantly
router.post('/campaigns/:id/start', async (req, res) => {
  try {
    const campaignId = req.params.id;
    const campaign = await Campaign.findById(campaignId);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    // Verify campaign has recipients
    const recipientCount = await Recipient.countDocuments({ campaignId, status: 'pending' });
    if (recipientCount === 0) {
      return res.status(400).json({ error: 'No pending recipients found for this campaign. Please upload recipients first.' });
    }

    // Queue campaign execution
    const queueResult = await addCampaignJob(campaignId);
    
    // Update status to processing or scheduled based on queue mode
    campaign.status = 'processing';
    await campaign.save();

    await logActivity(campaignId, 'info', `Manual execution triggered. Queue mode: ${queueResult.type}.`);

    res.json({ success: true, queue: queueResult, campaign });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET Link click tracking endpoint
router.get('/track/click', async (req, res) => {
  try {
    const { c: campaignId, r: recipientId, dest: destinationUrl } = req.query;

    if (!campaignId || !recipientId || !destinationUrl) {
      return res.status(400).send('Missing tracking parameters');
    }

    // Update recipient status if currently sent
    const recipient = await Recipient.findById(recipientId);
    if (recipient && recipient.status !== 'clicked') {
      recipient.status = 'clicked';
      recipient.clickedAt = new Date();
      await recipient.save();

      // Update campaign click count
      await Campaign.findByIdAndUpdate(campaignId, { $inc: { clickCount: 1 } });
      
      const campaignShortId = campaignId.toString().slice(-4);
      const logMessage = `[Queue Worker Module #${campaignShortId}] Client click tracked for ${recipient.email}. Redirecting...`;
      await SystemLog.create({
        message: logMessage,
        level: 'info',
        campaignId
      });
    }

    // Redirect to final destination
    res.redirect(302, decodeURIComponent(destinationUrl));
  } catch (err) {
    console.error('Click tracking error:', err);
    // Even if tracking fails, redirect the user so they get where they want to go
    if (req.query.dest) {
      res.redirect(302, decodeURIComponent(req.query.dest));
    } else {
      res.status(500).send('Error redirection');
    }
  }
});

// GET System Logs
router.get('/logs', async (req, res) => {
  try {
    const { campaignId, limit = 50 } = req.query;
    const filter = {};
    if (campaignId) filter.campaignId = campaignId;

    const logs = await SystemLog.find(filter)
      .sort({ timestamp: -1 })
      .limit(Number(limit));
    res.json(logs.reverse()); // return in chronological order for feed scrolling
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET System analytics metrics
router.get('/analytics', async (req, res) => {
  try {
    const campaignsCount = await Campaign.countDocuments();
    const activeCampaigns = await Campaign.find({ status: 'processing' });
    
    // Aggregate counts
    const aggregation = await Campaign.aggregate([
      {
        $group: {
          _id: null,
          totalSent: { $sum: '$sentCount' },
          totalBounced: { $sum: '$bounceCount' },
          totalFailed: { $sum: '$failedCount' },
          totalClicks: { $sum: '$clickCount' },
          totalRecipients: { $sum: '$totalRecipients' }
        }
      }
    ]);

    const stats = aggregation[0] || {
      totalSent: 0,
      totalBounced: 0,
      totalFailed: 0,
      totalClicks: 0,
      totalRecipients: 0
    };

    const queueStatus = getQueueStatus();

    // Compute simple current throughput
    // For demo purposes, if there are active processing campaigns, we sum up their rate.
    // If not, throughput is 0.
    let currentThroughput = 0;
    if (activeCampaigns.length > 0) {
      // Calculate a fluctuating throughput to make the dashboard charts live and dynamic!
      currentThroughput = activeCampaigns.length * (Math.floor(Math.random() * 8) + 12); // ~12-20 mails/sec per campaign
    }

    res.json({
      campaignsCount,
      activeCampaignsCount: activeCampaigns.length,
      totalSent: stats.totalSent,
      totalBounced: stats.totalBounced,
      totalFailed: stats.totalFailed,
      totalClicks: stats.totalClicks,
      totalRecipients: stats.totalRecipients,
      currentThroughput,
      queueStatus
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
