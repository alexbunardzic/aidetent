#!/usr/bin/env node
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { parseArgs } from 'util';
import { gitArtifactSource } from '../adapters/git/GitArtifactSource';
import { proseExtractor } from '../adapters/prose/ProseExtractor';
import { refExceptionStore, refProtectedSet } from '../adapters/ref/RefAidetentFiles';
import { CheckPorts } from '../application/ports';
import { check } from '../application/CheckUseCase';
import { renderHuman, renderJson } from '../domain/VerdictReport';

// Composition root: the only module that wires concrete adapters to ports.

const MANIFEST_PATH = '.aidetent/protected.json';
const EXCEPTIONS_PATH = '.aidetent/exceptions.json';

const USAGE =
  'Usage: aidetent check --baseline <ref> --candidate <ref> [--repo <dir>] [--format human|json]';

export const EXIT_ALLOWED = 0;
export const EXIT_BLOCKED = 1;
export const EXIT_ERROR = 2;

export interface CliOutput {
  stdout(text: string): void;
  stderr(text: string): void;
}

interface CheckArgs {
  repo: string;
  baseline: string;
  candidate: string;
  format: 'human' | 'json';
}

function parseCheckArgs(argv: readonly string[]): CheckArgs | undefined {
  const [command, ...rest] = argv;
  if (command !== 'check') return undefined;
  try {
    const { values } = parseArgs({
      args: [...rest],
      options: {
        repo: { type: 'string', default: '.' },
        baseline: { type: 'string' },
        candidate: { type: 'string' },
        format: { type: 'string', default: 'human' },
      },
      strict: true,
      allowPositionals: false,
    });
    if (!values.baseline || !values.candidate) return undefined;
    if (values.format !== 'human' && values.format !== 'json') return undefined;
    return {
      repo: values.repo as string,
      baseline: values.baseline,
      candidate: values.candidate,
      format: values.format,
    };
  } catch {
    return undefined;
  }
}

// The protected set is read from the baseline, the trusted side, so a
// candidate cannot unprotect a file by editing the manifest in the same
// change. The candidate manifest only adds paths to read from the candidate,
// so that a protected file moved to one of them is reported as Moved.
// Exceptions are read from the candidate, which is where a pull request adds
// one for owner review.
function portsFor(args: CheckArgs): CheckPorts {
  const artifacts = gitArtifactSource(args.repo);
  return {
    protectedSet: refProtectedSet(artifacts, args.baseline, MANIFEST_PATH),
    candidateProtectedSet: refProtectedSet(artifacts, args.candidate, MANIFEST_PATH),
    artifacts,
    extractor: proseExtractor(),
    exceptions: refExceptionStore(artifacts, args.candidate, EXCEPTIONS_PATH),
  };
}

const EXIT_HOOK_BLOCKED = 2;

// git reports the repository root with symlinks resolved, so the target path
// is resolved the same way. The file may not exist yet, so the nearest
// existing directory above it is resolved and the rest appended.
function realPath(target: string): string {
  if (fs.existsSync(target)) return fs.realpathSync(target);
  const parent = path.dirname(target);
  if (parent === target) return target;
  return path.join(realPath(parent), path.basename(target));
}

// The Claude Code tools that write a file named in their input.
const WRITING_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

interface PreToolUseInput {
  tool_name: string;
  cwd: string;
  tool_input: { file_path?: string; notebook_path?: string };
}

// Claude Code runs this before a tool call, with the call as JSON on stdin.
// Exit 2 blocks the call and shows stderr to the agent. The protected set is
// read from HEAD, the same trusted side the pre-commit hook compares against.
function preToolUse(input: PreToolUseInput, output: CliOutput): number {
  if (!WRITING_TOOLS.includes(input.tool_name)) return EXIT_ALLOWED;
  const filePath = input.tool_input.file_path ?? input.tool_input.notebook_path;
  if (filePath === undefined) return EXIT_ALLOWED;
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: input.cwd,
    encoding: 'utf8',
  }).trim();
  const relative = path.relative(root, realPath(path.resolve(input.cwd, filePath)));
  const protectedPaths = refProtectedSet(gitArtifactSource(root), 'HEAD', MANIFEST_PATH)
    .loadProtectedPaths();
  if (!protectedPaths.includes(relative)) return EXIT_ALLOWED;
  output.stderr(
    `AIDetent: ${relative} is protected by AIDetent. ` +
      'A person changes it and records an owner-approved exception; the agent does not.',
  );
  return EXIT_HOOK_BLOCKED;
}

export function run(
  argv: readonly string[],
  output: CliOutput,
  now: Date = new Date(),
  readStdin: () => string = () => fs.readFileSync(0, 'utf8'),
): number {
  if (argv[0] === 'hook' && argv[1] === 'pre-tool-use') {
    // Claude Code lets the call through on any exit code but 2, so an error
    // here exits 2 to fail closed.
    try {
      return preToolUse(JSON.parse(readStdin()) as PreToolUseInput, output);
    } catch (e) {
      output.stderr(`AIDetent: error: ${(e as Error).message}`);
      return EXIT_HOOK_BLOCKED;
    }
  }

  const args = parseCheckArgs(argv);
  if (args === undefined) {
    output.stderr(USAGE);
    return EXIT_ERROR;
  }

  try {
    const report = check(portsFor(args), {
      baselineRef: args.baseline,
      candidateRef: args.candidate,
      now,
    });
    output.stdout(
      args.format === 'json'
        ? renderJson(report, { baseline: args.baseline, candidate: args.candidate })
        : renderHuman(report),
    );
    return report.blocked ? EXIT_BLOCKED : EXIT_ALLOWED;
  } catch (e) {
    output.stderr(`AIDetent: error: ${(e as Error).message}`);
    return EXIT_ERROR;
  }
}

if (require.main === module) {
  process.exitCode = run(process.argv.slice(2), {
    stdout: text => process.stdout.write(`${text}\n`),
    stderr: text => process.stderr.write(`${text}\n`),
  });
}
