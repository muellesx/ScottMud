// Scene pictures from Google Gemini. Runs in the main process (the renderer can't reach the
// network). The API key is kept encrypted with the macOS keychain (Electron safeStorage), never in
// settings.json. Pictures are saved as PNG files in the data folder, one per room.

import { safeStorage, nativeImage } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

const API = 'https://generativelanguage.googleapis.com/v1beta';

export class Gemini {
  private autoModel: string | null = null;

  constructor(private dir: () => string) {}

  private keyFile() { return path.join(this.dir(), 'gemini-key.bin'); }
  private imageDir() { return path.join(this.dir(), 'images'); }
  /** Room ids contain "/" and "." (GMCP hashes): hex keeps file names safe and reversible. */
  private imageFile(roomId: string) { return path.join(this.imageDir(), Buffer.from(roomId).toString('hex') + '.png'); }

  hasKey(): boolean { return fs.existsSync(this.keyFile()); }

  setKey(key: string | null) {
    this.autoModel = null;
    if (!key) { try { fs.unlinkSync(this.keyFile()); } catch { /* none */ } return; }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('The system keychain is not available, so the key can\'t be stored safely.');
    fs.mkdirSync(this.dir(), { recursive: true });
    fs.writeFileSync(this.keyFile(), safeStorage.encryptString(key.trim()), { mode: 0o600 });
  }

  private key(): string {
    try { return safeStorage.decryptString(fs.readFileSync(this.keyFile())); }
    catch { throw new Error('No Gemini API key yet. Add one in Settings → Pictures.'); }
  }

  /** The saved picture for a room, as a data: URL, or null. */
  load(roomId: string): string | null {
    try { return dataUrl(fs.readFileSync(this.imageFile(roomId))); } catch { return null; }
  }

  remove(roomId: string) { try { fs.unlinkSync(this.imageFile(roomId)); } catch { /* none */ } }

  /** Every room with a saved picture. */
  list(): string[] {
    try { return fs.readdirSync(this.imageDir()).filter(f => /^[0-9a-f]+\.png$/.test(f)).map(f => Buffer.from(f.slice(0, -4), 'hex').toString()); }
    catch { return []; }
  }

