import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { EmbedBuilder, MessageFlags } from 'discord.js';
import report from '../commands/bot/report.js';
import redisClient from '../redisClient.js';

const REASON_MAX = 1024;
const id = '1'.repeat(19);

let sent;
let replies;

const json = (value) => JSON.parse(JSON.stringify(value));

// Every text Discord counts towards the 6000 characters of an embed.
const embedLength = ({ title = '', description = '', footer, fields = [] }) =>
  [title, description, footer?.text ?? '', ...fields.flatMap(({ name, value }) => [name, value])].join('').length;

// Sends the form for a message with this content, with the longest names and ids Discord allows.
function submit({ content = 'hello', reason = 'spam', send = async (message) => sent.push(json(message)), channels = [[id, { send }]] } = {}) {
  const message = { id, content, author: { id, tag: 'a'.repeat(32) }, channel: { id }, createdTimestamp: Date.now() };
  return report.run({
    isModalSubmit: () => true,
    customId: `report_modal_${id}`,
    channel: { messages: { fetch: async () => message } },
    fields: { getTextInputValue: () => reason },
    guild: { id, channels: { cache: new Map(channels) } },
    user: { id, tag: 'r'.repeat(32) },
    reply: async (answer) => replies.push(answer),
  });
}

beforeEach(() => {
  sent = [];
  replies = [];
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
