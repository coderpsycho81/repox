import { catalogues, createTranslator, LOCALES, matchLocale, msg, render, type MessageKey } from '@repox/i18n';
import { describe, expect, it } from 'vitest';

const slots = (text: string) => [...new Set([...text.matchAll(/\{(\w+)/g)].map((match) => match[1]))].sort();
const keys = Object.keys(catalogues.en) as MessageKey[];

describe('catalogues', () => {
  it.each(LOCALES)('%s covers every key with text', (locale) => {
    expect(Object.keys(catalogues[locale]).sort()).toEqual([...keys].sort());
    expect(keys.filter((key) => catalogues[locale][key].trim() === '')).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    expect(keys.filter((key) => slots(catalogues.en[key]).join() !== slots(catalogues.tr[key]).join())).toEqual([]);
  });

  it('leaves only names and shared terms untranslated', () => {
    const same = keys.filter((key) => catalogues.en[key] === catalogues.tr[key]);
    expect(same).toEqual(['term.import', 'layer.api', 'language.typescript', 'language.javascript', 'language.python', 'runtime.node', 'runtime.python', 'runtime.rust', 'runtime.go']);
  });
});

describe('rendering', () => {
  it('picks plural forms and formats numbers per language', () => {
    expect(render('en', msg('impact.affected', { count: 1 }))).toBe('1 affected file');
    expect(render('en', msg('impact.affected', { count: 1200 }))).toBe('1,200 affected files');
    expect(render('tr', msg('impact.affected', { count: 1200 }))).toBe('Etkilenen 1.200 dosya');
  });

  it('prefers a parameter written for the language', () => {
    const ref = msg('evidence.boundary', { target: 'a.ts', why: 'Reason.', why_tr: 'Gerekçe.' });
    expect(render('en', ref)).toContain('Reason.');
    expect(render('tr', ref)).toContain('Gerekçe.');
  });

  it('does not expand placeholders found inside values', () => {
    expect(createTranslator('en').t('evidence.imports', { target: '{target}$&' })).toBe('Imports {target}$&');
  });

  it('matches regional tags and falls back to English', () => {
    expect(matchLocale(['de-DE', 'tr-TR'])).toBe('tr');
    expect(matchLocale(['tr_TR.UTF-8'])).toBe('tr');
    expect(matchLocale(['ja'])).toBe('en');
  });
});
