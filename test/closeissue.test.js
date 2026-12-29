import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import axios from 'axios';
import { ChannelType } from 'discord.js';
import closeissue from '../commands/github/closeissue.js';

// Runs /closeissue in a thread holding these messages, newest first as Discord returns them.
async function closeFrom(...contents) {
  const patch = mock.method(axios, 'patch', async () => ({}));
  const replies = [];
  const options = { state: 'closed', state_reason: 'completed' };
  await closeissue.run({
    options: { getString: (name) => options[name] },
    member: { roles: { cache: [{ name: 'Developer' }] } },
    client: { repoOrg: 'streamyfin', repoName: 'streamyfin', githubToken: 'test' },
    channel: {
      type: ChannelType.PublicThread,
      messages: { fetch: async () => contents.map((content) => ({ content })) },
      setLocked: async () => {},
      send: async () => {},
    },
    reply: async ({ content }) => replies.push(content),
  });
  return { url: patch.mock.calls[0]?.arguments[0], reply: replies[0] };
}

const api = (number) => `https://api.github.com/repos/streamyfin/streamyfin/issues/${number}`;

afterEach(() => mock.restoreAll());

for (const [name, content] of [
  ['the message of the bot', '✅ Issue created successfully: https://github.com/streamyfin/streamyfin/issues/12'],
  ['a link without preview', 'see <https://github.com/streamyfin/streamyfin/issues/12>.'],
  ['a Markdown link', '[the issue](https://github.com/streamyfin/streamyfin/issues/12)'],
  ['a link to a comment', 'https://github.com/streamyfin/streamyfin/issues/12#issuecomment-5'],
  ['another case', 'https://github.com/Streamyfin/Streamyfin/issues/12'],
  ['a link that ends a sentence', 'It is https://github.com/streamyfin/streamyfin/issues/12.'],
  ['a link in bold', '**https://github.com/streamyfin/streamyfin/issues/12**!'],
  ['a second link in the message', 'https://example.com and https://github.com/streamyfin/streamyfin/issues/12'],
]) {
  test(`closes the issue from ${name}`, async () => {
    assert.equal((await closeFrom(content)).url, api(12));
  });
}

for (const [name, content] of [
  ['a host that starts like GitHub', 'https://github.com.example.net/streamyfin/streamyfin/issues/99'],
  ['GitHub as a user name', 'https://github.com@example.net/streamyfin/streamyfin/issues/99'],
  ['GitHub in the query', 'https://example.net/issues/99?from=https://github.com'],
  ['another repository', 'https://github.com/someone/else/issues/99'],
  ['a number followed by a word', 'https://github.com/streamyfin/streamyfin/issues/99-foo'],
  ['a decimal number', 'https://github.com/streamyfin/streamyfin/issues/99.5'],
  ['a number followed by an encoded space', 'https://github.com/streamyfin/streamyfin/issues/99%20x'],
  ['words around a link', 'https://github.com is down, see /issues/99'],
]) {
  test(`skips ${name}`, async () => {
    const link = 'https://github.com/streamyfin/streamyfin/issues/12';
    assert.equal((await closeFrom(content, link)).url, api(12));
    mock.restoreAll();
    const alone = await closeFrom(content);
    assert.equal(alone.url, undefined);
    assert.match(alone.reply, /No GitHub link found/);
  });
}

test('takes the newest of two valid links', async () => {
  const link = (number) => `https://github.com/streamyfin/streamyfin/issues/${number}`;
  assert.equal((await closeFrom(link(12), link(34))).url, api(12));
});
