// The game's own text editor (genesis-mudlib/obj/edit.c): "bug", "idea", "typo", a note on a board, mail. While it's
// open the game takes every line as text for what's being written, so what the player types goes there word for word
// (never to Claude, an alias or a speedwalk), and nothing of ScottMud's own is sent: it would be written into the text.

const OPENS = /^Extended editor! Type ~\? for help\b/;
/** Its prompt: the number of the next line (" 1]"). */
const LINE_PROMPT = /^\s*\d+\]\s*$/;
/** What it asks as the text is finished, some line being 80 characters or more. */
const WRAP_ASK = /\bauto-?wrap\b.*\]\s*$/i;
/** An ordinary prompt: the game takes commands again. */
const PLAIN_PROMPT = /^(?:>\s*)+$/;

export class TextEditor {
  open = false;
  /** A line from the game (or its prompt): true when it opened or closed the editor. */
  line(plain: string, isPrompt: boolean): boolean {
    const was = this.open;
    const t = plain.replace(/^(?:>\s*)+(?=\S)/, '');
    if (OPENS.test(t.trim())) this.open = true;
    else if (isPrompt && (LINE_PROMPT.test(t) || WRAP_ASK.test(t))) this.open = true;
    else if (isPrompt && PLAIN_PROMPT.test(plain.trim())) this.open = false;
    return this.open !== was;
  }
  /** Out of the game: nothing's being written. */
  reset() { this.open = false; }
}

/** The prompt of the editor, or its last question: what an unfinished line is waiting at. */
export const isEditorPrompt = (plain: string) => LINE_PROMPT.test(plain) || WRAP_ASK.test(plain);
