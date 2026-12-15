import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { Icon } from './icon';

describe('Icon', () => {
  it('encodes the name in the mask URL', () => {
    const fixture = TestBed.createComponent(Icon);
    fixture.componentRef.setInput('name', 'add/../x y');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement.querySelector('.ao-icon');
    expect(element.style.getPropertyValue('--ao-icon-url')).toBe('url("/icons/add%2F..%2Fx%20y.svg")');
  });
});
