#!/bin/sh
# Rebuild src/connections/data.json from every research batch that has an independent check.
cd "$(dirname "$0")" || exit 1
set --
for c in money.check.json partner.check.json $(ls *.check.json | grep -v -e '^money' -e '^partner'); do set -- "$@" "${c%.check.json}.json" "$c"; done
python3 build_links.py "$@"
