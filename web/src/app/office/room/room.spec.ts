import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Agent, Department } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../i18n';
import { Room } from './room';

const department: Department = { id: 'room', name: 'Room', isGitRepo: true };
const agentA: Agent = {
  id: 'a', name: 'agent-a', departmentId: 'room', engine: 'claude',
  state: 'working', waitingFor: null, startedAt: 10,
};
const agentB: Agent = {
  id: 'b', name: 'agent-b', departmentId: 'room', engine: 'claude',
  state: 'done', waitingFor: null, startedAt: 10,
};

describe('Room', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Room],
      providers: [provideTranslateService({ lang: 'es' })],
    });
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render(agents: Agent[]): Promise<ComponentFixture<Room>> {
    const fixture = TestBed.createComponent(Room);
    fixture.componentRef.setInput('department', department);
    fixture.componentRef.setInput('agents', agents);
    fixture.componentRef.setInput('startIndex', 0);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('puts the furniture as the last child after two desks', async () => {
    const root: HTMLElement = (await render([agentA, agentB])).nativeElement;
    const children = Array.from(root.querySelector('.ao-zone__floor')?.children ?? []);
    expect(children.at(-1)?.classList.contains('ao-furniture')).toBe(true);
    expect(children.filter((child) => child.tagName === 'APP-DESK').length).toBe(2);
  });

  it('leaves only the furniture in an empty room', async () => {
    const root: HTMLElement = (await render([])).nativeElement;
    const floor = root.querySelector('.ao-zone__floor');
    expect(floor?.children.length).toBe(1);
    expect(floor?.firstElementChild?.classList.contains('ao-furniture')).toBe(true);
  });

  it('draws exactly one furniture piece per room', async () => {
    const root: HTMLElement = (await render([agentA, agentB])).nativeElement;
    expect(root.querySelectorAll('.ao-furniture').length).toBe(1);
  });
});
