import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { AgentState } from '@agent-office/shared';
import { TranslatePipe } from '@ngx-translate/core';
import type { BuildingFloor } from '../office-store';
import { BossOffice } from '../boss-office/boss-office';
import { BuildingElevator } from '../building-elevator/building-elevator';
import { ReviewBoard } from '../review-board/review-board';
import { Room } from '../room/room';

const STATES: readonly AgentState[] = ['working', 'blocked', 'done', 'failed', 'stopped'];

@Component({
  selector: 'app-storey',
  imports: [TranslatePipe, BossOffice, BuildingElevator, ReviewBoard, Room],
  templateUrl: './storey.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[id]': "'storey-' + storey().floor.id" },
})
export class Storey {
  readonly storey = input.required<BuildingFloor>();
  protected readonly style = computed(() => this.storey().floor.style ?? 'office');
  protected readonly states = STATES;
}
