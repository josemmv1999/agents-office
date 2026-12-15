import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { AgentState, PcStatus } from '@agent-office/shared';
import { BossOffice } from './office/boss-office/boss-office';
import { OfficeStore } from './office/office-store';
import { Room } from './office/room/room';

const STATES: readonly AgentState[] = ['working', 'blocked', 'done', 'failed', 'stopped'];

function toPcState(status: PcStatus): 'on' | 'off' | 'waking' | 'unknown' {
  switch (status) {
    case 'online':
      return 'on';
    case 'offline':
      return 'off';
    case 'waking':
      return 'waking';
    default:
      return 'unknown';
  }
}

@Component({
  selector: 'app-root',
  imports: [TranslatePipe, BossOffice, Room],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly #store = inject(OfficeStore);
  protected readonly floors = this.#store.floors;
  protected readonly selectedFloor = this.#store.selectedFloor;
  protected readonly stateCounts = this.#store.floorStateCounts;
  protected readonly states = STATES;
  protected readonly rooms = this.#store.floorRooms;
  protected readonly wakeButtonState = this.#store.wakeButtonState;
  protected readonly wakeLabel = this.#store.wakeLabel;
  protected readonly wakeNotice = this.#store.wakeNotice;
  protected readonly isDark = computed(() => {
    const status = this.#store.pcStatus();
    return status === 'offline' || status === 'waking';
  });
  protected readonly pcState = computed(() => toPcState(this.#store.pcStatus()));
  protected readonly pcLed = computed(() => (this.pcState() === 'unknown' ? 'off' : this.pcState()));

  protected selectFloor(floorId: string): void {
    this.#store.selectFloor(floorId);
  }

  protected wake(): void {
    this.#store.wakePc();
  }
}
