import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Review } from '@agent-office/shared';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-reviewer',
  imports: [TranslatePipe],
  templateUrl: './reviewer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Reviewer {
  readonly review = input.required<Review>();
}
