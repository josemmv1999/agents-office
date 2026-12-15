import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { AgentState } from '@agent-office/shared';
import { BossOffice } from './office/boss-office/boss-office';
import { OfficeStore } from './office/office-store';
import { Room } from './office/room/room';

const STATES: readonly AgentState[] = ['working', 'blocked', 'done', 'failed', 'stopped'];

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

  protected selectFloor(floorId: string): void {
    this.#store.selectFloor(floorId);
  }
}
