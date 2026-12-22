import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Floor } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../i18n';
import type { BuildingFloor } from '../office-store';
import { Storey } from './storey';

const floor: Floor = {
  id: 'floor', name: 'Floor', style: 'office', departments: [{ id: 'room', name: 'Room', isGitRepo: true }],
};
const storey: BuildingFloor = {
  floor,
  activity: 'empty',
  counts: { working: 0, blocked: 0, done: 0, failed: 0, stopped: 0 },
  rooms: [{ department: floor.departments[0], agents: [], startIndex: 0 }],
  reviews: [],
};

describe('Storey', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Storey],
      providers: [provideTranslateService({ lang: 'es' })],
    });
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render(storeyData: BuildingFloor): Promise<ComponentFixture<Storey>> {
    const fixture = TestBed.createComponent(Storey);
    fixture.componentRef.setInput('storey', storeyData);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('puts the review board between the landing and the boss office', async () => {
    const root: HTMLElement = (await render(storey)).nativeElement;
    const landing = root.querySelector('.ao-storey__landing');
    const board = root.querySelector('.ao-storey__reviews');
    const boss = root.querySelector('app-boss-office');
    if (!landing || !board || !boss) {
      throw new Error('missing landing, review board or boss office');
    }
    expect(landing.compareDocumentPosition(board)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(board.compareDocumentPosition(boss)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('sets the style class of the floor on the storey root', async () => {
    const forge: BuildingFloor = { ...storey, floor: { ...floor, style: 'forge' } };
    const root: HTMLElement = (await render(forge)).nativeElement;
    expect(root.querySelector('.ao-style--forge')).not.toBeNull();
  });

  it('falls back to the office style when the floor has no style', async () => {
    const legacyFloor = { ...floor, style: undefined } as unknown as Floor;
    const root: HTMLElement = (await render({ ...storey, floor: legacyFloor })).nativeElement;
    expect(root.querySelector('.ao-style--office')).not.toBeNull();
  });

  it('keeps the ao-storey class together with the style class', async () => {
    const forge: BuildingFloor = { ...storey, floor: { ...floor, style: 'forge' } };
    const root: HTMLElement = (await render(forge)).nativeElement;
    const element = root.querySelector<HTMLElement>('.ao-storey');
    expect(element?.classList.contains('ao-style--forge')).toBe(true);
  });
});
