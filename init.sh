#!/usr/bin/env bash
# Prepares the project for work: checks tools, creates .env from .env.example,
# installs dependencies, starts Postgres and sets up its databases (pnpm run db:setup),
# then starts every other service defined in the Docker Compose file, and waits until
# each one is healthy (or running, if it has no health check).
#
# Usage: ./init.sh
# Settings (environment variables):
#   WAIT_SECONDS   default 60, how long to wait for the services

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

WAIT_SECONDS="${WAIT_SECONDS:-60}"

step() { printf '\n==> %s\n' "$1"; }
fail() { printf 'ERROR: %s\n' "$1" >&2; exit 1; }

require() {
  command -v "$1" >/dev/null 2>&1 || fail "$1 is not installed"
}

step "Checking tools"
require node
require pnpm
echo "node $(node --version), pnpm $(pnpm --version)"

step "Environment file"
if [ -f .env ]; then
  echo ".env exists."
elif [ -f .env.example ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Edit it if you need other values. It is ignored by git."
else
  echo "No .env.example yet, skipping."
fi

step "Installing dependencies"
if [ -f package.json ]; then
  if [ -f pnpm-lock.yaml ]; then
    pnpm install --frozen-lockfile
  else
    pnpm install
  fi
else
  echo "No package.json yet, skipping."
fi

step "Starting the stack"
if [ -f docker-compose.yml ] || [ -f compose.yml ]; then
  require docker
  docker compose version >/dev/null 2>&1 || fail "docker compose is not available"
  docker info >/dev/null 2>&1 || fail "the Docker daemon is not running"
  # Postgres first, so the databases are ready before the other services start.
  docker compose up -d --wait --wait-timeout "$WAIT_SECONDS" postgres \
    || fail "postgres did not become healthy within ${WAIT_SECONDS}s, see the error above and: docker compose logs postgres"
  step "Setting up the databases"
  pnpm run db:setup || fail "the database setup failed, see the error above"
  step "Starting the other services"
  docker compose up -d --build --wait --wait-timeout "$WAIT_SECONDS" \
    || fail "a service did not become healthy within ${WAIT_SECONDS}s, see: docker compose logs"
  docker compose ps
else
  echo "No docker-compose.yml yet, nothing to start."
fi

step "Ready"
