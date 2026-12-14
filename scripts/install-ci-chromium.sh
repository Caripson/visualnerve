#!/usr/bin/env bash
set -euo pipefail

# Playwright's Ubuntu libraries come from the Ubuntu archive. The Microsoft
# feed on the hosted runner can fail apt's index refresh before they install.
microsoft_source=/etc/apt/sources.list.d/microsoft-prod.list
if [[ -f "$microsoft_source" ]]; then
  saved_source="${RUNNER_TEMP:?}/microsoft-prod.list"
  sudo mv -- "$microsoft_source" "$saved_source"
  trap 'sudo mv -- "$saved_source" "$microsoft_source"' EXIT
fi

npx playwright install --with-deps chromium
