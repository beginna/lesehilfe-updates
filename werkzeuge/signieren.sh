#!/usr/bin/env bash
# Aufruf: signieren.sh <Zielordner>. Zugangsdaten kommen nur aus der Umgebung, nie in Dateien schreiben.
set -euo pipefail
if [[ -z "${WEB_EXT_API_KEY:-}" || -z "${WEB_EXT_API_SECRET:-}" ]]; then
  echo "::error::Die Secrets AMO_JWT_ISSUER und AMO_JWT_SECRET fehlen in den Einstellungen dieses Projekts." >&2
  exit 1
fi
hier="$(cd "$(dirname "$0")" && pwd)"
# "unlisted": nur signieren, nicht im Katalog veröffentlichen
"$hier/node_modules/.bin/web-ext" sign --channel unlisted --no-input --no-config-discovery \
  --source-dir "$hier/../erweiterung" --artifacts-dir "$1" --approval-timeout 1800000 \
  --amo-base-url "${AMO_BASE_URL:-https://addons.mozilla.org/api/v5/}"
dateien=("$1"/*.xpi)
[[ ${#dateien[@]} -eq 1 && -f "${dateien[0]}" ]] || { echo "::error::Keine eindeutige signierte Datei erhalten." >&2; exit 1; }
