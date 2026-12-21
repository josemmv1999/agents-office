import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { Agent } from '@agent-office/shared';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRANSLATIONS } from '../../i18n';
import { Desk, truncatePlateName } from './desk';

describe('truncatePlateName', () => {
  it('keeps a short name unchanged', () => {
    expect(truncatePlateName('revisor')).toBe('revisor');
  });

  it('keeps a name of exactly ten characters unchanged', () => {
    expect(truncatePlateName('abcdefghij')).toBe('abcdefghij');
  });

  it('cuts a name of eleven characters with an ellipsis', () => {
    expect(truncatePlateName('abcdefghijk')).toBe('abcdefghi…');
  });

  it('cuts a long name with an ellipsis', () => {
    expect(truncatePlateName('frontend-reviewer')).toBe('frontend-…');
  });
});

const claudeAgent: Agent = {
  id: 'claude', name: 'claude-agent', departmentId: 'room', engine: 'claude',
  state: 'working', waitingFor: null, startedAt: 10,
};
const opencodeAgent: Agent = {
  id: 'deepseek', name: 'deepseek-agent', departmentId: 'room', engine: 'opencode',
  state: 'working', waitingFor: null, startedAt: 10,
};

describe('Desk', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Desk],
      providers: [provideTranslateService({ lang: 'es' })],
    });
    TestBed.inject(TranslateService).setTranslation('es', TRANSLATIONS.es);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render(agent: Agent, index: number): Promise<ComponentFixture<Desk>> {
    const fixture = TestBed.createComponent(Desk);
    fixture.componentRef.setInput('agent', agent);
    fixture.componentRef.setInput('index', index);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  it('gives an opencode agent the DeepSeek look without inline shirt nor tie', async () => {
    const root: HTMLElement = (await render(opencodeAgent, 1)).nativeElement;
    const desk = root.querySelector<HTMLElement>('.ao-desk');
    const svg = root.querySelector<SVGElement>('svg');
    expect(desk?.classList.contains('ao-look--deepseek')).toBe(true);
    expect(svg?.style.getPropertyValue('--agent-shirt')).toBe('');
    expect(svg?.style.getPropertyValue('--agent-tie')).toBe('');
  });

  it('keeps the inline hair and skin of the index for an opencode agent', async () => {
    const root: HTMLElement = (await render(opencodeAgent, 1)).nativeElement;
    const svg = root.querySelector<SVGElement>('svg');
    expect(svg?.style.getPropertyValue('--agent-hair').toLowerCase()).toBe('#c9a15a');
    expect(svg?.style.getPropertyValue('--agent-skin').toLowerCase()).toBe('#f0c9a0');
  });

  it('keeps the Claude look and inline shirt and tie for a claude agent', async () => {
    const root: HTMLElement = (await render(claudeAgent, 1)).nativeElement;
    const desk = root.querySelector<HTMLElement>('.ao-desk');
    const svg = root.querySelector<SVGElement>('svg');
    expect(desk?.classList.contains('ao-look--deepseek')).toBe(false);
    expect(svg?.style.getPropertyValue('--agent-shirt').toLowerCase()).toBe('#bfd8f2');
    expect(svg?.style.getPropertyValue('--agent-tie').toLowerCase()).toBe('#3b3b46');
  });

  it('names the Claude engine in the aria label', async () => {
    const root: HTMLElement = (await render(claudeAgent, 0)).nativeElement;
    const desk = root.querySelector('.ao-desk');
    expect(desk?.getAttribute('aria-label')).toBe('claude-agent, Claude, trabajando');
  });

  it('names the DeepSeek engine in the aria label', async () => {
    const root: HTMLElement = (await render(opencodeAgent, 0)).nativeElement;
    const desk = root.querySelector('.ao-desk');
    expect(desk?.getAttribute('aria-label')).toBe('deepseek-agent, DeepSeek, trabajando');
  });

  it('adds the ao-desk__sprite class to the SVG', async () => {
    const root: HTMLElement = (await render(claudeAgent, 0)).nativeElement;
    const svg = root.querySelector<SVGElement>('svg');
    expect(svg?.classList.contains('ao-desk__sprite')).toBe(true);
  });

  it('puts the decoration inside ao-desk__decor and leaves the figure outside', async () => {
    const root: HTMLElement = (await render(claudeAgent, 0)).nativeElement;
    const decor = root.querySelector('.ao-desk__decor');
    const figure = root.querySelector('g[transform="translate(1,6)"]');
    if (!decor || !figure) {
      throw new Error('missing decoration or figure');
    }
    expect(decor.querySelector('rect[x="16"][y="2"]')).not.toBeNull();
    expect(decor.contains(figure)).toBe(false);
  });
});
