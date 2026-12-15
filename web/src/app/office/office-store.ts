import { computed, inject, linkedSignal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Agent, AgentState, Floor, OfficeSnapshot, PcStatus, PcStatusResponse } from '@agent-office/shared';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { exhaustMap, of, pipe, switchMap, tap, timer, timeout } from 'rxjs';
export const POLL_INTERVAL_MS = 3000;
export const REQUEST_TIMEOUT_MS = 20_000;
export const WAKE_TIMEOUT_MS = 10_000;
type OfficeError = 'loading' | 'waking' | null;
type FloorSource = { floors: Floor[]; selectedFloorId: string | null };
interface OfficeState {
  floors: Floor[]; agents: Agent[];
  selectedFloorId: string | null; pcStatus: PcStatus;
  updatedAt: number | null; isLoadingOffice: boolean;
  isWaking: boolean; error: OfficeError;
}
function clearLoading(error: OfficeError): OfficeError { return error === 'loading' ? null : error; }
function pollingError(error: OfficeError): OfficeError { return error === 'waking' ? 'waking' : 'loading'; }
function keepLoading(error: OfficeError): OfficeError { return error === 'loading' ? 'loading' : null; }
const initialState: OfficeState = {
  floors: [], agents: [],
  selectedFloorId: null, pcStatus: 'unknown',
  updatedAt: null, isLoadingOffice: false,
  isWaking: false, error: null,
};

export const OfficeStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => {
    const selectedFloor = linkedSignal<FloorSource, Floor | null>({
      source: () => ({ floors: store.floors(), selectedFloorId: store.selectedFloorId() }),
      computation: ({ floors, selectedFloorId }) =>
        floors.find((floor) => floor.id === selectedFloorId) ?? floors[0] ?? null,
    });
    const agentsByRoom = computed(() =>
      store.agents().reduce<Record<string, Agent[]>>((rooms, agent) => {
        const roomAgents = rooms[agent.departmentId] ?? [];
        return { ...rooms, [agent.departmentId]: [...roomAgents, agent] };
      }, {}),
    );
    const floorStateCounts = computed(() => {
      const roomIds = new Set(selectedFloor()?.departments.map((room) => room.id) ?? []);
      return store
        .agents()
        .filter((agent) => roomIds.has(agent.departmentId))
        .reduce<Record<AgentState, number>>(
          (counts, agent) => ({ ...counts, [agent.state]: counts[agent.state] + 1 }),
          { working: 0, blocked: 0, done: 0, failed: 0, stopped: 0 },
        );
    });
    const floorRooms = computed(() => {
      const byRoom = agentsByRoom();
      let index = 0;
      return (selectedFloor()?.departments ?? []).map((department) => {
        const agents = byRoom[department.id] ?? [];
        const startIndex = index;
        index += agents.length;
        return { department, agents, startIndex };
      });
    });
    return { selectedFloor, agentsByRoom, floorStateCounts, floorRooms };
  }),
  withMethods((store, http = inject(HttpClient)) => ({
    pollOffice: rxMethod<void>(
      pipe(
        switchMap(() =>
          timer(0, POLL_INTERVAL_MS).pipe(
            exhaustMap(() =>
              http.get<PcStatusResponse>('/api/pc/status').pipe(
                tap(({ status }) =>
                  patchState(store, { pcStatus: status, isLoadingOffice: status === 'online' }),
                ),
                switchMap(({ status }) =>
                  status === 'online' ? http.get<OfficeSnapshot>('/api/office') : of(null),
                ),
                timeout(REQUEST_TIMEOUT_MS),
                tapResponse({
                  next: (snapshot) => {
                    patchState(store, { isLoadingOffice: false, error: clearLoading(store.error()) });
                    if (snapshot !== null) {
                      patchState(store, {
                        floors: snapshot.floors, agents: snapshot.agents, updatedAt: snapshot.updatedAt,
                      });
                    }
                  },
                  error: () =>
                    patchState(store, {
                      isLoadingOffice: false,
                      error: pollingError(store.error()),
                    }),
                }),
              ),
            ),
          ),
        ),
      ),
    ),
    selectFloor(floorId: string): void {
      patchState(store, { selectedFloorId: floorId });
    },
    wakePc: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { isWaking: true, error: keepLoading(store.error()) })),
        switchMap(() =>
          http.post<PcStatusResponse>('/api/pc/wake', null).pipe(
            timeout(WAKE_TIMEOUT_MS),
            tapResponse({
              next: () =>
                patchState(store, {
                  pcStatus: 'waking', isWaking: false, error: keepLoading(store.error()),
                }),
              error: () => patchState(store, { isWaking: false, error: 'waking' }),
            }),
          ),
        ),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      store.pollOffice();
    },
  }),
);
