import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Agent, Floor, OfficeSnapshot, Review } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { TRANSLATIONS } from './i18n';
import { POLL_INTERVAL_MS } from './office/office-store';

const floorA: Floor = {
  id: 'floor-a', name: 'OpoPlanner', style: 'office', departments: [{ id: 'room-a', name: 'Sala A', isGitRepo: true }],
};
const floorB: Floor = {
  id: 'floor-b', name: 'Agents Office', style: 'office',
  departments: [{ id: 'room-b', name: 'Sala B', isGitRepo: true }],
};
const agent: Agent = {
  id: 'agent-b', name: null, departmentId: 'room-b', engine: 'claude', state: 'blocked',
  waitingFor: 'permission prompt', startedAt: 10,
};
const workingAgent: Agent = {
  id: 'agent-a', name: null, departmentId: 'room-a', engine: 'claude', state: 'working',
  waitingFor: null, startedAt: 10,
};
const orderedSnapshot: OfficeSnapshot = {
  floors: [floorA, floorB], agents: [workingAgent, agent], reviews: [], updatedAt: 20,
};
const reviewA: Review = {
  id: 'room-a:feat/a', departmentId: 'room-a', branch: 'feat/a', round: 1, maxRounds: 3,
  phase: 'checks', updatedAt: 20,
};
const reviewB: Review = {
  id: 'room-b:fix/b', departmentId: 'room-b', branch: 'fix/b', round: 2, maxRounds: 3,
  phase: 'reviewing', updatedAt: 20,
};

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideTranslateService({ lang: 'es' }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.clearAllTimers();
    vi.useRealTimers();
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  function renderOnline(snapshot: OfficeSnapshot): ComponentFixture<App> {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush(snapshot);
    fixture.detectChanges();
    return fixture;
  }

  function renderOffline(): HTMLElement {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('creates the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('renders the translated title', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled: HTMLElement = fixture.nativeElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('agent-office');
  });

  it('draws one storey per floor in the order of building()', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const ids = Array.from(root.querySelectorAll('app-storey')).map((storey) => storey.id);
    expect(ids).toEqual(['storey-floor-b', 'storey-floor-a']);
  });

  it('shows each floor name on its own blackboard', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    expect(root.querySelector('#storey-floor-a .ao-whiteboard')?.textContent).toContain('OpoPlanner');
    expect(root.querySelector('#storey-floor-b .ao-whiteboard')?.textContent).toContain('Agents Office');
  });

  it('shows each floor own count on its own blackboard', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const floorA = root.querySelector('#storey-floor-a .ao-whiteboard')?.textContent;
    const floorB = root.querySelector('#storey-floor-b .ao-whiteboard')?.textContent;
    expect(floorA).toContain('1 trabajando');
    expect(floorA).not.toContain('te espera');
    expect(floorB).toContain('1 te espera');
    expect(floorB).not.toContain('trabajando');
  });

  it('keeps the elevator buttons in configuration order', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const labels = Array.from(root.querySelectorAll('header nav button')).map((button) =>
      button.textContent?.trim(),
    );
    expect(labels).toEqual(['OpoPlanner', 'Agents Office']);
  });

  it('has no elevator button lit before pressing one', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const buttons = Array.from(root.querySelectorAll('header nav button'));
    expect(buttons.some((button) => button.classList.contains('is-lit'))).toBe(false);
    expect(buttons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('lights the pressed button and scrolls to its storey', () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const fixture = renderOnline(orderedSnapshot);
    const root: HTMLElement = fixture.nativeElement;
    const buttons = root.querySelectorAll<HTMLButtonElement>('header nav button');
    buttons[1].click();
    fixture.detectChanges();
    expect(buttons[1].classList.contains('is-lit')).toBe(true);
    expect(buttons[0].classList.contains('is-lit')).toBe(false);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant' });
    expect(scrollIntoView.mock.contexts[0]).toBe(root.querySelector('#storey-floor-b'));
  });

  it('draws on each storey only the reviews of its floor', () => {
    const snapshot: OfficeSnapshot = {
      floors: [floorA, floorB], agents: [], reviews: [reviewA, reviewB], updatedAt: 20,
    };
    const root: HTMLElement = renderOnline(snapshot).nativeElement;
    const branchesOf = (id: string) =>
      Array.from(root.querySelectorAll(`#storey-${id} app-reviewer .ao-review__branch`))
        .map((branch) => branch.textContent);
    expect(branchesOf('floor-a')).toEqual(['feat/a']);
    expect(branchesOf('floor-b')).toEqual(['fix/b']);
  });

  it('draws the roof, the lobby and the street', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    expect(root.querySelector('.ao-building__roof app-building-roof svg')).not.toBeNull();
    expect(root.querySelector('.ao-lobby app-building-lobby svg')).not.toBeNull();
    expect(root.querySelector('.ao-building__street')).not.toBeNull();
  });

  it('draws the building at night when the PC is offline', () => {
    const root = renderOffline();
    const building = root.querySelector('.ao-building');
    expect(building?.classList.contains('ao-building--night')).toBe(true);
    expect(building?.classList.contains('ao-scene--night')).toBe(true);
    expect(root.querySelector('.ao-building__roof app-building-roof svg')).not.toBeNull();
    expect(root.querySelector('app-storey')).toBeNull();
    expect(root.querySelector('.ao-whiteboard')).toBeNull();
    expect(root.querySelector('header nav')).toBeNull();
  });

  it('shows one plaque with the name of each known floor in the dark', () => {
    const fixture = renderOnline(orderedSnapshot);
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const plaques = Array.from(root.querySelectorAll('.ao-plaque')).map((p) => p.textContent?.trim());
    expect(plaques).toEqual(['OpoPlanner', 'Agents Office']);
    expect(root.querySelectorAll('.ao-storey app-office-night').length).toBe(2);
    expect(root.querySelector('app-storey')).toBeNull();
  });

  it('draws three storeys without plaques before the first snapshot', () => {
    const root = renderOffline();
    expect(root.querySelectorAll('.ao-building__body .ao-storey').length).toBe(3);
    expect(root.querySelectorAll('.ao-storey app-office-night').length).toBe(3);
    expect(root.querySelectorAll('.ao-plaque').length).toBe(0);
  });

  it('draws the night lobby in the dark', () => {
    const root = renderOffline();
    const lobby = root.querySelector('.ao-lobby');
    const nightLobby = lobby?.querySelector('app-building-lobby svg');
    expect(nightLobby?.getAttribute('aria-label')).toBe('Portería a oscuras con el portero dormido');
    expect(root.querySelector('svg[aria-label="Portería con el portero despierto"]')).toBeNull();
    expect(lobby?.querySelector('.ao-paper--notice')).toBeNull();
  });

  it('puts the wake notice and button above the building, outside the lobby', () => {
    const root = renderOffline();
    const live = root.querySelector<HTMLElement>('.ao-live');
    const building = root.querySelector<HTMLElement>('.ao-building');
    const lobby = root.querySelector<HTMLElement>('.ao-lobby');
    expect(live).not.toBeNull();
    expect(building).not.toBeNull();
    expect(lobby).not.toBeNull();
    expect(live!.compareDocumentPosition(building!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(live?.getAttribute('aria-live')).toBe('polite');
    expect(lobby!.contains(live)).toBe(false);
    expect(lobby!.contains(building)).toBe(false);
    expect(live?.querySelector('.ao-paper--notice')?.textContent).toContain('El PC está dormido');
    expect(live?.querySelector('button')?.textContent?.trim()).toBe('Despertar el PC');
  });

  it('draws the day building with no night lobby when the PC is online', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const building = root.querySelector('.ao-building');
    expect(building?.classList.contains('ao-building--night')).toBe(false);
    expect(building?.classList.contains('ao-scene--night')).toBe(false);
    expect(root.querySelectorAll('app-storey').length).toBe(2);
    expect(root.querySelector('app-office-night')).toBeNull();
    expect(root.querySelectorAll('.ao-plaque').length).toBe(0);
    expect(root.querySelector('.ao-paper--notice')).toBeNull();
    const dayLobby = root.querySelector('app-building-lobby svg');
    expect(dayLobby?.getAttribute('aria-label')).toBe('Portería con el portero despierto');
    expect(root.querySelector('svg[aria-label="Portería a oscuras con el portero dormido"]')).toBeNull();
    expect(root.querySelector('.ao-live')?.childElementCount).toBe(0);
  });

  it('keeps an empty polite live region and no Wake button when the PC is online', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    const live = root.querySelector('.ao-live');
    expect(live?.getAttribute('aria-live')).toBe('polite');
    expect(live?.childElementCount).toBe(0);
    expect(root.textContent).not.toContain('Despertar el PC');
  });
});
