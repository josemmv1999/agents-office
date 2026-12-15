import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<span class="ao-icon" [style.--ao-icon-url]="iconUrl()" aria-hidden="true"></span>',
  styles: `
    :host { display: inline-flex; width: 1.25rem; height: 1.25rem; }
    .ao-icon {
      display: block;
      width: 100%;
      height: 100%;
      background-color: currentColor;
      -webkit-mask: var(--ao-icon-url) center / contain no-repeat;
      mask: var(--ao-icon-url) center / contain no-repeat;
    }
  `,
})
export class Icon {
  readonly name = input.required<string>();
  protected readonly iconUrl = computed(() => `url("/icons/${encodeURIComponent(this.name())}.svg")`);
}
