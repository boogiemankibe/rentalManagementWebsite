//const Redis = require('ioredis');
//const Redlock = require('redlock');
import Redis from "ioredis";
import Redlock from "redlock";

const REDIS_URL = 'redis://127.0.0.1:6379'; // Local Redis
const redis = new Redis(REDIS_URL);
const redlock = new Redlock([redis], { retryCount: 0 });

const LOCK_KEY = 'locks:my-task';
const LOCK_TTL = 5000; // 5 seconds

async function runTaskWithLock() {
  let lock;
  try {
    lock = await redlock.acquire([LOCK_KEY], LOCK_TTL);
    console.log('Acquired lock! Running task...');
    // Simulate work (e.g., generate invoice)
    await new Promise(resolve => setTimeout(resolve, 2000));
    console.log('Task complete.');
  } catch (err) {
    if (err.name === 'LockError') {
      console.log('Lock already held! Skipping...');
      return;
    }
    console.error('Error:', err.message);
  } finally {
    if (lock) await lock.release();
  }
}

// Run the task
runTaskWithLock();