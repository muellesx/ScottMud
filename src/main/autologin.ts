// Auto-login: the character's name and password, kept encrypted with the macOS keychain (Electron safeStorage, like
// the Gemini key), never in a settings file and never handed to the window. Once remembered, each new connection
// answers the game's login prompts by itself: "Please enter your name…" (or "Give name again:") with the name, then
// the password prompt (the server turns its echo off) with the password, sent as a secret (logged as ********).
// Remembering: "/autologin on" arms it, and the next login typed by hand is kept once the game accepts it (GMCP
// Char.Login). A refused name or password stops it for that connection and says so.

import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

interface Creds { name: string; password: string }

const NAME_PROMPT = /(?:Please enter your name|Give name again)[^\n]*:\s*$/i;
const PASSWORD_PROMPT = /\bpassword\s*:\s*$/i;
const REFUSED = /\b(?:Wrong password|Incorrect password|verify the spelling|Illegal password|No such player)\b/i;

export class AutoLogin {
  /** "/autologin on": keep the next login typed by hand. */
  private arming = false;
  /** This connection: where in the login it is, and what was typed (while arming). */
  private phase: 'name' | 'password' | 'done' = 'done';
  private tail = '';
  private typedName: string | null = null;
  private typedPassword: string | null = null;
  private sentByUs = false;

  constructor(private dir: () => string, private send: (line: string, secret: boolean) => void, private note: (msg: string) => void) {}

  private file() { return path.join(this.dir(), 'login.bin'); }
  private load(): Creds | null {
    try { const c = JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file()))) as Creds; return c?.name && c.password ? c : null; } catch { return null; }
  }
  private save(c: Creds) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('The system keychain is not available, so the password can\'t be stored safely.');
    fs.writeFileSync(this.file(), safeStorage.encryptString(JSON.stringify(c)), { mode: 0o600 });
  }

  /** What's set: the name auto-login uses (never the password), and whether the next login will be kept. */
  status(): { name: string | null; arming: boolean } { return { name: this.load()?.name ?? null, arming: this.arming }; }
  /** on: keep the next login typed by hand; off: forget the saved login. */
  set(on: boolean) {
    if (on) { this.arming = true; return; }
    this.arming = false;
    try { fs.unlinkSync(this.file()); } catch { /* none */ }
  }

  /** A new connection: watch for the login prompts. */
  connected() { this.phase = 'name'; this.tail = ''; this.typedName = null; this.typedPassword = null; this.sentByUs = false; }

  /** Game text arriving (before it's logged in). */
  text(t: string) {
    if (this.phase === 'done') return;
    this.tail = (this.tail + t).slice(-400);
    const creds = this.arming ? null : this.load();
    if (this.sentByUs && REFUSED.test(this.tail)) {
      this.phase = 'done';
      this.note('Auto-login: the game refused the saved name or password. Log in by hand; "/autologin on" before you do keeps the new one.');
      return;
    }
    if (this.phase === 'name' && NAME_PROMPT.test(this.tail)) {
      this.tail = '';
      if (creds) { this.sentByUs = true; this.phase = 'password'; this.note(`Auto-login as ${creds.name}…`); this.send(creds.name, false); }
      else { this.phase = 'name'; this.typedName = null; this.typedPassword = null; } // (typed by hand, or asked again after a misspelling: noted as it's sent)
    }
  }

  /** The server turned its echo off (a password prompt), or the prompt text arrived. */
  passwordPrompt() {
    if (this.phase !== 'password' && !(this.phase === 'name' && this.typedName)) return;
    const creds = this.arming ? null : this.load();
    if (creds && this.sentByUs) { this.phase = 'done'; this.send(creds.password, true); }
  }
  /** Text arrived ending in "Password:" without an echo change. */
  promptText(t: string) { if (PASSWORD_PROMPT.test(t)) this.passwordPrompt(); }

  /** A line the player sent (while arming: the name, then the password, are kept until the game accepts them). */
  sent(line: string, secret: boolean) {
    if (!this.arming) return;
    if (secret) { if (this.typedName) this.typedPassword = line; }
    else if (this.phase === 'name' || !this.typedName) { const w = line.trim(); if (/^[a-z]{2,20}$/i.test(w) && w.toLowerCase() !== 'new') { this.typedName = w; this.phase = 'password'; } }
  }

  /** The game accepted a login (GMCP Char.Login): while arming, that's the one to keep. */
  loggedIn() {
    this.phase = 'done';
    if (this.arming && this.typedName && this.typedPassword) {
      try { this.save({ name: this.typedName.toLowerCase(), password: this.typedPassword }); this.arming = false; this.note(`Auto-login set: ${this.typedName} logs in by himself from now on (the password is kept in the macOS keychain). "/autologin off" forgets it.`); }
      catch (e) { this.note(`Auto-login: couldn't keep it: ${(e as Error).message}`); }
    }
    this.typedPassword = null;
  }
}
