import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, validateConfig, type DepartmentConfig } from '../src/config.ts';

const dir = mkdtempSync(join(tmpdir(), 'agent-office-'));
writeFileSync(join(dir, 'file.txt'), 'x');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function validConfig() {
  const departments: DepartmentConfig[] = [{ id: 'web', name: 'Web', path: dir }];
  return {
    port: 4310,
    allowedOrigins: ['https://office.example'],
    claudePath: join(dir, 'file.txt'),
    opencodePath: join(dir, 'file.txt'),
    floors: [{ id: 'opoplanner', name: 'OpoPlanner', departments }],
  };
}
type Config = ReturnType<typeof validConfig>;
const invalidTopLevel: [string, Record<string, unknown>, RegExp][] = [
  ['port below 1', { port: 0 }, /port/],
  ['port above 65535', { port: 65536 }, /port/],
  ['non-integer port', { port: 1.5 }, /port/],
  ['missing allowedOrigins', { allowedOrigins: undefined }, /allowedOrigins/],
  ['empty allowedOrigins', { allowedOrigins: [] }, /at least one/],
  ['invalid origin', { allowedOrigins: ['not-a-url'] }, /valid origin/],
  ['origin with path', { allowedOrigins: ['https://office.example/api'] }, /valid origin/],
  ['relative claudePath', { claudePath: 'claude.exe' }, /absolute path/],
  ['missing claudePath', { claudePath: join(dir, 'missing.exe') }, /not a file/],
  ['directory claudePath', { claudePath: dir }, /not a file/],
  ['missing opencodePath', { opencodePath: undefined }, /absolute path/],
  ['relative opencodePath', { opencodePath: 'opencode.exe' }, /absolute path/],
  ['nonexistent opencodePath', { opencodePath: join(dir, 'missing.exe') }, /not a file/],
  ['directory opencodePath', { opencodePath: dir }, /not a file/],
  ['departments not an array', { floors: [{ id: 'opoplanner', name: 'OpoPlanner', departments: {} }] }, /departments/],
  ['floor not an object', { floors: [null] }, /must be an object/],
  [
    'department not an object',
    { floors: [{ id: 'opoplanner', name: 'OpoPlanner', departments: [null] }] },
    /must be an object/,
  ],
];
const invalidChanges: [string, (config: Config) => void, RegExp][] = [
  ['non-slug floor id', (c) => { c.floors[0]!.id = 'Opo Planner'; }, /slug/],
  ['non-slug department id', (c) => { c.floors[0]!.departments[0]!.id = 'Web_1'; }, /slug/],
  ['blank floor name', (c) => { c.floors[0]!.name = ''; }, /non-empty/],
  ['blank department name', (c) => { c.floors[0]!.departments[0]!.name = '   '; }, /non-empty/],
  ['duplicate floor id', (c) => { c.floors.push({ id: 'opoplanner', name: 'Other', departments: [] }); }, /duplicated/],
  [
    'duplicate department id across floors',
    (c) => {
      c.floors.push({
        id: 'other',
        name: 'Other',
        departments: [{ ...c.floors[0]!.departments[0]!, id: 'web' }],
      });
    },
    /duplicated/,
  ],
  ['relative path', (c) => { c.floors[0]!.departments[0]!.path = 'relative/path'; }, /absolute path/],
  ['missing path', (c) => { c.floors[0]!.departments[0]!.path = join(dir, 'missing'); }, /does not exist/],
  ['file path', (c) => { c.floors[0]!.departments[0]!.path = join(dir, 'file.txt'); }, /not a directory/],
  [
    'relative worktreesPath',
    (c) => { c.floors[0]!.departments[0]!.worktreesPath = 'relative/path'; },
    /absolute path/,
  ],
  [
    'missing worktreesPath',
    (c) => { c.floors[0]!.departments[0]!.worktreesPath = join(dir, 'missing'); },
    /does not exist/,
  ],
  [
    'file worktreesPath',
    (c) => { c.floors[0]!.departments[0]!.worktreesPath = join(dir, 'file.txt'); },
    /not a directory/,
  ],
];
describe('validateConfig', () => {
  it('accepts a valid config', () => {
    expect(validateConfig(validConfig())).toEqual(validConfig());
  });
  it('allows a floor and a department to share an id', () => {
    const config = validConfig();
    config.floors[0]!.id = 'web';
    expect(validateConfig(config)).toEqual(config);
  });
  it('accepts a department worktreesPath folder', () => {
    const config = validConfig();
    config.floors[0]!.departments[0]!.worktreesPath = dir;
    expect(validateConfig(config)).toEqual(config);
  });
  it.each([[null], [{}], [{ floors: {} }]])('rejects %s as config', (value) => {
    expect(() => validateConfig(value)).toThrow(ConfigError);
  });
  it.each(invalidTopLevel)('rejects %s', (_label, override, message) => {
    expect(() => validateConfig({ ...validConfig(), ...override })).toThrow(message);
  });
  it.each(invalidChanges)('rejects %s', (_label, mutate, message) => {
    const config = validConfig();
    mutate(config);
    expect(() => validateConfig(config)).toThrow(message);
  });
});
const invalidFiles: [string, string | undefined, RegExp][] = [
  ['invalid JSON', '{', /not valid JSON/],
  ['missing file', undefined, /cannot read/],
];
describe('loadConfig', () => {
  it('loads a valid file', () => {
    const file = join(dir, 'valid.json');
    writeFileSync(file, JSON.stringify(validConfig()));
    expect(loadConfig(file)).toEqual(validConfig());
  });
  it.each(invalidFiles)('rejects %s', (label, contents, message) => {
    const file = join(dir, `${label}.json`);
    if (contents !== undefined) writeFileSync(file, contents);
    expect(() => loadConfig(file)).toThrow(message);
  });
});
