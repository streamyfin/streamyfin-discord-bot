import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { DiscordAPIError, MessageFlags } from 'discord.js';
import remindme from '../commands/bot/remindme.js';
import redisClient from '../redisClient.js';
import { sendDueReminders, startReminders } from '../reminders.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let store;
let sent;
let client;

const discordError = (status, code) => new DiscordAPIError({ message: 'no', code }, code, status, 'POST', 'url', {});

// Same key and fields as the reminders already stored by the bot.
function storeReminder(dueIn, fields = {}) {
  const reminderTime = Date.now() + dueIn;
  const key = `reminder:4:${reminderTime}`;
  store.set(key, { text: 'tea', userId: '4', reminderTime: String(reminderTime), channelId: '2', ...fields });
  return key;
}

function remind(time, unit, replies = {}) {
  const options = { time, unit, text: 'tea' };
  return remindme.run({
    deferred: false,
    async deferReply() { this.deferred = true; },
    reply: async () => {},
    editReply: async () => {},
    options: { getInteger: (name) => options[name], getString: (name) => options[name] },
    user: { id: '4' },
    channelId: '2',
    channel: { guild: { members: { me: {} } }, permissionsFor: () => new Set(['ViewChannel', 'SendMessages']) },
    client,
    ...replies,
  });
}

beforeEach(() => {
  store = new Map();
  sent = [];
  client = { channels: { fetch: async (id) => ({ send: async (message) => sent.push({ id, ...message }) }) } };
  mock.method(console, 'error', () => {});
  mock.method(redisClient, 'keys', async () => [...store.keys()]);
  mock.method(redisClient, 'del', async (key) => Number(store.delete(key)));
  mock.method(redisClient, 'hSet', async (key, value) => {
    store.set(key, Object.fromEntries(Object.entries(value).map(([k, v]) => [k, String(v)])));
  });
  mock.method(redisClient, 'hGetAll', async (key) => {
    const value = store.get(key) ?? {};
    if (typeof value === 'string') throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
    return value;
  });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

test('sends a stored reminder once it is due, and only once', async () => {
  storeReminder(-1000);
  await sendDueReminders(client);
  await sendDueReminders(client);
  assert.deepEqual(sent.map(({ id, content }) => [id, content]), [['2', '<@4> Reminder: tea']]);
  assert.equal(store.size, 0);
});

test('can notify the person, and nobody else', async () => {
  storeReminder(-1000, { text: '@everyone <@5>' });
  await sendDueReminders(client);
  assert.deepEqual(sent[0].allowedMentions, { users: ['4'] });
});

test('keeps a reminder that is not due', async () => {
  storeReminder(MINUTE);
  await sendDueReminders(client);
  assert.equal(sent.length, 0);
  assert.equal(store.size, 1);
});

test('does not send a 30 day reminder at once', async () => {
  await remind(30, 'days');
  await sleep(50);
  await sendDueReminders(client);
  assert.equal(sent.length, 0);
  assert.equal(store.size, 1);
});

test('sends what /remindme stored, when its time comes', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await remind(5, 'minutes');
  mock.timers.setTime(Date.now() + 5 * MINUTE - 1);
  await sendDueReminders(client);
  assert.equal(sent.length, 0);
  mock.timers.setTime(Date.now() + 1);
  await sendDueReminders(client);
  assert.equal(sent.length, 1);
});

test('stores nothing when Discord does not accept the answer to the command', async () => {
  const refuse = async () => { throw discordError(404, 10062); };
  await assert.rejects(remind(5, 'minutes', { deferReply: refuse, reply: refuse }));
  assert.equal(redisClient.hSet.mock.callCount(), 0);
});

test('answers Discord before it waits for Redis, and confirms after', async () => {
  const steps = [];
  const { hSet } = redisClient;
  mock.method(redisClient, 'hSet', async (...args) => {
    steps.push('store');
    await hSet(...args);
  });
  await remind(5, 'minutes', {
    async deferReply({ flags }) {
      assert.equal(flags, MessageFlags.Ephemeral);
      this.deferred = true;
      steps.push('defer');
    },
    reply: async () => steps.push('reply'),
    editReply: async ({ content }) => steps.push(content),
  });
  assert.deepEqual(steps, ['defer', 'store', '✅ I will remind you about tea in 5 minutes']);
});

test('says so when Redis cannot store the reminder', async () => {
  const answers = [];
  redisClient.hSet.mock.mockImplementationOnce(async () => { throw new Error('Socket closed unexpectedly'); });
  await remind(5, 'minutes', { editReply: async ({ content }) => answers.push(content) });
  assert.equal(answers.length, 1);
  assert.match(answers[0], /An error occurred/);
});

test('forgets the reminder when the confirmation fails', async () => {
  const answers = [];
  await remind(5, 'minutes', {
    editReply: async ({ content }) => {
      answers.push(content);
      if (answers.length === 1) throw discordError(400, 50035);
    },
  });
  assert.match(answers[1], /An error occurred/);
  assert.equal(store.size, 0);
});

test('says when a reminder is late', async () => {
  storeReminder(-DAY);
  await sendDueReminders(client);
  assert.match(sent[0].content, /^<@4> Reminder: tea\n.*late/);
});

test('gives the stored time when it is late, even if Discord is slow', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const dueAt = Number(storeReminder(-DAY).split(':')[2]);
  const { fetch } = client.channels;
  client.channels.fetch = async (id) => {
    mock.timers.setTime(Date.now() + 2 * MINUTE);
    return fetch(id);
  };
  await sendDueReminders(client);
  assert.ok(sent[0].content.includes(`<t:${Math.floor(dueAt / 1000)}:f>`), sent[0].content);
});

