import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-boss-office',
  imports: [TranslatePipe],
  templateUrl: './boss-office.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BossOffice {}
