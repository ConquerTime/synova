import assert from 'node:assert/strict';
import test from 'node:test';
import { palaceRoomCaptureAnchor } from '../src/lib/kb/palace';
import type { Palace } from '../src/lib/kb/types';
import { basePalace } from './helpers/palace-fixtures';

test('a room capture anchor is a selection carrying the room title and palace key', () => {
  const palace = basePalace('stack') as unknown as Palace;
  const room = palace.rooms[0];
  const anchor = palaceRoomCaptureAnchor(palace, room);

  assert.equal(anchor.kind, 'selection');
  assert.equal(anchor.quote, `${room.locusName} · ${room.techTitle}`);
  assert.equal(anchor.headingId, 'palace:demo-stack-palace:overview');
});