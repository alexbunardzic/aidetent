import { buildReport, renderHuman, renderJson } from '../../src/domain/VerdictReport';

test('an empty set of verdicts is not blocked', () => {
  expect(buildReport([]).blocked).toBe(false);
});

test('a single blocking verdict blocks the report', () => {
  expect(
    buildReport([
      { identity: 'src/a.ts', verdict: 'Preserved', blocking: false },
      { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: true },
    ]).blocked,
  ).toBe(true);
});

test('every blocking verdict appears in the report, none dropped', () => {
  const report = buildReport([
    { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: true },
    { identity: 'src/a.ts', verdict: 'Preserved', blocking: false },
    { identity: 'AGENTS.md', verdict: 'Removed', blocking: true },
  ]);

  expect(report.blocking.map(i => i.identity)).toEqual(['CLAUDE.md', 'AGENTS.md']);
});

test('a blocking governed item explains itself and names the protected file', () => {
  const [item] = buildReport([
    { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: true },
  ]).blocking;

  expect(item.explanation).toBe(
    'CLAUDE.md changed without an authorized exception',
  );
});

test('a blocking Removed item reports deletion, not a change', () => {
  const [item] = buildReport([
    { identity: 'AGENTS.md', verdict: 'Removed', blocking: true },
  ]).blocking;

  expect(item.explanation).toBe(
    'AGENTS.md was removed without an authorized exception',
  );
});

test('authorized drift is retained in the report and described as authorized', () => {
  const report = buildReport([
    { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: false },
  ]);

  expect(report.blocked).toBe(false);
  expect(report.authorized).toEqual([
    {
      identity: 'CLAUDE.md',
      verdict: 'ChangedUnderGovernance',
      explanation: 'CLAUDE.md changed under an authorized exception',
    },
  ]);
});

test('an Incomparable verdict appears as a warning, not a block', () => {
  const report = buildReport([
    { identity: 'account.test.ts::rejects an overdraw', verdict: 'Incomparable', blocking: false },
  ]);

  expect(report.blocked).toBe(false);
  expect(report.warnings).toEqual([
    {
      identity: 'account.test.ts::rejects an overdraw',
      verdict: 'Incomparable',
      explanation:
        'account.test.ts::rejects an overdraw changed in a way that could not be compared',
    },
  ]);
});

test('the human rendering names every blocking item', () => {
  const rendered = renderHuman(
    buildReport([
      { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: true },
      { identity: 'AGENTS.md', verdict: 'Removed', blocking: true },
    ]),
  );

  expect(rendered).toContain('CLAUDE.md changed without an authorized exception');
  expect(rendered).toContain('AGENTS.md was removed without an authorized exception');
});

test('a clean report does not render as blocked', () => {
  const rendered = renderHuman(
    buildReport([{ identity: 'CLAUDE.md', verdict: 'Preserved', blocking: false }]),
  );

  expect(rendered).toBe('AIDetent: no drift detected');
});

test('warnings and authorized changes render even when nothing blocks', () => {
  const rendered = renderHuman(
    buildReport([
      { identity: 'CLAUDE.md', verdict: 'ChangedUnderGovernance', blocking: false },
      { identity: 'a.test.ts::x', verdict: 'Incomparable', blocking: false },
    ]),
  );

  expect(rendered).toBe(
    [
      'AIDetent: no blocking drift',
      '',
      'Warnings:',
      '  - a.test.ts::x changed in a way that could not be compared',
      '',
      'Authorized:',
      '  - CLAUDE.md changed under an authorized exception',
    ].join('\n'),
  );
});

test('a protected path that resolved to no guarantee warns rather than passing silently', () => {
  const report = buildReport([], ['AGENTS.md']);

  expect(report.blocked).toBe(false);
  expect(report.warnings).toEqual([
    {
      identity: 'AGENTS.md',
      explanation: 'AGENTS.md is declared protected but was not found in either ref',
    },
  ]);
});

