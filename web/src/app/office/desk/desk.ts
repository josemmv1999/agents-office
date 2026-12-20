import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { Agent } from '@agent-office/shared';

const PLATE_MAX_LENGTH = 10;

export function truncatePlateName(fullName: string): string {
  if (fullName.length <= PLATE_MAX_LENGTH) {
    return fullName;
  }
  return `${fullName.slice(0, PLATE_MAX_LENGTH - 1)}…`;
}

const LOOKS = [
  { hair: '#4A3A2A', skin: '#E8B98F', shirt: '#F4F4F0', tie: '#2B5797' },
  { hair: '#C9A15A', skin: '#F0C9A0', shirt: '#BFD8F2', tie: '#3B3B46' },
  { hair: '#2A2A28', skin: '#B9825A', shirt: '#F4F4F0', tie: '#A8402E' },
  { hair: '#8C4A2A', skin: '#E8B98F', shirt: '#E6DCC3', tie: '#4F7A3A' },
] as const;

@Component({
  selector: 'app-desk',
  imports: [TranslatePipe],
  templateUrl: './desk.html',
  styleUrl: './desk.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Desk {
  readonly agent = input.required<Agent>();
  readonly index = input.required<number>();
  protected readonly look = computed(() => LOOKS[this.index() % LOOKS.length]);
  protected readonly isDeepSeek = computed(() => this.agent().engine === 'opencode');
  protected readonly shirt = computed(() => (this.isDeepSeek() ? null : this.look().shirt));
  protected readonly tie = computed(() => (this.isDeepSeek() ? null : this.look().tie));
  protected readonly decoration = computed(() => this.index() % 3);
  protected readonly name = computed(() => this.agent().name ?? this.agent().id);
  protected readonly plateLabel = computed(() => truncatePlateName(this.name()));
}
