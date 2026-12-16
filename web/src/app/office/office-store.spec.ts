import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Agent, Floor, OfficeSnapshot } from '@agent-office/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OfficeStore,
  POLL_INTERVAL_MS,
  REQUEST_TIMEOUT_MS,
  WAKE_TIMEOUT_MS,
} from './office-store';
const floor: Floor = { id: 'floor', name: 'Floor', departments: [{ id: 'room', name: 'Room' }] };
const agent: Agent = {
  id: 'agent', name: 'agent', departmentId: 'room', engine: 'claude',
  state: 'working', waitingFor: null, startedAt: 10,
};
const snapshot: OfficeSnapshot = { floors: [floor], agents: [agent], reviews: [], updatedAt: 20 };
const secondFloor: Floor = { id: 'floor-2', name: 'Floor 2', departments: [] };
const twoFloors: OfficeSnapshot = { floors: [floor, secondFloor], agents: [agent], reviews: [], updatedAt: 20 };
const groupedFloor: Floor = {
  id: 'floor', name: 'Floor', departments: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
};
const otherFloor: Floor = { id: 'other', name: 'Other', departments: [{ id: 'c', name: 'C' }] };
const groupedAgents: Agent[] = [
  { ...agent, id: 'a1', name: 'a1', departmentId: 'a', state: 'working' },
  { ...agent, id: 'a2', name: 'a2', departmentId: 'a', state: 'blocked' },
  { ...agent, id: 'b1', name: 'b1', departmentId: 'b', state: 'done' },
  { ...agent, id: 'c1', name: 'c1', departmentId: 'c', state: 'failed' },
];
const groupedSnapshot: OfficeSnapshot = {
  floors: [groupedFloor, otherFloor], agents: groupedAgents, reviews: [], updatedAt: 20,
};
describe('OfficeStore', () => {
  let store: InstanceType<typeof OfficeStore>;
  let http: HttpTestingController;
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [OfficeStore, provideHttpClient(), provideHttpClientTesting()],
    });
    store = TestBed.inject(OfficeStore);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.clearAllTimers();
    vi.useRealTimers();
    http.verify();
  });
  function flushOnlinePoll(data: OfficeSnapshot = snapshot): void {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush(data);
  }
  it('starts with the initial state', () => {
    expect(store.floors()).toEqual([]);
    expect(store.agents()).toEqual([]);
    expect(store.selectedFloorId()).toBeNull();
    expect(store.pcStatus()).toBe('unknown');
    expect(store.updatedAt()).toBeNull();
    expect(store.isLoadingOffice()).toBe(false);
    expect(store.isWaking()).toBe(false);
    expect(store.error()).toBeNull();
  });
  it('polls status and office when the PC is online', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    expect(store.isLoadingOffice()).toBe(true);
    http.expectOne('/api/office').flush(snapshot);
    expect(store.pcStatus()).toBe('online');
    expect(store.floors()).toEqual([floor]);
    expect(store.agents()).toEqual([agent]);
    expect(store.updatedAt()).toBe(20);
    expect(store.isLoadingOffice()).toBe(false);
    expect(store.error()).toBeNull();
  });
  it('polls status again after the interval', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.pcStatus()).toBe('offline');
  });
  it('does not request office when the PC is offline', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    http.expectNone('/api/office');
    expect(store.pcStatus()).toBe('offline');
    expect(store.error()).toBeNull();
  });
  it('sets a loading error when the office request fails', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush('error', { status: 503, statusText: 'Service Unavailable' });
    expect(store.error()).toBe('loading');
    expect(store.isLoadingOffice()).toBe(false);
  });
  it('sets a loading error when the status request fails', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush('error', { status: 0, statusText: 'Unknown Error' });
    expect(store.error()).toBe('loading');
    expect(store.isLoadingOffice()).toBe(false);
    expect(store.pcStatus()).toBe('unknown');
  });
  it('polls status again after a failed request', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush('error', { status: 503, statusText: 'Service Unavailable' });
    expect(store.error()).toBe('loading');
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.pcStatus()).toBe('offline');
  });
  it('sets a loading error when the poll times out', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office');
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS);
    expect(store.error()).toBe('loading');
    expect(store.isLoadingOffice()).toBe(false);
  });
  it('selects a floor', () => {
    flushOnlinePoll(twoFloors);
    store.selectFloor(secondFloor.id);
    expect(store.selectedFloor()).toEqual(secondFloor);
  });
  it('falls back to the first floor when the selected one disappears', () => {
    flushOnlinePoll(twoFloors);
    store.selectFloor(secondFloor.id);
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush(snapshot);
    expect(store.selectedFloor()).toEqual(floor);
  });
  it('computes the selected floor', () => {
    flushOnlinePoll();
    expect(store.selectedFloor()).toEqual(floor);
  });
  it('groups agents by room', () => {
    flushOnlinePoll(groupedSnapshot);
    expect(store.agentsByRoom()).toEqual({
      a: groupedAgents.slice(0, 2), b: [groupedAgents[2]], c: [groupedAgents[3]],
    });
  });
  it('groups floor rooms with consecutive start indexes', () => {
    flushOnlinePoll(groupedSnapshot);
    expect(store.floorRooms()).toEqual([
      { department: groupedFloor.departments[0], agents: groupedAgents.slice(0, 2), startIndex: 0 },
      { department: groupedFloor.departments[1], agents: [groupedAgents[2]], startIndex: 2 },
    ]);
  });
  it('counts agents by state for the selected floor', () => {
    flushOnlinePoll(groupedSnapshot);
    expect(store.floorStateCounts()).toEqual({
      working: 1,
      blocked: 1,
      done: 1,
      failed: 0,
      stopped: 0,
    });
  });
  it('wakes the PC and sets pcStatus to waking', () => {
    store.wakePc();
    const request = http.expectOne('/api/pc/wake');
    expect(request.request.method).toBe('POST');
    expect(store.isWaking()).toBe(true);
    request.flush({ status: 'waking' });
    expect(store.pcStatus()).toBe('waking');
    expect(store.isWaking()).toBe(false);
    expect(store.error()).toBeNull();
  });
  it('sets a waking error and keeps pcStatus when wake fails', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    expect(store.error()).toBe('waking');
    expect(store.isWaking()).toBe(false);
    expect(store.pcStatus()).toBe('unknown');
  });
  it('sets a waking error when wake fails after a loading error', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush('error', { status: 0, statusText: 'Unknown Error' });
    expect(store.error()).toBe('loading');
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    expect(store.error()).toBe('waking');
    expect(store.isWaking()).toBe(false);
    expect(store.pcStatus()).toBe('unknown');
  });
  it('sets a waking error when wake times out', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    store.wakePc();
    http.expectOne('/api/pc/wake');
    vi.advanceTimersByTime(WAKE_TIMEOUT_MS);
    expect(store.error()).toBe('waking');
    expect(store.isWaking()).toBe(false);
    expect(store.pcStatus()).toBe('offline');
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
  });
  it('clears a waking error when a poll finds the PC online', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    expect(store.error()).toBe('waking');
    flushOnlinePoll();
    expect(store.error()).toBeNull();
  });
  it('reports a loading error after clearing a waking error on an online poll', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    expect(store.error()).toBeNull();
    http.expectOne('/api/office').flush('error', { status: 503, statusText: 'Service Unavailable' });
    expect(store.error()).toBe('loading');
  });
  it('keeps a waking error when the PC is still offline', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.error()).toBe('waking');
  });
  it('has the wake button normal when the PC is offline', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.pcStatus()).toBe('offline');
    expect(store.wakeButtonState()).toBe('normal');
  });
  it('has the wake button loading while a wake is in progress', () => {
    store.wakePc();
    expect(store.isWaking()).toBe(true);
    expect(store.wakeButtonState()).toBe('loading');
    http.expectOne('/api/pc/wake').flush({ status: 'waking' });
  });
  it('has the wake button disabled while the PC is waking', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ status: 'waking' });
    expect(store.pcStatus()).toBe('waking');
    expect(store.isWaking()).toBe(false);
    expect(store.wakeButtonState()).toBe('disabled');
  });
  it('uses the wake label when the PC is offline', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.wakeLabel()).toBe('office.dark.wake');
  });
  it('uses the waking label while the PC is waking', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ status: 'waking' });
    expect(store.wakeLabel()).toBe('office.dark.wakingButton');
  });
  it('sets the sleeping notice when the PC is offline', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.wakeNotice()).toBe('sleeping');
  });
  it('sets the waking notice while the PC is waking', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ status: 'waking' });
    expect(store.wakeNotice()).toBe('waking');
  });
  it('sets the error notice when wake fails', () => {
    store.wakePc();
    http.expectOne('/api/pc/wake').flush({ error: 'wake' }, { status: 502, statusText: 'Bad Gateway' });
    expect(store.wakeNotice()).toBe('error');
  });
});
