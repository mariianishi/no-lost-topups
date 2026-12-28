#!/usr/bin/env bash
# Checks that no Markdown file is longer than 150 lines.
# A longer file is split into linked files, and no content is deleted.
#
# Usage: ./scripts/check-md-lines.sh
#
# Checks tracked files and new files that git does not ignore.
# Needs: git, awk. Exit code 0 means no problem found, 1 means problems were printed.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

LIMIT=150

checked=0
too_long=0
while IFS= read -r -d '' file; do
  # A file that is deleted but still in the index.
  [ -f "$file" ] || continue
  checked=$((checked + 1))
  # awk counts a last line that has no newline, and "wc -l" does not.
  lines=$(awk 'END { print NR }' "$file")
  if [ "$lines" -gt "$LIMIT" ]; then
    echo "ERROR: $file has $lines lines, the limit is $LIMIT" >&2
    too_long=$((too_long + 1))
  fi
done < <(git ls-files -z --cached --others --exclude-standard -- '*.md')

if [ "$checked" -eq 0 ]; then
  echo "ERROR: found no Markdown file to check" >&2
  exit 1
fi
if [ "$too_long" -gt 0 ]; then
  echo "$too_long of $checked Markdown files are over $LIMIT lines" >&2
  exit 1
fi
echo "All $checked Markdown files have at most $LIMIT lines"
