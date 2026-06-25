import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { Campaign } from './db.js';
import { processCampaign } from './worker.js';

let isRedis = false;
let redisConnection = null;
let bullQueue = null;
let bullWorker = null;

// Memory queue fallback variables
const memoryQueue = [];
let memoryQueueProcessing = false;

// Event callbacks for realtime notifications
const progressCallbacks = [];

export function onQueueProgress(callback) {
  progressCallbacks.push(callback);
}

function triggerProgress(campaignId, data) {
  progressCallbacks.forEach(cb => cb(campaignId, data));
}

export async function initQueue() {
  const host = process.env.REDIS_HOST || '127.0.0.1';
  const port = process.env.REDIS_PORT || 6379;

  console.log(`Connecting to Redis at ${host}:${port}...`);
  const testRedis = new Redis({
    host,
    port,
    connectTimeout: 1500,
    maxRetriesPerRequest: null,
    lazyConnect: true
  });

  try {
    await testRedis.connect();
    console.log('Redis connection established. Initializing BullMQ...');
    isRedis = true;
    redisConnection = testRedis;

    bullQueue = new Queue('MailCraftDeliveryEngine', { 
      connection: redisConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000
        }
      }
    });

    bullWorker = new Worker('MailCraftDeliveryEngine', async (job) => {
      const { campaignId } = job.data;
      console.log(`[BullMQ Worker] Starting campaign processing for ID: ${campaignId}`);
      
      triggerProgress(campaignId, { type: 'log', message: `[Worker Processing Engine] Starting task execution unit: ${campaignId}` });

      const progressCallback = async (progressData) => {
        await job.updateProgress(progressData);
        triggerProgress(campaignId, progressData);
      };

      try {
        const result = await processCampaign(campaignId, progressCallback);
        return result;
      } catch (err) {
        console.error(`[BullMQ Worker] Error processing campaign ${campaignId}:`, err);
        throw err;
      }
    }, { 
      connection: redisConnection 
    });

    bullWorker.on('completed', (job, result) => {
      console.log(`[BullMQ Worker] Job completed: ${job.id}`, result);
    });

    bullWorker.on('failed', (job, err) => {
      console.error(`[BullMQ Worker] Job failed: ${job?.id}`, err);
    });

  } catch (err) {
    console.warn(`Redis connection failed (${err.message}). Falling back to custom In-Memory / MongoDB Queue.`);
    isRedis = false;
    testRedis.disconnect();
    
    // Start the in-memory queue consumer loop
    startMemoryQueueConsumer();
  }
}

export async function addCampaignJob(campaignId) {
  if (isRedis && bullQueue) {
    console.log(`[QueueManager] Dispatching campaign ${campaignId} via BullMQ`);
    const job = await bullQueue.add(`campaign-${campaignId}`, { campaignId });
    return { jobId: job.id, type: 'bullmq' };
  } else {
    console.log(`[QueueManager] Dispatching campaign ${campaignId} via Memory Queue`);
    memoryQueue.push(campaignId);
    triggerProgress(campaignId, { type: 'log', message: `[Memory Queue] Job queued. Position in queue: ${memoryQueue.length}` });
    
    // Update campaign status to queued/scheduled if not already
    await Campaign.findByIdAndUpdate(campaignId, { status: 'scheduled' });
    
    // Pulse the consumer
    pulseMemoryQueue();
    return { jobId: `mem-${campaignId}-${Date.now()}`, type: 'memory' };
  }
}

export function getQueueStatus() {
  return {
    isRedis,
    status: isRedis ? 'BullMQ (Redis Connected)' : 'In-Memory Fallback Active',
    queueLength: isRedis ? null : memoryQueue.length
  };
}

// In-Memory Queue Fallback implementation
function startMemoryQueueConsumer() {
  console.log('[Memory Queue] Consumer process started.');
  setInterval(() => {
    pulseMemoryQueue();
  }, 1000);
}

async function pulseMemoryQueue() {
  if (memoryQueueProcessing || memoryQueue.length === 0) return;

  memoryQueueProcessing = true;
  const campaignId = memoryQueue.shift();

  console.log(`[Memory Queue] Processing job for campaign: ${campaignId}`);
  triggerProgress(campaignId, { type: 'log', message: `[Worker Processing Engine] Starting task execution unit: ${campaignId}` });

  const progressCallback = async (progressData) => {
    triggerProgress(campaignId, progressData);
  };

  try {
    await processCampaign(campaignId, progressCallback);
    console.log(`[Memory Queue] Completed processing campaign ${campaignId}`);
  } catch (err) {
    console.error(`[Memory Queue] Error processing campaign ${campaignId}:`, err);
  } finally {
    memoryQueueProcessing = false;
  }
}
