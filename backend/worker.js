import { Campaign, Recipient, SystemLog } from './db.js';

// Global variable tracking recent domain sends within the last 1 second window to implement throttling simulation
const domainSendTimestamps = {};

async function writeWorkerLog(campaignId, level, message, onProgress) {
  const campaignShortId = campaignId.toString().slice(-4);
  const formattedMessage = `[Queue Worker Module #${campaignShortId}] ${message}`;
  
  // Save log to DB
  await SystemLog.create({
    message: formattedMessage,
    level,
    campaignId
  });

  // Pulse updates to sockets
  if (onProgress) {
    onProgress({
      type: 'log',
      log: {
        message: formattedMessage,
        level,
        timestamp: new Date()
      }
    });
  }
}

// Simple sleep helper to simulate async processing and throttle delays
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export async function processCampaign(campaignId, onProgress) {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) {
    throw new Error(`Campaign ${campaignId} not found`);
  }

  // Update status to processing
  campaign.status = 'processing';
  campaign.startedAt = new Date();
  await campaign.save();

  await writeWorkerLog(campaignId, 'info', `Initiating batch chunking criteria parameters...`, onProgress);
  await sleep(400); // Simulate database connection / pipeline init
  await writeWorkerLog(campaignId, 'info', `Micro-handshake successful at aws-ses-us-east-1 routing line.`, onProgress);

  // Fetch all pending recipients
  const recipients = await Recipient.find({ campaignId, status: 'pending' });
  campaign.totalRecipients = recipients.length;
  await campaign.save();

  await writeWorkerLog(campaignId, 'info', `Loaded ${recipients.length} pending recipients. Starting dispatch loop...`, onProgress);

  let sent = 0;
  let bounces = 0;
  let failed = 0;
  let consecutiveFailures = 0;
  
  // Configured batch size to avoid blocking single-thread loop
  const BATCH_SIZE = 10;
  
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    // Check if campaign was paused or cancelled in DB in between batches
    const currentCampaign = await Campaign.findById(campaignId);
    if (!currentCampaign || currentCampaign.status === 'paused' || currentCampaign.status === 'failed') {
      await writeWorkerLog(campaignId, 'warn', `Campaign processing was paused or aborted externally.`, onProgress);
      return { status: currentCampaign?.status || 'aborted' };
    }

    const batch = recipients.slice(i, i + BATCH_SIZE);
    
    // Process batch elements concurrently, but wait for the batch to finish
    await Promise.all(batch.map(async (recipient) => {
      const email = recipient.email;
      const domain = email.split('@')[1] || 'unknown.com';
      const now = Date.now();

      // Implement Domain Throttling / IP Warm-up check
      if (!domainSendTimestamps[domain]) {
        domainSendTimestamps[domain] = [];
      }
      
      // Clean timestamps older than 1 second
      domainSendTimestamps[domain] = domainSendTimestamps[domain].filter(t => now - t < 1000);
      
      const domainLimit = (domain === 'yahoo.com' || domain === 'ymail.com') ? 3 : 5; // Yahoo is strict
      if (domainSendTimestamps[domain].length >= domainLimit) {
        // Apply throttle delay simulation
        await writeWorkerLog(campaignId, 'warn', `[Warmup Monitor] Throttling active for domain ${domain}. Limit is ${domainLimit}/sec. Applying 300ms delay.`, onProgress);
        await sleep(300);
      }
      
      domainSendTimestamps[domain].push(Date.now());

      // Personalize Template
      let body = campaign.template;
      body = body.replace(/\{\{name\}\}/gi, recipient.name || 'Subscriber');
      body = body.replace(/\{\{email\}\}/gi, recipient.email);
      if (recipient.variables) {
        for (const [key, value] of recipient.variables) {
          const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'gi');
          body = body.replace(regex, value);
        }
      }

      // Link Tracking Rewrite
      // Regex matches: href="http://..." or href="https://..."
      const linkRegex = /href="([^"]+)"/gi;
      body = body.replace(linkRegex, (match, url) => {
        // Exclude system tracking URLs
        if (url.includes('/api/track/click')) return match;
        // Wrap URL
        const trackingUrl = `${process.env.BACKEND_URL || 'http://localhost:5000'}/api/track/click?c=${campaignId}&r=${recipient._id}&dest=${encodeURIComponent(url)}`;
        return `href="${trackingUrl}"`;
      });

      // Email Gateway Dispatch Simulation
      // Check if error rate slider triggers failover
      const errorRand = Math.random();
      const currentGateway = campaign.activeGateway;
      
      // Check if recipient address contains a simulation trigger
      const isSimulatedBounce = email.toLowerCase().includes('bounce');
      const isSimulatedFailure = email.toLowerCase().includes('fail');
      
      const shouldFail = isSimulatedFailure || (errorRand < campaign.simulatedErrorRate);
      const shouldBounce = isSimulatedBounce || (!shouldFail && Math.random() < 0.02); // 2% natural bounce rate

      // Simulate network latency (between 50ms and 150ms)
      const latency = Math.floor(Math.random() * 100) + 50;
      await sleep(latency);

      if (shouldFail) {
        failed++;
        consecutiveFailures++;
        recipient.status = 'failed';
        recipient.errorMessage = 'Simulated delivery failure';
        recipient.gatewayUsed = currentGateway;
        await recipient.save();

        await writeWorkerLog(campaignId, 'error', `Send failed to ${email} using ${currentGateway}. (Consecutive: ${consecutiveFailures})`, onProgress);

        // Intelligent Failover triggers: if 3 consecutive failures occur
        if (consecutiveFailures >= 3 && campaign.status === 'processing') {
          let nextGateway = 'SMTP_AUXILIARY';
          if (currentGateway === 'SMTP_AUXILIARY') {
            nextGateway = 'SENDGRID_FALLBACK';
          } else if (currentGateway === 'SENDGRID_FALLBACK') {
            nextGateway = 'AWS_SES_PRIMARY'; // loop back or stay
          }

          if (currentGateway !== nextGateway) {
            campaign.activeGateway = nextGateway;
            await campaign.save();
            await writeWorkerLog(campaignId, 'warn', `[Failover Rules] Saturated primary gateway ${currentGateway}. Failures threshold exceeded. Dynamically falling back to ${nextGateway}!`, onProgress);
            consecutiveFailures = 0; // reset failures after failover
          }
        }
      } else if (shouldBounce) {
        bounces++;
        consecutiveFailures = 0; // reset on success/bounce
        recipient.status = 'bounced';
        recipient.sentAt = new Date();
        recipient.gatewayUsed = currentGateway;
        await recipient.save();

        await writeWorkerLog(campaignId, 'error', `Bounced by recipient mailserver for ${email}. Status: Hard Bounce (550).`, onProgress);
      } else {
        // Success
        sent++;
        consecutiveFailures = 0; // reset on success
        recipient.status = 'sent';
        recipient.sentAt = new Date();
        recipient.gatewayUsed = currentGateway;
        await recipient.save();

        await writeWorkerLog(campaignId, 'info', `Send successful to ${email}. Status: Delivered. Transport: ${currentGateway} (latency: ${latency}ms)`, onProgress);
      }

      // Live Telemetry Progress Update
      if (onProgress) {
        onProgress({
          type: 'progress',
          campaignId,
          metrics: {
            sent,
            bounces,
            failed,
            activeGateway: campaign.activeGateway
          }
        });
      }
    }));

    // Update Campaign stats incrementally in the DB
    campaign.sentCount = sent;
    campaign.bounceCount = bounces;
    campaign.failedCount = failed;
    await campaign.save();

    // Small delay between batches to yield event loop
    await sleep(200);
  }

  // Final updates
  campaign.status = 'completed';
  campaign.completedAt = new Date();
  await campaign.save();

  await writeWorkerLog(campaignId, 'info', `Campaign completed successfully! Total Sent: ${sent}, Bounces: ${bounces}, Failures: ${failed}`, onProgress);

  if (onProgress) {
    onProgress({
      type: 'complete',
      campaignId,
      metrics: {
        sent,
        bounces,
        failed,
        status: 'completed'
      }
    });
  }

  return { status: 'completed', sent, bounces, failed };
}
