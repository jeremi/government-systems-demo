#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/preview-run.sh
source "$(dirname "$(realpath "${BASH_SOURCE[0]}")")/preview-run.sh"
start_preview pakistan
