import { describe, expect, it } from 'vitest';
import { formDataToObject, formEntries, formValuesForRefill } from '@/lib/admin/form-data';

function form(entries: Array<[string, string | Blob]>): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

describe('formDataToObject', () => {
  it('gives a string for a single field and an array for a repeated one', () => {
    const object = formDataToObject(
      form([
        ['name', 'Asha'],
        ['unitIds', 'a'],
        ['unitIds', 'b'],
        ['unitIds', 'c'],
      ]),
    );
    expect(object).toEqual({ name: 'Asha', unitIds: ['a', 'b', 'c'] });
  });

  it('nests dotted names, so a Zod path is the name of the field', () => {
    const object = formDataToObject(
      form([
        ['guest.fullName', 'Asha Rao'],
        ['guest.phone', '98765 43210'],
        ['checkIn', '2027-02-12'],
      ]),
    );
    expect(object).toEqual({
      guest: { fullName: 'Asha Rao', phone: '98765 43210' },
      checkIn: '2027-02-12',
    });
  });

  it('leaves out files, empty names and the fields React adds for Server Actions', () => {
    const object = formDataToObject(
      form([
        ['$ACTION_ID_abc', ''],
        ['$ACTION_REF_1', ''],
        ['$ACTION_1:0', '{"id":"x"}'],
        ['upload', new Blob(['x'])],
        ['', 'nameless'],
        ['kept', 'yes'],
      ]),
    );
    expect(object).toEqual({ kept: 'yes' });
  });

  it('cannot be used to reach into an object prototype', () => {
    const object = formDataToObject(
      form([
        ['__proto__.polluted', 'yes'],
        ['constructor.prototype.polluted', 'yes'],
        ['a.__proto__.polluted', 'yes'],
        ['prototype', 'x'],
        ['safe', '1'],
      ]),
    );
    expect(object).toEqual({ safe: '1' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(object)).toBeNull();
  });

  it('keeps the first meaning when a name is posted both as a value and as a group', () => {
    expect(
      formDataToObject(
        form([
          ['guest', 'plain'],
          ['guest.phone', '1'],
        ]),
      ),
    ).toEqual({ guest: 'plain' });
    expect(
      formDataToObject(
        form([
          ['guest.phone', '1'],
          ['guest', 'plain'],
        ]),
      ),
    ).toEqual({ guest: { phone: '1' } });
  });

  it('stops reading a form with an absurd number of fields', () => {
    const many = form(Array.from({ length: 1000 }, (_, index) => [`f${index}`, 'x']));
    expect(formEntries(many)).toHaveLength(400);
  });
});

describe('formValuesForRefill', () => {
  it('keeps what was typed, flat, with repeated fields as lists', () => {
    const values = formValuesForRefill(
      form([
        ['guest.fullName', 'Asha'],
        ['unitIds', 'a'],
        ['unitIds', 'b'],
        ['notes', ''],
      ]),
    );
    expect(values).toEqual({ 'guest.fullName': 'Asha', unitIds: ['a', 'b'], notes: '' });
  });

  it('never keeps a password, whatever the field is called, nor a field named as sensitive', () => {
    const values = formValuesForRefill(
      form([
        ['password', 'one'],
        ['currentPassword', 'two'],
        ['new_password', 'three'],
        ['repeatPassword', 'four'],
        ['passphrase', 'five'],
        ['apiToken', 'six'],
        ['clientSecret', 'seven'],
        ['pin', 'eight'],
        ['email', 'a@example.com'],
      ]),
      ['pin'],
    );
    expect(values).toEqual({ email: 'a@example.com' });
  });

  it('cuts very long text rather than sending it all back', () => {
    const values = formValuesForRefill(form([['notes', 'x'.repeat(20_000)]]));
    expect((values.notes as string).length).toBe(6000);
  });
});
