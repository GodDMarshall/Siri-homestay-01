// Splitting a scene's text into its sentences, so a pinned act can show them one caption at a
// time. The words stay exactly as src/content/home.ts has them.

/** Sentences of `text`, in order. A full stop inside a number ("4.28") does not end one. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.?])\s+(?=\S)/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

export type SentencePart = 'all' | 'first' | 'rest';

/**
 * The part of a text a caption carries: all of it, its first sentence, or everything after the
 * first sentence. A text of a single sentence has no "rest": the result is then empty.
 */
export function sentencePart(text: string, part: SentencePart): string {
  if (part === 'all') return text;
  const [first = '', ...rest] = splitSentences(text);
  return part === 'first' ? first : rest.join(' ');
}
