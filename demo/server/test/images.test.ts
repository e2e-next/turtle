// GET /images serves files from the images directory, without depending on the real images.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createPondServer } from '../src/server.ts';

const dir = mkdtempSync(join(tmpdir(), 'pond-images-'));
const server = createPondServer({ imagesDir: dir });
let base = '';

before(async () => {
  writeFileSync(join(dir, 'avatar-01.webp'), Buffer.from('RIFF0000WEBPVP8 '));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

test('a file in the images directory is served as image/webp, with no token', async () => {
  const r = await fetch(`${base}/images/avatar-01.webp`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/webp');
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), 'RIFF0000WEBPVP8 ');
});

test('a missing one is 404 not_found', async () => {
  const r = await fetch(`${base}/images/avatar-02.webp`);
  assert.equal(r.status, 404);
  assert.equal((await r.json()).error, 'not_found');
});
