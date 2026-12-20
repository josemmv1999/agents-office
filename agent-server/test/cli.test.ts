import { ChildProcess, execFile } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { runAgentsCli } from '../src/cli.ts';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn() };
});

it('lists the agents with no shell and no visible console', async () => {
  const execFileMock = vi.mocked(execFile).mockImplementation((_file, _args, _options, callback) => {
    callback?.(null, '[]', '');
    return new ChildProcess();
  });
  await expect(runAgentsCli('claude.exe')).resolves.toBe('[]');
  const [file, args, options] = execFileMock.mock.calls[0];
  expect(file).toBe('claude.exe');
  expect(args).toEqual(['agents', '--json', '--all']);
  expect(options).toMatchObject({ shell: false, windowsHide: true });
});
