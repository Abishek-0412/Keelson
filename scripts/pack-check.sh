#!/usr/bin/env bash
# Packs throughline-mcp, installs the tarball in an empty temp project and drives the installed CLI.
# Nothing is published.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

npm pack -w throughline-mcp --pack-destination "$work" --silent >/dev/null
cd "$work"
npm init -y >/dev/null
npm install --silent ./throughline-mcp-*.tgz "@modelcontextprotocol/sdk@$(node -p "require('$root/node_modules/@modelcontextprotocol/sdk/package.json').version")"
mkdir proj
out="$(node "$root/scripts/pack-check.mjs" "$work/node_modules/.bin/throughline-mcp" "$work/proj")"
echo "$out"
grep -q 'as proposed: Tarball works' <<<"$out"
[ "$(stat -c %a proj/.throughline/memory.json)" = 600 ]
echo "pack check passed"
