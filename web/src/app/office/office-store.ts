import { computed, inject, linkedSignal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type {
  Agent, AgentState, Department, Floor, OfficeSnapshot, PcStatus, PcStatusResponse, Review,
} from '@agent-office/shared';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { exhaustMap, of, pipe, switchMap, tap, timer, timeout } from 'rxjs';
export const POLL_INTERVAL_MS = 3000;
export const REQUEST_TIMEOUT_MS = 20_000;
export const WAKE_TIMEOUT_MS = 10_000;
export type FloorActivity = 'blocked' | 'working' | 'today' | 'empty';
export interface BuildingFloor {
  floor: Floor;
  activity: FloorActivity;
  counts: Record<AgentState, number>;
  rooms: { department: Department; agents: Agent[]; startIndex: number }[];
  reviews: Review[];
}
export const FLOOR_ACTIVITIES: readonly FloorActivity[] = ['blocked', 'working', 'today', 'empty'];
export function floorActivity(agents: readonly Agent[]): FloorActivity {
  if (agents.some((agent) => agent.state === 'blocked')) {
    return 'blocked';
  }
  if (agents.some((agent) => agent.state === 'working')) {
    return 'working';
  }
  if (agents.length > 0) {
    return 'today';
  }
  return 'empty';
}
type OfficeError = 'loading' | 'waking' | null;
type FloorSource = { floors: Floor[]; selectedFloorId: string | null };
interface OfficeState {
  floors: Floor[];
  agents: Agent[];
  reviews: Review[];
  selectedFloorId: string | null;
  pcStatus: PcStatus;
  updatedAt: number | null;
  isLoadingOffice: boolean;
  isWaking: boolean;
  error: OfficeError;
}
function clearLoading(error: OfficeError): OfficeError {
  return error === 'loading' ? null : error;
}
function clearWaking(error: OfficeError): OfficeError {
  return error === 'waking' ? null : error;
}
function pollingError(error: OfficeError): OfficeError {
  return error === 'waking' ? 'waking' : 'loading';
}
function keepLoading(error: OfficeError): OfficeError {
  return error === 'loading' ? 'loading' : null;
}
const initialState: OfficeState = {
  floors: [],
  agents: [],
  reviews: [],
  selectedFloorId: null,
  pcStatus: 'unknown',
  updatedAt: null,
  isLoadingOffice: false,
  isWaking: false,
  error: null,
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
    const building = computed<BuildingFloor[]>(() => {
      const byRoom = agentsByRoom();
      return store
        .floors()
        .map((floor) => {
          let index = 0;
          const rooms = floor.departments.map((department) => {
            const agents = byRoom[department.id] ?? [];
            const startIndex = index;
            index += agents.length;
            return { department, agents, startIndex };
          });
          const agents = rooms.flatMap((room) => room.agents);
          const counts = agents.reduce<Record<AgentState, number>>(
            (result, agent) => ({ ...result, [agent.state]: result[agent.state] + 1 }),
            { working: 0, blocked: 0, done: 0, failed: 0, stopped: 0 },
          );
          const roomIds = new Set(floor.departments.map((department) => department.id));
          const reviews = store.reviews().filter((review) => roomIds.has(review.departmentId));
          return { floor, activity: floorActivity(agents), counts, rooms, reviews };
        })
        .sort(
          (a, b) => FLOOR_ACTIVITIES.indexOf(a.activity) - FLOOR_ACTIVITIES.indexOf(b.activity),
        );
    });
    const darkStoreys = computed(() => {
      const floors = store.floors();
      return floors.length === 0 ? ['', '', ''] : floors.map((floor) => floor.name);
    });
    const wakeButtonState = computed<'normal' | 'loading' | 'disabled'>(() => {
      if (store.isWaking()) {
        return 'loading';
      }
      return store.pcStatus() === 'waking' ? 'disabled' : 'normal';
    });
    const wakeLabel = computed(() =>
      store.pcStatus() === 'waking' ? 'office.dark.wakingButton' : 'office.dark.wake',
    );
    const wakeNotice = computed<'sleeping' | 'waking' | 'error'>(() => {
      if (store.error() === 'waking') {
        return 'error';
      }
      return store.pcStatus() === 'waking' ? 'waking' : 'sleeping';
    });
    return {
      selectedFloor, agentsByRoom, floorStateCounts, floorRooms, building, darkStoreys,
      wakeButtonState, wakeLabel, wakeNotice,
    };
  }),
  withMethods((store, http = inject(HttpClient)) => ({
    pollOffice: rxMethod<void>(
      pipe(
        switchMap(() =>
          timer(0, POLL_INTERVAL_MS).pipe(
            exhaustMap(() =>
              http.get<PcStatusResponse>('/api/pc/status').pipe(
                tap(({ status }) =>
                  patchState(store, {
                    pcStatus: status,
                    isLoadingOffice: status === 'online',
                    error: status === 'online' ? clearWaking(store.error()) : store.error(),
                  }),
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
                        floors: snapshot.floors, agents: snapshot.agents, reviews: snapshot.reviews,
                        updatedAt: snapshot.updatedAt,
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