test('a blocking item carries the seals an exception for it must name', () => {
  const [item] = buildReport([
    {
      identity: 'CLAUDE.md',
      verdict: 'ChangedUnderGovernance',
      baselineSeal: 'sha256:abc',
      candidateSeal: 'sha256:def',
      blocking: true,
    },
  ]).blocking;

  expect(item.baselineSeal).toBe('sha256:abc');
  expect(item.candidateSeal).toBe('sha256:def');
});

test('the human rendering prints both seals under each blocking item', () => {
  const rendered = renderHuman(
    buildReport([
      {
        identity: 'CLAUDE.md',
        verdict: 'ChangedUnderGovernance',
        baselineSeal: 'sha256:abc',
        candidateSeal: 'sha256:def',
        blocking: true,
      },
    ]),
  );

  expect(rendered).toBe(
    [
      'AIDetent: blocked',
      '',
      'Blocking:',
      '  - CLAUDE.md changed without an authorized exception',
      '      baselineSeal:  sha256:abc',
      '      candidateSeal: sha256:def',
    ].join('\n'),
  );
});

test('a blocked removal renders its candidate seal as null', () => {
  const rendered = renderHuman(
    buildReport([
      {
        identity: 'AGENTS.md',
        verdict: 'Removed',
        baselineSeal: 'sha256:abc',
        candidateSeal: null,
        blocking: true,
      },
    ]),
  );

  expect(rendered).toContain('      candidateSeal: null');
});

test('a Moved verdict is retained in the report, names both paths, and does not block', () => {
  const report = buildReport([
    {
      identity: 'CLAUDE.md',
      verdict: 'Moved',
      movedTo: 'docs/CLAUDE.md',
      baselineSeal: 'sha256:abc',
      candidateSeal: 'sha256:abc',
      blocking: false,
    },
  ]);

  expect(report.blocked).toBe(false);
  expect(report.moved).toEqual([
    {
      identity: 'CLAUDE.md',
      verdict: 'Moved',
      movedTo: 'docs/CLAUDE.md',
      explanation: 'CLAUDE.md was moved to docs/CLAUDE.md',
      baselineSeal: 'sha256:abc',
      candidateSeal: 'sha256:abc',
    },
  ]);
});

test('the human rendering lists moved files without reporting drift', () => {
  const rendered = renderHuman(
    buildReport([
      { identity: 'CLAUDE.md', verdict: 'Moved', movedTo: 'docs/CLAUDE.md', blocking: false },
    ]),
  );

  expect(rendered).toBe(
    [
      'AIDetent: no drift detected',
      '',
      'Moved:',
      '  - CLAUDE.md was moved to docs/CLAUDE.md',
    ].join('\n'),
  );
});

test('the JSON rendering carries the refs and every section with seals and move targets', () => {
  const report = buildReport([
    {
      identity: 'CLAUDE.md',
      verdict: 'ChangedUnderGovernance',
      baselineSeal: 'sha256:abc',
      candidateSeal: 'sha256:def',
      blocking: true,
    },
    {
      identity: 'SPEC.md',
      verdict: 'Moved',
      movedTo: 'docs/SPEC.md',
      baselineSeal: 'sha256:123',
      candidateSeal: 'sha256:123',
      blocking: false,
    },
  ]);

  expect(JSON.parse(renderJson(report, { baseline: 'main', candidate: 'HEAD' }))).toEqual({
    baseline: 'main',
    candidate: 'HEAD',
    blocked: true,
    blocking: [
      {
        identity: 'CLAUDE.md',
        verdict: 'ChangedUnderGovernance',
        explanation: 'CLAUDE.md changed without an authorized exception',
        baselineSeal: 'sha256:abc',
        candidateSeal: 'sha256:def',
      },
    ],
    warnings: [],
    authorized: [],
    moved: [
      {
        identity: 'SPEC.md',
        verdict: 'Moved',
        movedTo: 'docs/SPEC.md',
        explanation: 'SPEC.md was moved to docs/SPEC.md',
        baselineSeal: 'sha256:123',
        candidateSeal: 'sha256:123',
      },
    ],
  });
});
