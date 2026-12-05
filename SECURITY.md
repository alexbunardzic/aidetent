# Security policy

## Reporting a vulnerability

Email [info@aidetent.com](mailto:info@aidetent.com) with "AIDetent security" in the subject. Do not open a public issue for a vulnerability.

Include the AIDetent version or commit, how to reproduce the problem, and what an attacker could do with it. We will acknowledge the report, keep you informed while we work on a fix, and credit you when the fix is released unless you ask us not to.

## Supported versions

Security fixes go into the latest release only.

## What counts as a vulnerability

AIDetent is a gate, so the most serious problems are ways to get a change past it. Examples:

- a pull request that changes a protected file and is not blocked;
- a change that removes a file from protection, or edits the manifest, in the same pull request without an exception;
- an exception that authorizes a different change from the one it names;
- a way for the GitHub Action to run code from the pull request it is checking;
- a malformed `.aidetent/protected.json` or `.aidetent/exceptions.json` that lets a change through instead of failing closed.

Known limits are not vulnerabilities: the pre-commit hook can be skipped with `git commit --no-verify`, and the check enforces nothing unless it is a required status check with code-owner review, as the [README](README.md#running-it-on-pull-requests) describes.
