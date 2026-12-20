import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-building-lobby',
  imports: [TranslatePipe],
  templateUrl: './building-lobby.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuildingLobby {}
