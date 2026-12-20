import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Review } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../i18n';
import { ReviewBoard } from './review-board';

function review(id: string, branch: string): Review {
  return {
    id,
    departmentId: 'room',
    branch,
    round: 1,
    maxRounds: 3,
    phase: 'checks',
    updatedAt: 20,
  };
}

describe('ReviewBoard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReviewBoard],
      providers: [provideTranslateService({ lang: 'es' })],
    });
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render(reviews: Review[]): Promise<ComponentFixture<ReviewBoard>> {
    const fixture = TestBed.createComponent(ReviewBoard);
    fixture.componentRef.setInput('reviews', reviews);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('draws one reviewer per review in the order they come and no empty line', async () => {
    const reviews = [
      review('room:first', 'feat/web/33-first'),
      review('room:second', 'fix/web/34-second'),
    ];
    const root: HTMLElement = (await render(reviews)).nativeElement;
    const branches = Array.from(root.querySelectorAll('app-reviewer .ao-review__branch'))
      .map((branch) => branch.textContent);
    expect(root.querySelectorAll('app-reviewer').length).toBe(2);
    expect(branches).toEqual(['feat/web/33-first', 'fix/web/34-second']);
    expect(root.textContent).not.toContain('sin revisiones');
  });

  it('shows the no reviews line and no reviewer when the board is empty', async () => {
    const root: HTMLElement = (await render([])).nativeElement;
    expect(root.querySelectorAll('app-reviewer').length).toBe(0);
    expect(root.textContent).toContain('sin revisiones');
  });
});
