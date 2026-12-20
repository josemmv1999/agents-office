import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Agent, Floor, OfficeSnapshot } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';
import { TRANSLATIONS } from './i18n';

const floorA: Floor = {
  id: 'floor-a', name: 'OpoPlanner', departments: [{ id: 'room-a', name: 'Sala A' }],
};
const floorB: Floor = {
  id: 'floor-b', name: 'Agents Office', departments: [{ id: 'room-b', name: 'Sala B' }],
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

  it('draws the roof, the lobby and the street', () => {
    const root: HTMLElement = renderOnline(orderedSnapshot).nativeElement;
    expect(root.querySelector('.ao-building__roof app-building-roof svg')).not.toBeNull();
    expect(root.querySelector('.ao-lobby app-building-lobby svg')).not.toBeNull();
    expect(root.querySelector('.ao-building__street')).not.toBeNull();
  });

  it('shows the dark office and no building when the PC is offline', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.ao-building')).toBeNull();
    expect(root.querySelector('.ao-night')).not.toBeNull();
    expect(root.querySelector('.ao-paper--notice')).not.toBeNull();
  });
});
