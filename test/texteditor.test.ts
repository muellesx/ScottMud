import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TextEditor, isEditorPrompt } from '../src/renderer/texteditor';

// (Scar's log of 2026-12-30: "bug" in the Sparkle Adventurer Guild; the rest from the mudlib's obj/edit.c)
const HELLO = 'Extended editor! Type ~? for help, ~q to abort and ** to complete.';

test('open from its greeting until the game takes commands again', () => {
  const e = new TextEditor();
  assert.equal(e.line('> ', true), false);
  assert.equal(e.line(HELLO, false), true);
  assert.equal(e.line(' 1]', true), false);
  assert.equal(e.line('The human-eating wolf growls.', false), false);
  assert.equal(e.line(' 2]', true), false);
  assert.equal(e.line('auto-wrap your text? yes/no/always/quit [default: yes] ', true), false);
  assert.equal(e.open, true);
  assert.equal(e.line('Thank you for your report.', false), false);
  assert.equal(e.line('> ', true), true);
  assert.equal(e.open, false);
});

test('known by its prompt alone, and not by a line of text that looks like one', () => {
  const e = new TextEditor();
  e.line(' 3]', false); assert.equal(e.open, false);
  e.line(' 3]', true); assert.equal(e.open, true);
  e.reset(); assert.equal(e.open, false);
});

test('a command typed after a prompt on the same line still opens it', () => {
  const e = new TextEditor();
  e.line(`> ${HELLO}`, false); assert.equal(e.open, true);
});

test('its prompts', () => {
  for (const p of [' 1]', '12]', 'Please answer with y[es], n[o], [a]lways or q[uit]. Autowrap? [yes] ']) assert.equal(isEditorPrompt(p), true, p);
  for (const p of ['> ', '', 'You see a sign [1]', '[default: yes] ']) assert.equal(isEditorPrompt(p), false, p);
});
