import es from '../../public/i18n/es.json';
import en from '../../public/i18n/en.json';

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]
  );
}

describe('translations', () => {
  it('es.json and en.json define the same keys', () => {
    const esKeys = new Set(keys(es));
    const enKeys = new Set(keys(en));
    expect([...esKeys].filter(k => !enKeys.has(k))).withContext('missing in en.json').toEqual([]);
    expect([...enKeys].filter(k => !esKeys.has(k))).withContext('missing in es.json').toEqual([]);
  });

  it('has no empty translations', () => {
    const empty = (obj: object): string[] =>
      keys(obj).filter(k => k.split('.').reduce<any>((o, p) => o?.[p], obj) === '');
    expect(empty(es)).toEqual([]);
    expect(empty(en)).toEqual([]);
  });
});
