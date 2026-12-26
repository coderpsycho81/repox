import { createContext, useContext } from 'react';
import { createTranslator, type Translator } from '@repox/i18n';

export const I18nContext = createContext<Translator>(createTranslator('en'));
export const useI18n = (): Translator => useContext(I18nContext);
