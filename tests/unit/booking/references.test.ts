import { describe, expect, it } from 'vitest';
import {
  generateReference,
  isReference,
  normaliseReference,
  REFERENCE_ALPHABET,
  REFERENCE_LENGTH,
  REFERENCE_PREFIX,
  referenceKind,
  withUniqueReference,
} from '@/lib/booking/references';
import type { Tx } from '@/lib/booking/sql';

/** What postgres.js throws for a unique violation, as far as the code under test looks. */
function uniqueViolation(constraint: string): Error {
  return Object.assign(
    new Error(`duplicate key value violates unique constraint "${constraint}"`),
    {
      name: 'PostgresError',
      code: '23505',
      constraint_name: constraint,
    },
  );
}

/** A stand-in transaction: a savepoint just runs its callback and counts. */
function fakeTransaction() {
  let savepoints = 0;
  const tx = {
    savepoint: async <T>(work: (sp: Tx) => Promise<T>): Promise<T> => {
      savepoints += 1;
      return work(tx as unknown as Tx);
    },
  };
  return { tx: tx as unknown as Tx, savepoints: () => savepoints };
}

describe('the alphabet', () => {
  it('has 30 distinct symbols, digits first', () => {
    expect(REFERENCE_ALPHABET).toBe('23456789ABCDEFGHJKMNPQRSTVWXYZ');
    expect(new Set(REFERENCE_ALPHABET).size).toBe(30);
    expect(REFERENCE_LENGTH).toBe(6);
  });

  it('leaves out every character that looks like another', () => {
    for (const lookAlike of ['0', 'O', '1', 'I', 'L', 'U']) {
      expect(REFERENCE_ALPHABET.includes(lookAlike), lookAlike).toBe(false);
    }
    // Upper-case letters and digits only: nothing to mistype on a phone keyboard.
    expect(REFERENCE_ALPHABET).toMatch(/^[2-9A-Z]+$/);
  });

  it('fits the format the database accepts', () => {
    // enquiries_reference_format: ^SH-[0-9A-Z]{4,12}$, reservations: ^SR-[0-9A-Z]{4,12}$
    for (let count = 0; count < 200; count += 1) {
      expect(generateReference('enquiry')).toMatch(/^SH-[0-9A-Z]{4,12}$/);
      expect(generateReference('reservation')).toMatch(/^SR-[0-9A-Z]{4,12}$/);
    }
  });
});

describe('generateReference', () => {
  it('gives SH- for enquiries and SR- for reservations', () => {
    expect(REFERENCE_PREFIX).toEqual({ enquiry: 'SH', reservation: 'SR' });
    expect(generateReference('enquiry')).toMatch(/^SH-[2-9A-HJKMNP-TV-Z]{6}$/);
    expect(generateReference('reservation')).toMatch(/^SR-[2-9A-HJKMNP-TV-Z]{6}$/);
  });

  it('uses only the alphabet, and all of it', () => {
    const seen = new Set<string>();
    for (let count = 0; count < 3000; count += 1) {
      const body = generateReference('enquiry').slice(3);
      expect(body).toHaveLength(REFERENCE_LENGTH);
      for (const symbol of body) {
        expect(REFERENCE_ALPHABET.includes(symbol), symbol).toBe(true);
        seen.add(symbol);
      }
    }
    // 18,000 draws from 30 symbols: every symbol turns up.
    expect(seen.size).toBe(30);
  });

  it('spreads the symbols evenly over every position', () => {
    const draws = 30_000;
    const counts = Array.from({ length: REFERENCE_LENGTH }, () => new Map<string, number>());
    for (let count = 0; count < draws; count += 1) {
      const body = generateReference('reservation').slice(3);
      [...body].forEach((symbol, position) => {
        const tally = counts[position];
        tally?.set(symbol, (tally.get(symbol) ?? 0) + 1);
      });
    }
    // Each symbol is expected 1,000 times per position. A fair generator stays
    // well inside 750 to 1,250; a modulo-biased or stuck one does not.
    for (const tally of counts) {
      expect(tally.size).toBe(30);
      for (const [symbol, seen] of tally) {
        expect(seen, symbol).toBeGreaterThan(750);
        expect(seen, symbol).toBeLessThan(1250);
      }
    }
  });

  it('does not repeat itself in practice', () => {
    const references = new Set<string>();
    for (let count = 0; count < 5000; count += 1) references.add(generateReference('enquiry'));
    // 5,000 draws from 729 million: a repeat is possible, more than a couple is a fault.
    expect(references.size).toBeGreaterThanOrEqual(4998);
  });
});

describe('isReference and referenceKind', () => {
  it('accepts references of the right shape', () => {
    expect(isReference('SH-7K3Q9D')).toBe(true);
    expect(isReference('SR-4M8T2X')).toBe(true);
    expect(isReference('SH-7K3Q9D', 'enquiry')).toBe(true);
    expect(isReference('SR-4M8T2X', 'reservation')).toBe(true);
    expect(referenceKind('SH-7K3Q9D')).toBe('enquiry');
    expect(referenceKind('SR-4M8T2X')).toBe('reservation');
  });

  it('refuses the wrong kind, look-alike characters and anything malformed', () => {
    expect(isReference('SH-7K3Q9D', 'reservation')).toBe(false);
    expect(isReference('SR-4M8T2X', 'enquiry')).toBe(false);
    const invalid: unknown[] = [
      'SH-7K3Q9',
      'SH-7K3Q9DD',
      'SH7K3Q9D',
      'sh-7k3q9d',
      'SH-7K3Q9O',
      'SH-7K3Q90',
      'SH-1K3Q9D',
      'SH-IK3Q9D',
      'SH-LK3Q9D',
      'SH-UK3Q9D',
      'SX-7K3Q9D',
      ' SH-7K3Q9D',
      'SH-7K3Q9D\n',
      '',
      null,
      undefined,
      7,
    ];
    for (const value of invalid) {
      expect(isReference(value), String(value)).toBe(false);
    }
    expect(referenceKind('SX-7K3Q9D')).toBeNull();
    expect(referenceKind('nonsense')).toBeNull();
  });
});

