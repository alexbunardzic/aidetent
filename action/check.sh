#!/bin/sh
# Runs `aidetent check` for the GitHub Action and appends the report to the job
# summary, so a reviewer can read why the check failed on the pull request's
# checks page without opening the logs. The exit code is AIDetent's own:
# 0 allowed, 1 blocked, 2 error.

report=$(node "$GITHUB_ACTION_PATH/dist/src/cli/main.js" check \
  --repo "$GITHUB_WORKSPACE" \
  --baseline "$BASELINE" \
  --candidate "$CANDIDATE" \
  --format "$FORMAT" 2>&1)
status=$?

printf '%s\n' "$report"

case $status in
  0) heading='AIDetent: change allowed' ;;
  1) heading='AIDetent: change blocked' ;;
  *) heading='AIDetent: check failed to run' ;;
esac

if [ -n "$GITHUB_STEP_SUMMARY" ]; then
  printf '## %s\n\n```\n%s\n```\n' "$heading" "$report" >> "$GITHUB_STEP_SUMMARY"
fi

# Keep the verdict as JSON so the action can upload it as a workflow artifact,
# a record that outlasts the run. Only a check that ran (allowed or blocked)
# has a verdict to keep; an error writes nothing.
if [ -n "$REPORT_FILE" ] && [ "$status" -le 1 ]; then
  node "$GITHUB_ACTION_PATH/dist/src/cli/main.js" check \
    --repo "$GITHUB_WORKSPACE" \
    --baseline "$BASELINE" \
    --candidate "$CANDIDATE" \
    --format json > "$REPORT_FILE"
fi

exit $status
