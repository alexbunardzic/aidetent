import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FixtureRepo, fixtureRepo } from '../fixtures/gitRepo';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'action', 'check.sh');

const SPEC = 'CLAUDE.md';
const MANIFEST = '.aidetent/protected.json';
const BASELINE = {
  [SPEC]: 'rules\n',
  [MANIFEST]: JSON.stringify({ protected: [SPEC, MANIFEST] }),
};

// The script runs AIDetent from $GITHUB_ACTION_PATH/dist, as the action does
// after its build step. The suite builds AIDetent into a temp directory laid
// out the same way.
let actionPath: string;
const temps: string[] = [];
const repos: FixtureRepo[] = [];

beforeAll(() => {
  actionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'aidetent-action-'));
  execFileSync('npx', ['tsc', '-p', ROOT, '--outDir', path.join(actionPath, 'dist')], {
    cwd: ROOT,
  });
}, 120000);

afterAll(() => {
  repos.forEach(r => r.remove());
  [actionPath, ...temps].forEach(d => fs.rmSync(d, { recursive: true, force: true }));
});

interface Run {
  status: number | null;
  summary: string;
  report: string | undefined;
}

function runAction(baseline: string, candidate: string, repo: FixtureRepo): Run {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidetent-summary-'));
  temps.push(dir);
  const summaryFile = path.join(dir, 'summary.md');
  fs.writeFileSync(summaryFile, '');
  const reportFile = path.join(dir, 'aidetent-report.json');

  const result = spawnSync('sh', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_ACTION_PATH: actionPath,
      GITHUB_WORKSPACE: repo.dir,
      GITHUB_STEP_SUMMARY: summaryFile,
      BASELINE: baseline,
      CANDIDATE: candidate,
      FORMAT: 'human',
      REPORT_FILE: reportFile,
    },
  });
  return {
    status: result.status,
    summary: fs.readFileSync(summaryFile, 'utf8'),
    report: fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8') : undefined,
  };
}

function repoWith(history: Record<string, Record<string, string>>): FixtureRepo {
  const repo = fixtureRepo(history);
  repos.push(repo);
  return repo;
}

test('a blocked change exits 1 and writes the reason to the job summary', () => {
  const repo = repoWith({ base: BASELINE, candidate: { ...BASELINE, [SPEC]: 'relaxed rules\n' } });

  const run = runAction(repo.shas.base, repo.shas.candidate, repo);

  expect(run.status).toBe(1);
  expect(run.summary).toMatch(/AIDetent: change blocked/);
  expect(run.summary).toMatch(/CLAUDE\.md changed without an authorized exception/);
});

test('an allowed change exits 0 and says so in the job summary', () => {
  const repo = repoWith({ base: BASELINE, candidate: { ...BASELINE, 'README.md': 'notes\n' } });

  const run = runAction(repo.shas.base, repo.shas.candidate, repo);

  expect(run.status).toBe(0);
  expect(run.summary).toMatch(/AIDetent: change allowed/);
});

test('a check that cannot run exits 2 and reports the error in the job summary', () => {
  const repo = repoWith({ base: BASELINE });

  const run = runAction(repo.shas.base, 'no-such-ref', repo);

  expect(run.status).toBe(2);
  expect(run.summary).toMatch(/AIDetent: check failed to run/);
  expect(run.summary).toMatch(/no-such-ref/);
});

test('a blocked change writes a JSON report naming both commits', () => {
  const repo = repoWith({ base: BASELINE, candidate: { ...BASELINE, [SPEC]: 'relaxed rules\n' } });

  const run = runAction(repo.shas.base, repo.shas.candidate, repo);

  const report = JSON.parse(run.report ?? 'null');
  expect(report.blocked).toBe(true);
  expect(report.baseline).toBe(repo.shas.base);
  expect(report.candidate).toBe(repo.shas.candidate);
  expect(report.blocking.map((item: { identity: string }) => item.identity)).toEqual([SPEC]);
});

test('an allowed change writes a JSON report that says it was allowed', () => {
  const repo = repoWith({ base: BASELINE, candidate: { ...BASELINE, 'README.md': 'notes\n' } });

  const run = runAction(repo.shas.base, repo.shas.candidate, repo);

  expect(JSON.parse(run.report ?? 'null').blocked).toBe(false);
});

test('a check that cannot run writes no JSON report', () => {
  const repo = repoWith({ base: BASELINE });

  const run = runAction(repo.shas.base, 'no-such-ref', repo);

  expect(run.report).toBeUndefined();
});
