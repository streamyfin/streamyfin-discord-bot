import { createClient } from 'redis';

const redisClient = createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379'
});

// Without this listener, a lost connection stops the bot. The client reconnects by itself.
redisClient.on('error', (error) => console.error('Redis error:', error.message || error.code));

redisClient.connect().catch(console.error);

export default redisClient;
