import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const root = new URL('../commands/', import.meta.url);
// Same rule as loadCommands() in index.js: folders starting with "_" are not loaded.
const files = fs
  .readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith('.js') && !file.startsWith('_'));

test('finds the commands', () => assert.ok(files.length > 0));

// Importing a command that uses Redis connects at once. Without a server that only logs an error,
// with one the socket stays open: this is why "npm test" runs with --test-force-exit.
for (const file of files) {
  test(`loads ${file}`, async () => {
    const { default: command } = await import(new URL(file, root));
    // discord.js calls toJSON() to register the command, and it throws on an invalid one.
    assert.ok(command.data.toJSON().name);
    assert.equal(typeof command.run, 'function');
  });
}
