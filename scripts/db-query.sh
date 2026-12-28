#!/bin/sh
# Queries Postgres in the stack as agent_readonly.
# It is the pre-approved query command of agents, and it checks its arguments after the shell
# has expanded them.
set -eu

usage() {
  echo 'Usage: ./scripts/db-query.sh <store|store_test> "<sql>"' >&2
  exit 2
}

[ "$#" -eq 2 ] || usage
case "$1" in
  store | store_test) ;;
  *) usage ;;
esac
# A backslash starts a psql command, which can change the user or run a shell.
case "$2" in
  *\\*)
    echo 'Refused: a backslash in the SQL' >&2
    exit 2
    ;;
esac

cd "$(dirname "$0")/.."
exec docker compose exec -T postgres psql -X -U agent_readonly -d "$1" -c "$2"
