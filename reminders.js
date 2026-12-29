import { DiscordAPIError } from 'discord.js';
import redisClient from './redisClient.js';

const CHECK_EVERY_MS = 5 * 1000;
// Past this delay, the message says that the reminder is late.
const LATE_AFTER_MS = 60 * 1000;
// Past this delay, the reminder is deleted and not sent.
const DROP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

// Sent, but Redis could not delete them yet.
const sentKeys = new Set();
let checking = false;

// Redis is the only place that holds the reminders, so a restart of the bot loses none.
export function startReminders(client) {
  sendDueReminders(client);
  setInterval(() => sendDueReminders(client), CHECK_EVERY_MS);
}

export async function sendDueReminders(client) {
  // A slow check must not overlap the next one, or a reminder could be sent twice.
  if (checking) return;
  checking = true;
  try {
    for (const key of await redisClient.keys('reminder:*')) {
      try {
        await handleReminder(client, key);
      } catch (error) {
        // The key stays in Redis, so the next check tries again.
        console.error(`Error sending ${key}:`, error);
      }
    }
  } catch (error) {
    console.error('Error reading the reminders:', error);
  } finally {
    checking = false;
  }
}

// The key is reminder:<userId>:<time in ms>.
async function handleReminder(client, key) {
  const dueAt = Number(key.split(':')[2]);
  const lateBy = Date.now() - dueAt;
  if (lateBy < 0) return;

  // A key without a valid time gives NaN, and is deleted here too.
  if (lateBy <= DROP_AFTER_MS && !sentKeys.has(key)) {
    await sendReminder(client, key, dueAt, lateBy);
    sentKeys.add(key);
  }
  await redisClient.del(key);
  sentKeys.delete(key);
}

// Returns without an error when trying again is useless, so that the key is deleted.
async function sendReminder(client, key, dueAt, lateBy) {
  try {
    const { userId, channelId, text } = await redisClient.hGetAll(key);
    if (!userId || !channelId || !text) {
      console.error(`Deleting ${key}: it is incomplete`);
      return;
    }

    const channel = await client.channels.fetch(channelId);
    if (!channel) {
      console.error(`Deleting ${key}: the bot is no longer in this server`);
      return;
    }

    const start = `<@${userId}> Reminder: `;
    const late = lateBy > LATE_AFTER_MS ? `\n-# Sorry, this is late. It was due <t:${Math.floor(dueAt / 1000)}:f>.` : '';
    await channel.send({
      // Reminders stored before the 1900 character limit can be too long. Cut their text only.
      content: start + text.slice(0, 2000 - start.length - late.length) + late,
      allowedMentions: { users: [userId] },
      // If an answer of Discord is lost, the next check sends again and Discord drops the repeat.
      // Discord remembers a nonce for a few minutes only: after a longer outage, the reminder can be posted twice.
      nonce: key.slice(-25),
      enforceNonce: true,
    });
  } catch (error) {
    if (!isPermanent(error)) throw error;
    console.error(`Deleting ${key}: ${error.message}`);
  }
}

function isPermanent(error) {
  // Bad message, no access, or deleted channel. Anything else can work later,
  // such as a 403 without a Discord code, which comes from a proxy.
  if (error instanceof DiscordAPIError) return [400, 403, 404].includes(error.status) && error.code > 0;
  // The key does not hold a reminder.
  return error.message.startsWith('WRONGTYPE');
}
