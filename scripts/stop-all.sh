#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/preview-run.sh
source "$(dirname "$(realpath "${BASH_SOURCE[0]}")")/preview-run.sh"
result=0
stop_preview nairobi || result=1
stop_preview pakistan || result=1
stop_payment || result=1
exit "$result"
