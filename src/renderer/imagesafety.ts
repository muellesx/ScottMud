// When Gemini refuses a picture (its safety filter: PROHIBITED_CONTENT, IMAGE_SAFETY, no image back), the
// prompt is tried again with what might have tripped it taken out: first the sentences with words a filter
// is touchy about (gore, horror, bodies, weight, violence), then, if that's refused too, the long written-out
// look altogether (the short description and the style are left). A refusal isn't billed; at most two retries.

/** Words a safety filter may balk at, in a game's descriptions. */
const RISKY = /\b(?:blood\w*|bleed\w*|gor(?:e|y)|guts|entrails|intestin\w*|severed|decapitat\w*|dismember\w*|mutilat\w*|corpse\w*|carcass\w*|dead|death|die[ds]?|dying|kill\w*|murder\w*|slaughter\w*|butcher\w*|tortur\w*|torment\w*|horror\w*|horrif\w*|terrif\w*|gruesome|grisly|macabre|rott\w*|decay\w*|putrid|maggot\w*|flesh\w*|skin(?:ned|ning)|naked|nude|bare-?chested|topless|breasts?|bosom\w*|cleavage|buxom|curv\w*|voluptuous|seduct\w*|sexy|sensual|lust\w*|erotic|lewd|fat|obese|plump|chubby|skinny|emaciat\w*|starv\w*|anorexic|sweaty|wound\w*|scar(?:s|red)?|slave\w*|chained|whip\w*|drunk\w*|vomit\w*|urin\w*|feces|excrement|child|children|kid|young girl|young boy|little girl|little boy|teen\w*)\b/i;

/** Is this error the filter saying no (worth a softer try), not a key or network problem? */
export function isRefusal(error: string): boolean {
  return /PROHIBITED|SAFETY|BLOCK|RECITATION|didn'?t return a picture|no image|finish_?reason/i.test(error);
}

/**
 * A softer prompt: level 1, every sentence with a touchy word dropped (the ones about style and framing,
 * "No text, no frames", stay); level 2, any long written-out look ("What it looks like: …") dropped too.
 */
export function soften(prompt: string, level: 1 | 2): string {
  const paras = prompt.split(/\n{2,}/);
  const out: string[] = [];
  for (const p of paras) {
    if (level >= 2 && /^(?:What (?:it|they|he|she) looks? like|Its equipment|Their equipment|What it looks like)\b/i.test(p)) continue;
    const sentences = p.split(/(?<=[.!?])\s+/);
    // (who or what it is stays, its touchy words taken out of it: "Creature: sweaty cheerful goblin." -> "cheerful goblin")
    const subject = (x: string) => /^(?:Creature|Adventurer|Object|Item|Thing):/i.test(x);
    const kept = sentences
      .map(x => subject(x) ? x.replace(new RegExp(RISKY.source, 'gi'), '').replace(/\s{2,}/g, ' ').replace(/\s+([.,])/g, '$1') : x)
      .filter(x => subject(x) || !RISKY.test(x) || /\b(?:no text|no lettering|no frames|square picture|plain\b.*background)\b/i.test(x));
    if (kept.length) out.push(kept.join(' '));
  }
  // (nothing grim, whatever else it says)
  out.push('Keep it wholesome and suitable for all ages: nothing violent, gory or revealing.');
  return out.join('\n\n');
}

type Gen = (key: string, prompt: string, model: string, aspect?: string, refs?: string[], imageSize?: string) => Promise<{ ok: true; dataUrl: string; model: string } | { ok: false; error: string }>;

/** imageGenerate, retried softer when the filter refuses it (at most twice). */
export function withSofterRetry(gen: Gen, onRetry?: (key: string, level: number, error: string) => void): Gen {
  return async (key, prompt, model, aspect, refs, imageSize) => {
    let res = await gen(key, prompt, model, aspect, refs, imageSize);
    for (const level of [1, 2] as const) {
      if (res.ok || !isRefusal(res.error)) return res;
      const softer = soften(prompt, level);
      if (softer === prompt) continue;
      onRetry?.(key, level, res.error);
      const again = await gen(key, softer, model, aspect, refs, imageSize);
      if (again.ok) return again;
      res = { ok: false, error: `${again.error} (also refused with the description softened)` };
    }
    return res;
  };
}
