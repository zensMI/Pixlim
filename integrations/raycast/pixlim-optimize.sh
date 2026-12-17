#!/usr/bin/env bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Optimize Image with Pixlim
# @raycast.mode compact

# Optional parameters:
# @raycast.icon 🖼️
# @raycast.packageName Pixlim
# @raycast.argument1 { "type": "text", "placeholder": "Image or folder path" }
# @raycast.argument2 { "type": "dropdown", "placeholder": "Format", "optional": true, "data": [{"title": "WebP", "value": "webp"}, {"title": "AVIF", "value": "avif"}, {"title": "JPEG", "value": "jpeg"}, {"title": "PNG", "value": "png"}] }
# @raycast.argument3 { "type": "text", "placeholder": "Quality (1-100, default 82)", "optional": true }

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLI="${PIXLIM_CLI:-${SCRIPT_DIR}/../../cli/pixlim-cli.js}"

INPUT_PATH="${1:-}"
FORMAT="${2:-webp}"
QUALITY="${3:-82}"

# Raycast does not expand "~" in text arguments.
case "${INPUT_PATH}" in
  "~/"*) INPUT_PATH="${HOME}/${INPUT_PATH#"~/"}" ;;
esac

if [[ -z "${INPUT_PATH}" ]]; then
  echo "Error: image path is required" >&2
  exit 1
fi

case "${FORMAT}" in
  webp | avif | jpeg | png | original) ;;
  jpg) FORMAT="jpeg" ;;
  *)
    echo "Error: unsupported format '${FORMAT}'" >&2
    exit 1
    ;;
esac

if ! [[ "${QUALITY}" =~ ^[0-9]+$ ]] || (( QUALITY < 1 || QUALITY > 100 )); then
  echo "Error: quality must be an integer between 1 and 100" >&2
  exit 1
fi

if [[ ! -e "${INPUT_PATH}" ]]; then
  echo "Error: path not found: ${INPUT_PATH}" >&2
  exit 1
fi

node "${CLI}" --format "${FORMAT}" --quality "${QUALITY}" -- "${INPUT_PATH}"
