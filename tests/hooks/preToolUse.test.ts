import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FixtureRepo, fixtureRepo } from '../fixtures/gitRepo';

const ROOT = path.resolve(__dirname, '../..');

const SPEC = 'CLAUDE.md';
const MANIFEST = '.aidetent/protected.json';
const BASELINE = {
  [SPEC]: 'rules\n',
  [MANIFEST]: JSON.stringify({ protected: [SPEC, MANIFEST] }),
};

// Runs the built CLI as Claude Code runs the hook command: a separate process
// with the tool call as JSON on stdin.
let buildDir: string;
let repo: FixtureRepo;

beforeAll(() => {
  buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidetent-build-'));
  execFileSync('npx', ['tsc', '-p', ROOT, '--outDir', buildDir], { cwd: ROOT });
  repo = fixtureRepo({ base: BASELINE });
}, 120000);

afterAll(() => {
  repo.remove();
  fs.rmSync(buildDir, { recursive: true, force: true });
});

function hookProcess(input: object) {
  return spawnSync('node', [path.join(buildDir, 'src/cli/main.js'), 'hook', 'pre-tool-use'], {
    cwd: repo.dir,
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
}

test('the hook process reads the tool call from stdin and blocks a write to a protected file', () => {
  const result = hookProcess({
    tool_name: 'Edit',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, SPEC), old_string: 'rules', new_string: 'relaxed' },
  });

  expect(result.status).toBe(2);
  expect(result.stderr).toContain(`${SPEC} is protected by AIDetent`);
});

test('the hook process exits 0 for a write to an unprotected file', () => {
  const result = hookProcess({
    tool_name: 'Write',
    cwd: repo.dir,
    tool_input: { file_path: path.join(repo.dir, 'README.md'), content: 'notes\n' },
  });

  expect(result.status).toBe(0);
});
