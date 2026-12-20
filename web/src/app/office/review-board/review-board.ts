import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Review } from '@agent-office/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { Reviewer } from '../reviewer/reviewer';

@Component({
  selector: 'app-review-board',
  imports: [TranslatePipe, Reviewer],
  templateUrl: './review-board.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewBoard {
  readonly reviews = input.required<Review[]>();
}
