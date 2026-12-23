import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ConfigError,
  loadConfig,
  validateConfig,
  type DepartmentConfig,
  type FloorConfig,
} from '../src/config.ts';

const dir = mkdtempSync(join(tmpdir(), 'agent-office-'));
writeFileSync(join(dir, 'file.txt'), 'x');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function validConfig() {
  const departments: DepartmentConfig[] = [
    { id: 'web', name: 'Web', isGitRepo: false, path: dir, worktreesPath: join(dir, 'worktrees'), worktreeFiles: [] },
  ];
  const floor: FloorConfig = { id: 'opoplanner', name: 'OpoPlanner', style: 'office', departments };
  return {
    port: 4310,
    allowedOrigins: ['https://office.example'],
    claudePath: join(dir, 'file.txt'),
    opencodePath: join(dir, 'file.txt'),
    floors: [floor],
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
  [
    'unknown floor style',
    { floors: [{ id: 'opoplanner', name: 'OpoPlanner', style: 'attic', departments: [] }] },
    /floors\[0\]\.style must be one of: office, library, study, classroom, parcels, forge, servers/,
  ],
  [
    'null floor style',
    { floors: [{ id: 'opoplanner', name: 'OpoPlanner', style: null, departments: [] }] },
    /floors\[0\]\.style must be one of: office, library, study, classroom, parcels, forge, servers/,
  ],
  [
    'numeric floor style',
    { floors: [{ id: 'opoplanner', name: 'OpoPlanner', style: 7, departments: [] }] },
    /floors\[0\]\.style must be one of: office, library, study, classroom, parcels, forge, servers/,
  ],
];
const setFiles = (files: string[]) => (c: Config) => { c.floors[0]!.departments[0]!.worktreeFiles = files; };
const invalidChanges: [string, (config: Config) => void, RegExp][] = [
  ['non-slug floor id', (c) => { c.floors[0]!.id = 'Opo Planner'; }, /slug/],
  ['non-slug department id', (c) => { c.floors[0]!.departments[0]!.id = 'Web_1'; }, /slug/],
  ['blank floor name', (c) => { c.floors[0]!.name = ''; }, /non-empty/],
  ['blank department name', (c) => { c.floors[0]!.departments[0]!.name = '   '; }, /non-empty/],
  ['duplicate floor id', (c) => {
    c.floors.push({ id: 'opoplanner', name: 'Other', style: 'office', departments: [] });
  }, /duplicated/],
  [
    'duplicate department id across floors',
    (c) => {
      c.floors.push({
        id: 'other',
        name: 'Other',
        style: 'office',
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
    'file worktreesPath',
    (c) => { c.floors[0]!.departments[0]!.worktreesPath = join(dir, 'file.txt'); },
    /not a directory/,
  ],
  ['absolute worktreeFiles entry', setFiles([join(dir, 'file.txt')]), /worktreeFiles\[0\].*path inside/],
  ['worktreeFiles leaving the department', setFiles(['ignored.txt', '../outside']), /worktreeFiles\[1\].*path inside/],
  ['worktreeFiles entry at the folder itself', setFiles(['.']), /worktreeFiles\[0\].*path inside/],
  ['worktreeFiles entry with .. inside', setFiles(['a/../inside']), /worktreeFiles\[0\].*path inside/],
  ['empty worktreeFiles entry', setFiles(['   ']), /worktreeFiles\[0\].*non-empty string/],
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
  it('accepts a worktreesPath that does not exist yet', () => {
    const config = validConfig();
    config.floors[0]!.departments[0]!.worktreesPath = join(dir, 'not-created');
    expect(validateConfig(config)).toEqual(config);
  });
  it('defaults worktreesPath to the department path plus -wt', () => {
    const config = validConfig();
    const { id, name, path, worktreeFiles } = config.floors[0]!.departments[0]!;
    const floor = { ...config.floors[0]!, departments: [{ id, name, path, worktreeFiles }] };
    const result = validateConfig({ ...config, floors: [floor] });
    expect(result.floors[0]!.departments[0]!.worktreesPath).toBe(`${path}-wt`);
  });
  it('normalizes a trailing separator before the default worktreesPath', () => {
    const config = validConfig();
    const { id, name, worktreeFiles } = config.floors[0]!.departments[0]!;
    const path = `${dir}${sep}`;
    const floor = { ...config.floors[0]!, departments: [{ id, name, path, worktreeFiles }] };
    const result = validateConfig({ ...config, floors: [floor] });
    expect(result.floors[0]!.departments[0]!.worktreesPath).toBe(`${dir}-wt`);
  });
  it('defaults worktreeFiles to an empty list', () => {
    const config = validConfig();
    const { id, name, path, worktreesPath } = config.floors[0]!.departments[0]!;
    const floor = { ...config.floors[0]!, departments: [{ id, name, path, worktreesPath }] };
    const result = validateConfig({ ...config, floors: [floor] });
    expect(result.floors[0]!.departments[0]!.worktreeFiles).toEqual([]);
  });
  it('keeps worktreeFiles paths inside the department', () => {
    const config = validConfig();
    config.floors[0]!.departments[0]!.worktreeFiles = ['ignored.txt', '.opencode/review'];
    expect(validateConfig(config)).toEqual(config);
  });
  it('rejects worktreeFiles that is not an array', () => {
    const config = validConfig();
    const department = { ...config.floors[0]!.departments[0]!, worktreeFiles: 'ignored.txt' };
    const floor = { ...config.floors[0]!, departments: [department] };
    expect(() => validateConfig({ ...config, floors: [floor] })).toThrow(/worktreeFiles must be an array/);
  });
  it('defaults a floor without style to office', () => {
    const { floors, ...config } = validConfig();
    const floor = { id: floors[0]!.id, name: floors[0]!.name, departments: floors[0]!.departments };
    expect(validateConfig({ ...config, floors: [floor] }).floors[0]!.style).toBe('office');
  });
  it('keeps a floor style from the list', () => {
    const config = validConfig();
    config.floors[0]!.style = 'forge';
    expect(validateConfig(config).floors[0]!.style).toBe('forge');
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
function loadWithDepartmentFolder(name: string): boolean {
  const config = validConfig();
  config.floors[0]!.departments[0]!.path = join(dir, name);
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(config));
  return loadConfig(join(dir, `${name}.json`)).floors[0]!.departments[0]!.isGitRepo;
}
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
  it('sets isGitRepo true with a .git directory', () => {
    mkdirSync(join(dir, 'git-dir', '.git'), { recursive: true });
    expect(loadWithDepartmentFolder('git-dir')).toBe(true);
  });
  it('sets isGitRepo true with a .git file', () => {
    mkdirSync(join(dir, 'git-file'));
    writeFileSync(join(dir, 'git-file', '.git'), 'gitdir: elsewhere');
    expect(loadWithDepartmentFolder('git-file')).toBe(true);
  });
  it('sets isGitRepo false without .git', () => {
    mkdirSync(join(dir, 'no-git'));
    expect(loadWithDepartmentFolder('no-git')).toBe(false);
  });
  it.each(invalidFiles)('rejects %s', (label, contents, message) => {
    const file = join(dir, `${label}.json`);
    if (contents !== undefined) writeFileSync(file, contents);
    expect(() => loadConfig(file)).toThrow(message);
  });
});