// Reminders stored before the 1900 character limit can be longer.
test('cuts the text of a long late reminder, never the late notice', async () => {
  storeReminder(-DAY, { text: 'a'.repeat(1950) });
  await sendDueReminders(client);
  assert.equal(sent[0].content.length, 2000);
  assert.match(sent[0].content, /^<@4> Reminder: a+\n-# Sorry, this is late\. It was due <t:\d+:f>\.$/);
});

test('sends up to 7 days late, then deletes without sending', async () => {
  storeReminder(-7 * DAY + MINUTE, { text: 'recent' });
  storeReminder(-7 * DAY - MINUTE, { text: 'old' });
  await sendDueReminders(client);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /recent/);
  assert.equal(store.size, 0);
});

test('does not send twice when two checks overlap', async () => {
  storeReminder(-1000);
  await Promise.all([sendDueReminders(client), sendDueReminders(client)]);
  assert.equal(sent.length, 1);
});

test('does not send again when Redis fails to delete a sent reminder', async () => {
  storeReminder(-1000);
  redisClient.del.mock.mockImplementationOnce(async () => {
    throw new Error('Socket closed unexpectedly');
  });
  await sendDueReminders(client);
  assert.equal(store.size, 1);
  await sendDueReminders(client);
  assert.equal(sent.length, 1);
  assert.equal(store.size, 0);
});

// Discord remembers a nonce for a few minutes only.
for (const [name, outage, messages] of [
  ['Discord drops a repeat sent at the next check', 5000, 1],
  ['a repeat after a long outage is posted twice, rather than never', 60 * MINUTE, 2],
]) {
  test(`when the answer of Discord is lost, ${name}`, async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.now() });
    storeReminder(-1000, { userId: '398161771476549654' });
    const posted = [];
    let calls = 0;
    client.channels.fetch = async () => ({
      send: async ({ nonce, enforceNonce }) => {
        assert.ok(nonce.length <= 25);
        const known = posted.some((message) => message.nonce === nonce && Date.now() - message.at < 5 * MINUTE);
        if (!enforceNonce || !known) posted.push({ nonce, at: Date.now() });
        if (++calls === 1) throw new Error('timeout');
      },
    });
    await sendDueReminders(client);
    mock.timers.setTime(Date.now() + outage);
    await sendDueReminders(client);
    assert.equal(calls, 2);
    assert.equal(posted.length, messages);
    assert.equal(store.size, 0);
  });
}

for (const [name, fetch] of [
  ['the channel is deleted', async () => { throw discordError(404, 10003); }],
  ['the bot lost access', async () => ({ send: async () => { throw discordError(403, 50001); } })],
  ['Discord refuses the message', async () => ({ send: async () => { throw discordError(400, 50035); } })],
  ['the bot left the server', async () => null],
]) {
  test(`gives up when ${name}`, async () => {
    storeReminder(-1000);
    client.channels.fetch = fetch;
    await sendDueReminders(client);
    assert.equal(store.size, 0);
  });
}

for (const [name, error] of [
  ['the network fails', new Error('fetch failed')],
  ['the token is refused', discordError(401, 0)],
  ['a proxy answers 403 without a Discord code', discordError(403, undefined)],
]) {
  test(`tries again after ${name}`, async () => {
    storeReminder(-1000);
    const { fetch } = client.channels;
    client.channels.fetch = async () => { throw error; };
    await sendDueReminders(client);
    assert.equal(store.size, 1);
    client.channels.fetch = fetch;
    await sendDueReminders(client);
    assert.equal(sent.length, 1);
  });
}

test('deletes broken keys and still sends the others', async () => {
  store.set('reminder:4:soon', { text: 'tea', userId: '4', channelId: '2' });
  store.set(`reminder:4:${Date.now() - 2000}`, 'not a hash');
  store.set(`reminder:4:${Date.now() - 3000}`, { text: 'no channel' });
  storeReminder(-1000);
  await sendDueReminders(client);
  assert.equal(sent.length, 1);
  assert.equal(store.size, 0);
});

test('keeps checking, even after Redis failed', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  redisClient.keys.mock.mockImplementationOnce(async () => {
    throw new Error('Socket closed unexpectedly');
  });
  storeReminder(-1000);
  startReminders(client);
  await sleep(5);
  assert.equal(sent.length, 0);
  mock.timers.tick(MINUTE);
  await sleep(5);
  assert.equal(sent.length, 1);
});

test('a lost Redis connection does not stop the bot', () => {
  assert.doesNotThrow(() => redisClient.emit('error', new Error('Socket closed unexpectedly')));
});
