import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { Client, EmbedBuilder, MessageFlags } from 'discord.js';
import report from '../commands/bot/report.js';
import redisClient from '../redisClient.js';

const REASON_MAX = 1024;
const id = '1'.repeat(19);

let sent;
let replies;
let late; // More than 3 seconds have passed: Discord refuses a first answer.
let down; // Discord refuses every answer.
let lost; // How many edits Discord refuses before it accepts one.

// index.js signs in as soon as it is imported. Keep its client, and give it the interactions here.
let client;
mock.method(Client.prototype, 'login', async function () { client = this; });
await import('../index.js');
while (!client.commands.has('Report Message')) await nextTurn();
// A rejection here has nobody to catch it in the bot: it stops the process.
const handle = (interaction) => client.listeners('interactionCreate')[0](interaction);

const json = (value) => JSON.parse(JSON.stringify(value));

// Every text Discord counts towards the 6000 characters of an embed.
const embedLength = ({ title = '', description = '', footer, fields = [] }) =>
  [title, description, footer?.text ?? '', ...fields.flatMap(({ name, value }) => [name, value])].join('').length;

// Accepts and refuses the answers like Discord. "replies" gets what the person sees.
function answers() {
  let flags;
  const first = (interaction) => {
    if (down || late || interaction.deferred || interaction.replied) throw new Error('Unknown interaction');
  };
  const next = (interaction) => {
    if (down || lost-- > 0 || !(interaction.deferred || interaction.replied)) throw new Error('Unknown Webhook');
  };
  return {
    deferred: false,
    replied: false,
    async deferReply(options) { first(this); this.deferred = true; flags = options.flags; },
    async reply(answer) { first(this); this.replied = true; replies.push(answer); },
    async update() { first(this); this.replied = true; },
    // The first answer decides who sees the edit.
    async editReply(answer) { next(this); this.replied = true; replies.push({ ...answer, flags }); },
    async followUp(answer) { next(this); replies.push(answer); },
  };
}

// Sends the form for a message with this content, with the longest names and ids Discord allows.
function submit({ content = 'hello', reason = 'spam', send = async (message) => sent.push(json(message)), channels = [[id, { send }]] } = {}) {
  const message = { id, content, author: { id, tag: 'a'.repeat(32) }, channel: { id }, createdTimestamp: Date.now() };
  return handle({
    ...answers(),
    isCommand: () => false,
    isButton: () => false,
    isModalSubmit: () => true,
    customId: `report_modal_${id}`,
    channel: { messages: { fetch: async () => message } },
    fields: { getTextInputValue: () => reason },
    guild: { id, channels: { cache: new Map(channels) } },
    user: { id, tag: 'r'.repeat(32) },
  });
}

// Clicks "mark as solved" on a report.
function solve({ moderator = true } = {}) {
  return handle({
    ...answers(),
    isCommand: () => false,
    isButton: () => true,
    customId: `resolve_report_${id}`,
    guild: { members: { fetch: async () => ({ permissions: { has: () => moderator } }) } },
    user: { id, tag: 's'.repeat(32) },
    message: { embeds: [{ title: 'report' }] },
  });
}

beforeEach(() => {
  sent = [];
  replies = [];
  late = false;
  down = false;
  lost = 0;
  process.env.MOD_LOG_CHANNEL_ID = id;
  mock.method(console, 'error', () => {});
  mock.method(redisClient, 'set', async () => 'OK');
});

afterEach(() => {
  delete process.env.MOD_LOG_CHANNEL_ID;
  mock.restoreAll();
});

for (const length of [1024, 1025, 2000, 4000]) {
  test(`sends a whole message of ${length} characters with the longest reason`, async () => {
    const content = `${'m'.repeat(length - 1)}!`;
    const reason = `${'w'.repeat(REASON_MAX - 1)}!`;
    await submit({ content, reason });

    assert.equal(sent.length, 1, replies[0]?.content);
    const embed = sent[0].embeds[0];
    const texts = [embed.description, ...embed.fields.map(({ value }) => value)];
    assert.ok(texts.some((text) => text.includes(content)), 'the message is cut');
    assert.ok(texts.includes(reason), 'the reason is cut');
    assert.match(replies[0].content, /has been sent/);
    assert.equal(replies[0].flags, MessageFlags.Ephemeral);

    // "mark as solved" in index.js rebuilds the embed and adds a footer.
    const solved = EmbedBuilder.from(embed).setFooter({ text: `Report resolved by ${'s'.repeat(32)}` }).toJSON();
    assert.ok(embedLength(solved) <= 6000, `${embedLength(solved)} characters`);
  });
}

test('names the reporter, and says when the message has no text', async () => {
  await submit({ content: '' });
  assert.match(JSON.stringify(sent[0].embeds[0]), /r{32}/);
  assert.match(JSON.stringify(sent[0].embeds[0]), /No content/);
});

test('the form does not accept a reason longer than an embed field', async () => {
  let modal;
  await report.run({ targetId: id, showModal: async (shown) => { modal = shown.toJSON(); } });
  assert.equal(modal.components[0].components[0].max_length, REASON_MAX);
});

test('only the reporter sees that the moderation channel is missing', async () => {
  await submit({ channels: [] });
  assert.match(replies[0].content, /channel not found/);
  assert.equal(replies[0].flags, MessageFlags.Ephemeral);
});

test('only the reporter sees that the report could not be sent', async () => {
  await submit({ send: async () => { throw new Error('Missing Access'); } });
  assert.equal(replies.length, 1);
  assert.match(replies[0].content, /An error occurred/);
  assert.equal(replies[0].flags, MessageFlags.Ephemeral);
});

const refuseSend = async () => { throw new Error('Missing Access'); };
for (const [name, options, answer] of [
  ['is confirmed', {}, /has been sent/],
  ['says that the moderation channel is missing', { channels: [] }, /channel not found/],
  ['says that it could not be sent', { send: refuseSend }, /An error occurred/],
]) {
  test(`a report that takes more than 3 seconds ${name}, in private`, async () => {
    redisClient.set.mock.mockImplementation(async () => { late = true; });
    await submit(options);
    assert.equal(replies.length, 1);
    assert.match(replies[0].content, answer);
    assert.equal(replies[0].flags, MessageFlags.Ephemeral);
  });
}

test('a report that Discord does not let us answer is not sent, and the bot stays up', async () => {
  down = true;
  await assert.doesNotReject(submit());
  assert.equal(redisClient.set.mock.callCount(), 0);
  assert.equal(sent.length, 0);
});

test('the bot stays up when Discord refuses every answer after the report is sent', async () => {
  await assert.doesNotReject(submit({ send: async (message) => { sent.push(message); down = true; } }));
  assert.equal(sent.length, 1);
});

test('a report that was sent is never announced as failed', async () => {
  lost = 1;
  await submit();
  assert.equal(sent.length, 1);
  assert.deepEqual(replies, []);
  assert.equal(console.error.mock.callCount(), 1);
});

for (const moderator of [true, false]) {
  test(`the bot stays up when "mark as solved" cannot be answered, ${moderator ? 'with' : 'without'} permission`, async () => {
    mock.method(redisClient, 'del', async () => 1);
    down = true;
    await assert.doesNotReject(solve({ moderator }));
  });
}

test('only the moderator sees that a report could not be solved', async () => {
  mock.method(redisClient, 'del', async () => { throw new Error('Redis is down'); });
  await solve();
  assert.equal(replies.length, 1);
  assert.match(replies[0].content, /error while resolving/);
  assert.equal(replies[0].flags, MessageFlags.Ephemeral);
});