  /**
   * Give a room another room's picture (a stock shot for near-identical rooms). A hard link, so it
   * takes no more disk, and deleting or repainting either room leaves the other's alone.
   */
  share(roomId: string, fromRoomId: string): string | null {
    const from = this.imageFile(fromRoomId), to = this.imageFile(roomId);
    if (!fs.existsSync(from) || fs.existsSync(to)) return this.load(roomId);
    try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); }
    return this.load(roomId);
  }

  /** Google renames image models often: ask which ones this key can use, and prefer a "flash" one. */
  private async pickModel(key: string): Promise<string> {
    if (this.autoModel) return this.autoModel;
    const res = await fetch(`${API}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) throw new Error(await apiError(res));
    const body = await res.json() as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const names = (body.models ?? [])
      .filter(m => /image/i.test(m.name) && (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''));
    // the cheapest that paints well: a Flash Lite image model first (about half a full Flash's price), then Flash
    const score = (n: string) => (/flash/.test(n) ? 4 : 0) + (/lite/.test(n) ? 2 : 0) + (/preview|exp/.test(n) ? -2 : 0);
    names.sort((a, b) => score(b) - score(a) || b.localeCompare(a, undefined, { numeric: true }));
    if (!names.length) throw new Error('Your Gemini key has no image-generation models available. Set a model by name in Settings → Pictures.');
    return (this.autoModel = names[0]);
  }

  /**
   * Pictures sent along as references, made small (512 px JPEG): they only carry the look, so a small
   * one does the job, costs fewer input tokens, and keeps a batch of many requests under its size limit.
   */
  private refParts(refs?: string[]) {
    return (refs ?? []).slice(0, 3).flatMap(id => {
      try {
        const raw = fs.readFileSync(this.imageFile(id));
        const img = nativeImage.createFromBuffer(raw);
        if (img.isEmpty()) return [];
        const { width, height } = img.getSize();
        const small = width > 512 || height > 512 ? img.resize(width >= height ? { width: 512 } : { height: 512 }) : img;
        return [{ inlineData: { mimeType: 'image/jpeg', data: small.toJPEG(78).toString('base64') } }];
      } catch { return []; }
    });
  }

  /** The request for one picture: references, then the prompt; an image back, 1K (the cheapest size that serves). */
  private request(prompt: string, refs: string[] | undefined, aspect: string | undefined, size: 'full' | 'noSize' | 'none', imageSize = '1K') {
    // (every picture square, whatever was asked: the player's choice, 2026-12-21)
    void aspect;
    const imageConfig = size === 'none' ? undefined : { aspectRatio: '1:1', ...(size === 'full' ? { imageSize } : {}) };
    return {
      // (a model that takes no image settings: asked for square in words)
      contents: [{ role: 'user', parts: [...this.refParts(refs), { text: size === 'none' ? `${prompt}\n\nA square picture (1:1).` : prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'], ...(imageConfig && Object.keys(imageConfig).length ? { imageConfig } : {}) },
    };
  }

  /** Generates and saves a picture for a room (one at a time, full price: for a single room the player asked for). */
  async generate(roomId: string, prompt: string, model?: string, aspect?: string, refs?: string[], imageSize = '1K'): Promise<{ dataUrl: string; model: string }> {
    const key = this.key();
    const m = model?.trim() || await this.pickModel(key);
    const ask = (size: 'full' | 'noSize' | 'none') => fetch(`${API}/models/${encodeURIComponent(m)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(this.request(prompt, refs, aspect, size, imageSize)),
    });
    // a model that won't take the size (or any image settings): ask again without (a small size it doesn't
    // offer: the smallest it does, 1K)
    let res = await ask('full');
    if (!res.ok && res.status === 400 && imageSize !== '1K') { imageSize = '1K'; res = await ask('full'); }
    if (!res.ok && res.status === 400) res = await ask('noSize');
    if (!res.ok && res.status === 400) res = await ask('none');
    if (!res.ok) throw new Error(await apiError(res));
    const body = await res.json() as GenResponse;
    return { dataUrl: dataUrl(this.save(roomId, body)), model: m };
  }

  /** The picture in a reply, saved under its key; throws when there's none. */
  private save(key: string, body: GenResponse): Buffer {
    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const img = parts.map(p => p.inlineData?.data ?? p.inline_data?.data).find(Boolean);
    if (!img) {
      const why = body.promptFeedback?.blockReason ?? body.candidates?.[0]?.finishReason ?? parts.find(p => p.text)?.text ?? 'no image in the reply';
      throw new Error(`Gemini didn't return a picture (${String(why).slice(0, 200)}).`);
    }
    const buf = Buffer.from(img, 'base64');
    fs.mkdirSync(this.imageDir(), { recursive: true });
    // (a stock picture shared with another room is a hard link: unlink it, or writing would repaint both)
    this.remove(key);
    fs.writeFileSync(this.imageFile(key), buf);
    return buf;
  }

  /**
   * Batch mode (half price, results within a day): many pictures in one request to Gemini. Returns the
   * batch's name to ask after; the results come back in the order sent.
   */
  async batchCreate(items: { key: string; prompt: string; refs?: string[]; aspect?: string }[], label: string, model?: string): Promise<{ name: string; model: string }> {
    const key = this.key();
    const m = model?.trim() || await this.pickModel(key);
    const send = (size: 'full' | 'noSize' | 'none') => fetch(`${API}/models/${encodeURIComponent(m)}:batchGenerateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ batch: { display_name: label.slice(0, 120), input_config: { requests: { requests: items.map(it => ({ request: this.request(it.prompt, it.refs, it.aspect, size), metadata: { key: it.key } })) } } } }),
    });
    let res = await send('full');
    if (!res.ok && res.status === 400) res = await send('noSize');
    if (!res.ok) throw new Error(await apiError(res));
    const body = await res.json() as { name?: string };
    if (!body.name) throw new Error('Gemini accepted the batch but gave no name for it.');
    return { name: body.name, model: m };
  }

  /**
   * Ask after a batch: its state, and once it's over, each picture saved under its key (in the order sent;
   * a result's own key when it carries one). Returns what became of each.
   */
  async batchGet(name: string, keys: string[]): Promise<{ state: string; done: boolean; results?: { key: string; ok: boolean; error?: string }[] }> {
    const key = this.key();
    const res = await fetch(`${API}/${name.startsWith('batches/') ? name : `batches/${name}`}`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) throw new Error(await apiError(res));
    const j = await res.json() as any;
    const state = String(j?.metadata?.state ?? j?.state ?? j?.metadata?.batchState ?? (j?.done ? 'JOB_STATE_SUCCEEDED' : 'JOB_STATE_RUNNING'));
    const over = /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(state) || j?.done === true;
    if (!over) return { state, done: false };
    const list: any[] = j?.response?.inlinedResponses?.inlinedResponses ?? j?.response?.output?.inlinedResponses?.inlinedResponses
      ?? j?.metadata?.output?.inlinedResponses?.inlinedResponses ?? j?.output?.inlinedResponses?.inlinedResponses ?? j?.dest?.inlinedResponses ?? [];
    const results = keys.map((k, i) => {
      const e = list.find(x => x?.metadata?.key === k) ?? list[i];
      if (!e) return { key: k, ok: false, error: /SUCCEEDED/.test(state) ? 'no result came back for it' : `the batch ended ${state.replace(/^\w+_STATE_/, '').toLowerCase()}` };
      const err = e.error ?? e.output?.error;
      if (err) return { key: k, ok: false, error: String(err.message ?? err.code ?? 'failed') };
      try { this.save(k, (e.response ?? e.output?.response) as GenResponse); return { key: k, ok: true }; }
      catch (x) { return { key: k, ok: false, error: x instanceof Error ? x.message : String(x) }; }
    });
    return { state, done: true, results };
  }
}

type GenPart = { text?: string; inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } };
type GenResponse = { candidates?: { content?: { parts?: GenPart[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };

/** Gemini may answer with PNG or JPEG; label the bytes by what they are. */
function dataUrl(buf: Buffer): string {
  const mime = buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : buf[0] === 0x52 && buf[1] === 0x49 ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function apiError(res: Response): Promise<string> {
  let msg = '';
  try { msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''; } catch { /* not JSON */ }
  if (res.status === 400 && /API key/i.test(msg)) return 'Gemini rejected the API key. Check it in Settings → Pictures.';
  if (res.status === 403) return `Gemini refused the request (403)${msg ? `: ${msg}` : ''}.`;
  if (res.status === 429) return 'Gemini says you have hit your usage limit (429). Image models usually need billing enabled on the key.';
  return `Gemini error ${res.status}${msg ? `: ${msg.slice(0, 300)}` : ''}`;
}
