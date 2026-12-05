import * as path from 'path';
import { run } from '../../src/cli/main';
import { FixtureRepo, fixtureRepo } from '../fixtures/gitRepo';

const SPEC = 'CLAUDE.md';
const MANIFEST = '.aidetent/protected.json';
const BASELINE = {
  [SPEC]: 'rules\n',
  [MANIFEST]: JSON.stringify({ protected: [SPEC, MANIFEST] }),
};

const repos: FixtureRepo[] = [];
afterAll(() => repos.forEach(r => r.remove()));

function guardedRepo(files: Record<string, string> = BASELINE): FixtureRepo {
  const repo = fixtureRepo({ base: files });
  repos.push(repo);
  return repo;
}

// Runs `aidetent hook pre-tool-use` with the JSON Claude Code sends on stdin.
function hook(input: object) {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(
    ['hook', 'pre-tool-use'],
    { stdout: t => out.push(t), stderr: t => err.push(t) },
    new Date(),
    () => JSON.stringify(input),
  );
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

test('blocks a Write to a protected file and names the file', () => {
  const repo = guardedRepo();

  const result = hook({
    tool_name: 'Write',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, SPEC), content: 'relaxed rules\n' },
  });

  expect(result.code).toBe(2);
  expect(result.stderr).toContain(`${SPEC} is protected by AIDetent`);
});

test('allows a Write to a file that is not protected', () => {
  const repo = guardedRepo();

  const result = hook({
    tool_name: 'Write',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, 'README.md'), content: 'notes\n' },
  });

  expect(result.code).toBe(0);
});

test('allows a Read of a protected file', () => {
  const repo = guardedRepo();

  const result = hook({
    tool_name: 'Read',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, SPEC) },
  });

  expect(result.code).toBe(0);
});

test.each(['Edit', 'MultiEdit'])('blocks %s on a protected file', toolName => {
  const repo = guardedRepo();

  const result = hook({
    tool_name: toolName,
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, SPEC) },
  });

  expect(result.code).toBe(2);
});

test('blocks NotebookEdit on a protected notebook, which it names in notebook_path', () => {
  const notebook = 'analysis.ipynb';
  const repo = guardedRepo({
    [notebook]: '{}\n',
    [MANIFEST]: JSON.stringify({ protected: [notebook, MANIFEST] }),
  });

  const result = hook({
    tool_name: 'NotebookEdit',
    cwd: repo.dir,
    tool_input: { notebook_path: path.join(repo.dir, notebook), new_source: 'x' },
  });

  expect(result.code).toBe(2);
  expect(result.stderr).toContain(`${notebook} is protected by AIDetent`);
});

test('fails closed: blocks the write when the manifest cannot be read', () => {
  const repo = guardedRepo({ [SPEC]: 'rules\n' });

  const result = hook({
    tool_name: 'Write',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, 'README.md'), content: 'notes\n' },
  });

  expect(result.code).toBe(2);
  expect(result.stderr).toContain('AIDetent: error:');
  expect(result.stderr).toContain(MANIFEST);
});
