import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Review, ReviewPhase } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../i18n';
import { Reviewer } from './reviewer';

const review: Review = {
  id: 'room:branch',
  departmentId: 'room',
  branch: 'feat/web/31-deepseek-look',
  round: 2,
  maxRounds: 3,
  phase: 'reviewing',
  updatedAt: 20,
};

describe('Reviewer', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Reviewer],
      providers: [provideTranslateService({ lang: 'es' })],
    });
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render(reviewData: Review): Promise<ComponentFixture<Reviewer>> {
    const fixture = TestBed.createComponent(Reviewer);
    fixture.componentRef.setInput('review', reviewData);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('shows the whole long branch and the round', async () => {
    const branch = 'feat/web/33-a-very-long-branch-name-that-wraps';
    const root: HTMLElement = (await render({ ...review, branch })).nativeElement;
    expect(root.querySelector('.ao-review__branch')?.textContent).toBe(branch);
    expect(root.textContent).toContain('ronda 2 de 3');
  });

  it.each<ReviewPhase>(['checks', 'reviewing', 'fixing', 'approved', 'stopped'])(
    'shows the text of the %s phase',
    async (phase) => {
      const root: HTMLElement = (await render({ ...review, phase })).nativeElement;
      expect(root.textContent).toContain(TRANSLATIONS.es.review.phase[phase]);
    },
  );
});
