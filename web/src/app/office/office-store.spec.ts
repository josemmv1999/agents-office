import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Agent, AgentState, Floor, OfficeSnapshot, Review } from '@agent-office/shared';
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
const activityFloorA: Floor = { id: 'floor-a', name: 'A', departments: [{ id: 'room-a', name: 'A' }] };
const activityFloorB: Floor = { id: 'floor-b', name: 'B', departments: [{ id: 'room-b', name: 'B' }] };
function agentIn(departmentId: string, state: AgentState, id = departmentId): Agent {
  return {
    id, name: id, departmentId, engine: 'claude', state, waitingFor: null, startedAt: 10,
  };
}
function reviewIn(departmentId: string, id = departmentId): Review {
  return {
    id,
    departmentId,
    branch: 'feat/web/31-deepseek-look',
    round: 1,
    maxRounds: 3,
    phase: 'reviewing',
    updatedAt: 20,
  };
}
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
    expect(store.reviews()).toEqual([]);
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
  it('lists the floor names for the dark storeys in configuration order', () => {
    flushOnlinePoll({
      floors: [secondFloor, floor], agents: [], reviews: [], updatedAt: 20,
    });
    expect(store.darkStoreys()).toEqual(['Floor 2', 'Floor']);
  });
  it('gives three empty dark storeys when there are no floors', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.darkStoreys()).toEqual(['', '', '']);
  });
  it('marks a floor as blocked when one of its agents is blocked', () => {
    flushOnlinePoll({
      floors: [activityFloorA],
      agents: [agentIn('room-a', 'working', 'a-working'), agentIn('room-a', 'blocked', 'a-blocked')],
      reviews: [],
      updatedAt: 20,
    });
    expect(store.building()[0].activity).toBe('blocked');
  });
  it('marks a floor as working when one of its agents is working and none is blocked', () => {
    flushOnlinePoll({
      floors: [activityFloorA], agents: [agentIn('room-a', 'working')], reviews: [], updatedAt: 20,
    });
    expect(store.building()[0].activity).toBe('working');
  });
  it('marks a floor as today when its agents are done, failed or stopped', () => {
    flushOnlinePoll({
      floors: [activityFloorA],
      agents: [
        agentIn('room-a', 'done', 'a-done'),
        agentIn('room-a', 'failed', 'a-failed'),
        agentIn('room-a', 'stopped', 'a-stopped'),
      ],
      reviews: [],
      updatedAt: 20,
    });
    expect(store.building()[0].activity).toBe('today');
  });
  it('marks a floor as empty when it has no agents', () => {
    flushOnlinePoll({ floors: [activityFloorA], agents: [], reviews: [], updatedAt: 20 });
    expect(store.building()[0].activity).toBe('empty');
  });
  it('puts a blocked floor above a working floor that comes earlier in the configuration', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [agentIn('room-a', 'working'), agentIn('room-b', 'blocked')],
      reviews: [],
      updatedAt: 20,
    });
    expect(store.building().map((item) => item.floor.id)).toEqual(['floor-b', 'floor-a']);
  });
  it('keeps the configuration order between floors with the same activity', () => {
    flushOnlinePoll({
      floors: [activityFloorB, activityFloorA],
      agents: [agentIn('room-a', 'working'), agentIn('room-b', 'working')],
      reviews: [],
      updatedAt: 20,
    });
    expect(store.building().map((item) => item.floor.id)).toEqual(['floor-b', 'floor-a']);
  });
  it('moves a floor up after a poll where one of its agents becomes blocked', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [agentIn('room-a', 'working'), agentIn('room-b', 'working')],
      reviews: [],
      updatedAt: 20,
    });
    expect(store.building().map((item) => item.floor.id)).toEqual(['floor-a', 'floor-b']);
    vi.advanceTimersByTime(POLL_INTERVAL_MS);
    http.expectOne('/api/pc/status').flush({ status: 'online' });
    http.expectOne('/api/office').flush({
      floors: [activityFloorA, activityFloorB],
      agents: [agentIn('room-a', 'working'), agentIn('room-b', 'blocked')],
      reviews: [],
      updatedAt: 30,
    });
    expect(store.building().map((item) => item.floor.id)).toEqual(['floor-b', 'floor-a']);
  });
  it('counts only the agents of each floor', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [
        agentIn('room-a', 'done', 'a-done'),
        agentIn('room-a', 'failed', 'a-failed'),
        agentIn('room-b', 'done', 'b-done'),
        agentIn('orphan', 'working', 'orphan-agent'),
      ],
      reviews: [],
      updatedAt: 20,
    });
    const [first, second] = store.building();
    expect(first.floor.id).toBe('floor-a');
    expect(first.counts).toEqual({ working: 0, blocked: 0, done: 1, failed: 1, stopped: 0 });
    expect(second.counts).toEqual({ working: 0, blocked: 0, done: 1, failed: 0, stopped: 0 });
  });
  it('groups the rooms of each floor with consecutive start indexes', () => {
    flushOnlinePoll(groupedSnapshot);
    const floorItem = store.building().find((item) => item.floor.id === groupedFloor.id);
    expect(floorItem?.rooms).toEqual([
      { department: groupedFloor.departments[0], agents: groupedAgents.slice(0, 2), startIndex: 0 },
      { department: groupedFloor.departments[1], agents: [groupedAgents[2]], startIndex: 2 },
    ]);
  });
  it('restarts startIndex at 0 on the second floor', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [
        agentIn('room-a', 'done', 'a-1'),
        agentIn('room-a', 'done', 'a-2'),
        agentIn('room-b', 'done', 'b-1'),
      ],
      reviews: [],
      updatedAt: 20,
    });
    const building = store.building();
    expect(building[0].rooms[0].startIndex).toBe(0);
    expect(building[1].rooms[0].startIndex).toBe(0);
  });
  it('takes the reviews of the snapshot', () => {
    const reviews = [reviewIn('room', 'review-1'), reviewIn('room', 'review-2')];
    flushOnlinePoll({ floors: [floor], agents: [agent], reviews, updatedAt: 20 });
    expect(store.reviews()).toEqual(reviews);
  });
  it('carries only its own reviews on each floor', () => {
    const reviewA = reviewIn('room-a', 'review-a');
    const reviewB = reviewIn('room-b', 'review-b');
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [],
      reviews: [reviewA, reviewB],
      updatedAt: 20,
    });
    const floorA = store.building().find((item) => item.floor.id === activityFloorA.id);
    const floorB = store.building().find((item) => item.floor.id === activityFloorB.id);
    expect(floorA?.reviews).toEqual([reviewA]);
    expect(floorB?.reviews).toEqual([reviewB]);
  });
  it('has an empty review list on a floor without reviews', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [],
      reviews: [reviewIn('room-a')],
      updatedAt: 20,
    });
    const floorB = store.building().find((item) => item.floor.id === activityFloorB.id);
    expect(floorB?.reviews).toEqual([]);
  });
  it('leaves a review of an unknown department on no floor', () => {
    flushOnlinePoll({
      floors: [activityFloorA, activityFloorB],
      agents: [],
      reviews: [reviewIn('orphan')],
      updatedAt: 20,
    });
    expect(store.building().every((item) => item.reviews.length === 0)).toBe(true);
  });
  it('keeps a floor without agents empty when it has a review', () => {
    flushOnlinePoll({
      floors: [activityFloorA],
      agents: [],
      reviews: [reviewIn('room-a')],
      updatedAt: 20,
    });
    expect(store.building()[0].activity).toBe('empty');
  });
  it('has an empty building after an offline poll before the first snapshot', () => {
    vi.advanceTimersByTime(0);
    http.expectOne('/api/pc/status').flush({ status: 'offline' });
    expect(store.pcStatus()).toBe('offline');
    expect(store.building()).toEqual([]);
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
