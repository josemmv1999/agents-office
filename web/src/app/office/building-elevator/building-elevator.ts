import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-building-elevator',
  templateUrl: './building-elevator.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuildingElevator {}
