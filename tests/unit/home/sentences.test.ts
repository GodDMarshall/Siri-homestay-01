// The captions of a pinned act show a scene's text a sentence at a time. The split must never
// change a word, and must not be fooled by a full stop inside a number.

import { describe, expect, it } from 'vitest';

import { sentencePart, splitSentences } from '@/components/home/sentences';
import { homeScenes } from '@/content/home';

describe('splitSentences', () => {
  it('splits at sentence ends and nowhere else', () => {
    expect(splitSentences('One. Two? Three.')).toEqual(['One.', 'Two?', 'Three.']);
    expect(splitSentences('Five villas on 4.28 acres. A lawn.')).toEqual([
      'Five villas on 4.28 acres.',
      'A lawn.',
    ]);
    expect(splitSentences('A single sentence')).toEqual(['A single sentence']);
    expect(splitSentences('')).toEqual([]);
  });

  it('puts every scene text back together word for word', () => {
    for (const scene of homeScenes) {
      expect(splitSentences(scene.text).join(' '), scene.id).toBe(scene.text);
    }
  });
});

describe('sentencePart', () => {
  const text = 'Walk the path. Go to bed. Wake up.';

  it('returns the whole text, its first sentence, or the rest', () => {
    expect(sentencePart(text, 'all')).toBe(text);
    expect(sentencePart(text, 'first')).toBe('Walk the path.');
    expect(sentencePart(text, 'rest')).toBe('Go to bed. Wake up.');
  });

  it('gives first and rest that add up to the text', () => {
    for (const scene of homeScenes) {
      const first = sentencePart(scene.text, 'first');
      const rest = sentencePart(scene.text, 'rest');
      expect([first, rest].filter(Boolean).join(' '), scene.id).toBe(scene.text);
    }
  });

  it('has no rest for a single sentence', () => {
    expect(sentencePart('Only one.', 'rest')).toBe('');
    expect(sentencePart('Only one.', 'first')).toBe('Only one.');
  });
});
