// Turns caption cues (a few words each, cut wherever the captioner chose) into
// whole spoken sentences with the second each one starts and finishes, so the
// AI chat can reply right after every sentence instead of guessing timestamps.

export type Cue = { start: number; end: number; text: string };
export type Sentence = { start: number; end: number; text: string };

// A run of speech with no full stop still gets cut here. Captions often have
// long unpunctuated stretches; at 20s those got one reply every ~22s and the
// chat felt dead. 6s keeps a reply every few seconds (one every ~8s even in
// the Ghostwriting intro, which had none of its full stops transcribed).
const MAX_SENTENCE_SECONDS = 6;

// "Okay?" or "Right." on its own isn't worth a reply; it joins the next sentence.
const MIN_WORDS = 3;

const ENDS_SENTENCE = /[.?!…]["'”’)\]]*$/;

export function toSentences(cues: Cue[]): Sentence[] {
  const out: Sentence[] = [];
  let buf = "";
  let bufStart = 0;

  const flush = (end: number) => {
    const text = buf.replace(/\s+/g, " ").trim();
    if (text) out.push({ start: bufStart, end, text });
    buf = "";
  };

  for (const cue of cues) {
    const text = cue.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    // Split inside the cue too ("...attended online. Do you know..."), placing
    // each piece's end proportionally through the cue's time span.
    const pieces = text.split(/(?<=[.?!…]["'”’)\]]*)\s+/);
    const span = Math.max(0, cue.end - cue.start);
    let used = 0;
    for (const piece of pieces) {
      used += piece.length + 1;
      const pieceEnd = cue.start + span * Math.min(1, used / (text.length + 1));
      if (!buf) bufStart = cue.start + span * Math.max(0, (used - piece.length - 1) / (text.length + 1));
      buf += (buf ? " " : "") + piece;
      const longEnough = buf.split(" ").length >= MIN_WORDS;
      if ((ENDS_SENTENCE.test(piece) && longEnough) || pieceEnd - bufStart >= MAX_SENTENCE_SECONDS) flush(pieceEnd);
    }
  }
  if (buf) flush(cues[cues.length - 1]?.end ?? bufStart);
  return out;
}
