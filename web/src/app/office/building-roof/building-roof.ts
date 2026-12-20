import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-building-roof',
  imports: [TranslatePipe],
  templateUrl: './building-roof.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuildingRoof {}
