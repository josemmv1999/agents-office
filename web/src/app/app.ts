import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { PcStatus } from '@agent-office/shared';
import { BuildingLobby } from './office/building-lobby/building-lobby';
import { BuildingRoof } from './office/building-roof/building-roof';
import { OfficeNight } from './office/office-night/office-night';
import { OfficeStore } from './office/office-store';
import { Storey } from './office/storey/storey';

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
  imports: [TranslatePipe, BuildingRoof, Storey, BuildingLobby, OfficeNight],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly #store = inject(OfficeStore);
  readonly #document = inject(DOCUMENT);
  protected readonly floors = this.#store.floors;
  protected readonly building = this.#store.building;
  protected readonly darkStoreys = this.#store.darkStoreys;
  protected readonly selectedFloorId = this.#store.selectedFloorId;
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
    this.#document.getElementById(`storey-${floorId}`)?.scrollIntoView({ behavior: 'instant' });
  }

  protected wake(): void {
    this.#store.wakePc();
  }
}
