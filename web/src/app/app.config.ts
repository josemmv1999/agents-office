import { ApplicationConfig, inject, provideAppInitializer } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { TRANSLATIONS } from './i18n';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideTranslateService({ lang: 'es', fallbackLang: 'es' }),
    provideAppInitializer(() => {
      const translate = inject(TranslateService);
      translate.setTranslation('es', TRANSLATIONS.es);
      translate.use('es');
    }),
  ],
};
