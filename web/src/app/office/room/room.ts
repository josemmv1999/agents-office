import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Agent, Department } from '@agent-office/shared';
import { Desk } from '../desk/desk';

@Component({
  selector: 'app-room',
  imports: [Desk],
  templateUrl: './room.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Room {
  readonly department = input.required<Department>();
  readonly agents = input.required<Agent[]>();
  readonly startIndex = input.required<number>();
}
