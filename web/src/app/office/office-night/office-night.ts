import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-office-night',
  imports: [TranslatePipe],
  templateUrl: './office-night.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OfficeNight {}