describe('normaliseReference', () => {
  it('tidies what a person types or reads out', () => {
    expect(normaliseReference('SH-7K3Q9D')).toBe('SH-7K3Q9D');
    expect(normaliseReference('sh-7k3q9d')).toBe('SH-7K3Q9D');
    expect(normaliseReference('  sh 7k3q9d ')).toBe('SH-7K3Q9D');
    expect(normaliseReference('SH7K3Q9D')).toBe('SH-7K3Q9D');
    expect(normaliseReference('sr_4m8t2x')).toBe('SR-4M8T2X');
    expect(normaliseReference('S R - 4 M 8 T 2 X')).toBe('SR-4M8T2X');
  });

  it('returns null for anything that cannot be a reference', () => {
    expect(normaliseReference('')).toBeNull();
    expect(normaliseReference('SH-7K3Q')).toBeNull();
    expect(normaliseReference('SH-7K3Q9D2')).toBeNull();
    expect(normaliseReference('AB-7K3Q9D')).toBeNull();
    // 0 and O are not in the alphabet, so the text is not guessed at.
    expect(normaliseReference('SH-7K3Q90')).toBeNull();
    expect(normaliseReference('Test Guest One')).toBeNull();
  });

  it('round-trips every generated reference', () => {
    for (let count = 0; count < 500; count += 1) {
      const reference = generateReference(count % 2 === 0 ? 'enquiry' : 'reservation');
      expect(normaliseReference(reference.toLowerCase().replace('-', ' '))).toBe(reference);
    }
  });
});

describe('withUniqueReference', () => {
  it('passes a fresh reference to the insert and returns its result', async () => {
    const { tx, savepoints } = fakeTransaction();
    const result = await withUniqueReference(tx, 'enquiry', async (reference) => ({ reference }));
    expect(isReference(result.reference, 'enquiry')).toBe(true);
    expect(savepoints()).toBe(1);
  });

  it('tries again with another reference when the first is taken', async () => {
    const { tx, savepoints } = fakeTransaction();
    const handed = ['SH-222222', 'SH-333333', 'SH-444444'];
    const tried: string[] = [];
    const result = await withUniqueReference(
      tx,
      'enquiry',
      async (reference) => {
        tried.push(reference);
        if (tried.length < 3) throw uniqueViolation('enquiries_reference_key');
        return reference;
      },
      { generate: () => handed[tried.length] ?? 'SH-555555' },
    );
    expect(result).toBe('SH-444444');
    expect(tried).toEqual(handed);
    // One savepoint per attempt: a failed INSERT must not poison the transaction.
    expect(savepoints()).toBe(3);
  });

  it('retries on the reservation constraint for reservations', async () => {
    const { tx } = fakeTransaction();
    let attempts = 0;
    const reference = await withUniqueReference(tx, 'reservation', async (candidate) => {
      attempts += 1;
      if (attempts === 1) throw uniqueViolation('reservations_reference_key');
      return candidate;
    });
    expect(attempts).toBe(2);
    expect(isReference(reference, 'reservation')).toBe(true);
  });

  it('gives up after the allowed attempts, keeping the cause', async () => {
    const { tx, savepoints } = fakeTransaction();
    const cause = uniqueViolation('enquiries_reference_key');
    const failure = withUniqueReference(
      tx,
      'enquiry',
      async () => {
        throw cause;
      },
      { maxAttempts: 3 },
    );
    await expect(failure).rejects.toThrow(
      'Could not find an unused enquiry reference in 3 attempts.',
    );
    await expect(failure).rejects.toMatchObject({ cause });
    expect(savepoints()).toBe(3);
  });

  it('tries six times by default', async () => {
    const { tx, savepoints } = fakeTransaction();
    await expect(
      withUniqueReference(tx, 'enquiry', async () => {
        throw uniqueViolation('enquiries_reference_key');
      }),
    ).rejects.toThrow('in 6 attempts');
    expect(savepoints()).toBe(6);
  });

  it('does not retry a unique violation on another constraint', async () => {
    const { tx, savepoints } = fakeTransaction();
    const other = uniqueViolation('reservations_channel_external_reference_key');
    await expect(
      withUniqueReference(tx, 'reservation', async () => {
        throw other;
      }),
    ).rejects.toBe(other);
    // The enquiry constraint is not the reservation's either.
    const wrongKind = uniqueViolation('enquiries_reference_key');
    await expect(
      withUniqueReference(tx, 'reservation', async () => {
        throw wrongKind;
      }),
    ).rejects.toBe(wrongKind);
    expect(savepoints()).toBe(2);
  });

  it('does not retry any other error', async () => {
    const { tx, savepoints } = fakeTransaction();
    const failure = new Error('connection lost');
    await expect(
      withUniqueReference(tx, 'enquiry', async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    const check = Object.assign(new Error('check'), { name: 'PostgresError', code: '23514' });
    await expect(
      withUniqueReference(tx, 'enquiry', async () => {
        throw check;
      }),
    ).rejects.toBe(check);
    expect(savepoints()).toBe(2);
  });
});
