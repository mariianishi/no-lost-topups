#!/usr/bin/env bash
# Checks task-list.json against the rules in docs/process/task-list.md.
#
# Usage: ./scripts/check-task-list.sh [base-ref]
#   base-ref  git ref to compare with, default HEAD.
#             It checks that old entries were not deleted or rewritten,
#             and that every state change is reachable by allowed transitions.
#
# Needs: jq, git. Exit code 0 means no problem found, 1 means problems were printed.

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

FILE="task-list.json"
BASE_REF="${1:-HEAD}"

command -v jq >/dev/null 2>&1 || { echo "ERROR: jq is not installed" >&2; exit 1; }

[ -f "$FILE" ] || { echo "ERROR: $FILE does not exist" >&2; exit 1; }
jq -e 'type == "array"' "$FILE" >/dev/null 2>&1 \
  || { echo "ERROR: $FILE is not a valid JSON array" >&2; exit 1; }

base_json="[]"
if git cat-file -e "${BASE_REF}:${FILE}" 2>/dev/null; then
  base_json="$(git show "${BASE_REF}:${FILE}")"
fi

problems="$(jq -r --argjson base "$base_json" '
  def categories: ["foundation","operator","api","reconciliation","web","integration","load","delivery"];
  def types: ["feature","bug","test","chore"];
  def states: ["planned","active","in_review","blocked","failed","done","cancelled"];
  def allowed($from): {
    "planned":   ["active","blocked","cancelled"],
    "active":    ["in_review","blocked","cancelled"],
    "in_review": ["done","failed","blocked"],
    "blocked":   ["active","cancelled"],
    "done":      [],
    "failed":    [],
    "cancelled": []
  }[$from];
  # States reachable from $from in one or more allowed steps.
  # Commits happen only when a task passes, so the file may move several steps since the last commit.
  def reachable($from):
    {seen: [], todo: allowed($from)}
    | until(.todo | length == 0;
        .todo[0] as $s | .todo |= .[1:]
        | if (.seen | index($s)) != null then . else .seen += [$s] | .todo += allowed($s) end)
    | .seen;
  def nonempty_string: type == "string" and (gsub("\\s"; "") | length) > 0;
  def nonempty_list: type == "array" and length > 0 and all(.[]; nonempty_string);
  # A backlog entry is not detailed yet: empty verification, empty criteria, no depends_on.
  def is_backlog: .verification == "" and .criteria == {} and (has("depends_on") | not);

  # A task counts as done when it is done, or failed and fixed by a done bug task (chain followed).
  def counts_done($all; $id):
    ($all | map(select(.id == $id)) | first) as $t
    | if $t == null then false
      elif $t.state == "done" then true
      elif $t.state == "failed" then
        ($all | map(select(.fixes? == $id)) | any(.[]; counts_done($all; .id)))
      else false end;

  . as $all
  | [
      # file level
      (if (map(.id) | length) != (map(.id) | unique | length) then "duplicate ids" else empty end),
      (if ($all | map(select(.state == "active" or .state == "in_review")) | length) > 1
        then "more than one task is active or in_review" else empty end),

      # entry level
      ($all[] | . as $e | ($e.id // "<no id>") as $id |
        (
          ( ["id","type","category","behavior","verification","criteria","state","evidence"]
            | map(. as $k | select($e | has($k) | not)) | map("\($id): missing field \(.)") | .[] ),
          (if ($e.id? | type) == "string" and ($e.id | test("^T[0-9]+$") | not) then "\($id): id must be T and a number" else empty end),
          (if ($e.type? | IN(types[])) | not then "\($id): invalid type" else empty end),
          (if ($e.category? | IN(categories[])) | not then "\($id): invalid category" else empty end),
          (if ($e.state? | IN(states[])) | not then "\($id): invalid state" else empty end),
          (if ($e.behavior? | nonempty_string) | not then "\($id): behavior is empty"
           elif ($e.behavior | [splits("\\s+")] | map(select(length > 0)) | length) > 30
             then "\($id): behavior has more than 30 words" else empty end),
          (if ($e.criteria? | type) != "object" then "\($id): criteria must be an object"
           elif ($e.state? | IN("planned","cancelled")) and ($e | is_backlog) then empty
           elif $e.state? == "planned" and ($e.verification? == "" or $e.criteria? == {})
             then "\($id): a planned task has both verification and criteria empty (backlog) or both filled in (detailed)"
           else
             (if ($e.verification? | nonempty_string) | not then "\($id): verification is empty" else empty end),
             (("acceptance","scope","rubric") as $k
              | if ($e.criteria[$k]? | nonempty_list) | not then "\($id): criteria.\($k) is empty or not a list of strings" else empty end),
             (if ($e.criteria.acceptance? | type) == "array" and ($e.criteria.acceptance | length) > 5
                then "\($id): criteria.acceptance has more than 5 items" else empty end)
           end),
          (if ($e.evidence? | type) != "string" then "\($id): evidence must be a string"
           elif ($e.state? | IN("planned","active","in_review")) and ($e.evidence | length) > 0
             then "\($id): evidence must be empty while \($e.state)"
           elif ($e.state? | IN("blocked","failed","done","cancelled")) and (($e.evidence | gsub("\\s"; "") | length) == 0)
             then "\($id): evidence is required when \($e.state)"
           else empty end),
          (if $e.type? == "bug" and ($e | has("fixes")) then
             ($all | map(select(.id == $e.fixes)) | first) as $f
             | if $f == null then "\($id): fixes points to \($e.fixes), which does not exist"
               elif $f.state != "failed" then "\($id): fixes points to \($e.fixes), which is not failed"
               else empty end
           elif ($e | has("fixes")) then "\($id): only a bug task may have fixes" else empty end),
          (if ($e | has("depends_on")) then
             if ($e.depends_on | type) != "array" then "\($id): depends_on must be a list of ids"
             else $e.depends_on[] as $d
               | if $d == $id then "\($id): depends on itself"
                 elif ($all | map(.id) | index($d)) == null then "\($id): depends_on \($d), which does not exist"
                 else empty end
             end
           else empty end),
          (if ($e.state? | IN("active","in_review","done")) and ($e | has("depends_on")) and ($e.depends_on | type) == "array" then
             $e.depends_on[] as $d
             | if ($all | map(.id) | index($d)) != null and (counts_done($all; $d) | not)
               then "\($id): is \($e.state) but depends on \($d), which is not done" else empty end
           else empty end)
        )
      ),

      # compared with the base ref
      ($base[] | . as $b |
        ($all | map(select(.id == $b.id)) | first) as $n |
        if $n == null then "\($b.id): was deleted, entries are never deleted"
        else
          (
            # Detail mode may fill in verification, criteria and depends_on of a planned backlog entry, once.
            (if $b.state == "planned" and ($b | is_backlog)
               then ["state","evidence","verification","criteria","depends_on"]
               else ["state","evidence"] end) as $free
            | ( ($b | delpaths($free | map([.]))) != ($n | delpaths($free | map([.]))) )
            as $changed
            | if $changed then "\($b.id): fields other than \($free | join(", ")) changed" else empty end
          ),
          (if $b.state != $n.state and (reachable($b.state) | index($n.state)) == null
             then "\($b.id): state changed from \($b.state) to \($n.state), which no chain of allowed transitions reaches" else empty end),
          (if $b.state == $n.state and $b.evidence != $n.evidence and ($b.state | IN("failed","done","cancelled"))
             then "\($b.id): evidence of a \($b.state) task must not change" else empty end)
        end
      )
    ] | .[]
' "$FILE")"

if [ -n "$problems" ]; then
  printf 'task-list.json has problems:\n%s\n' "$problems" >&2
  exit 1
fi

echo "task-list.json is valid ($(jq 'length' "$FILE") entries, compared with ${BASE_REF})"
