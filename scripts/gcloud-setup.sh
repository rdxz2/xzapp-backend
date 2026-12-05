#!/usr/bin/env bash
# One-time setup of the gcloud CLI and Application Default Credentials (ADC) for this repo only.
#
# Everything is stored in .config/gcloud inside this repo (gitignored, dockerignored, gcloudignored), so this folder
# signs in with your personal Google account while the rest of the machine keeps its own config (~/.config/gcloud).
# No service account key anywhere: the backend reads the ADC file written here, because docker-compose.yml and the
# Makefile set CLOUDSDK_CONFIG to this folder.
#
# Usage: scripts/gcloud-setup.sh <project-id>
# Re-run it to switch account or refresh expired credentials.
set -euo pipefail

PROJECT_ID="${1:?Usage: scripts/gcloud-setup.sh <project-id>}"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export CLOUDSDK_CONFIG="$REPO_DIR/.config/gcloud"

# Credentials live here: readable by you only
mkdir -p "$CLOUDSDK_CONFIG"
chmod 700 "$REPO_DIR/.config" "$CLOUDSDK_CONFIG"

echo "gcloud config folder: $CLOUDSDK_CONFIG"
echo "Pick your PERSONAL Google account in both browser sign-ins."

# 1. gcloud CLI credentials (make deploy, gcloud storage commands)
gcloud auth login
gcloud config set project "$PROJECT_ID"

# 2. ADC for the backend (Cloud Storage, later the Places API). The quota project is the project billed for API calls
#    made with your user credentials.
gcloud auth application-default login
gcloud auth application-default set-quota-project "$PROJECT_ID"

# 3. Check
gcloud auth list
gcloud auth application-default print-access-token > /dev/null
echo "ADC OK: $CLOUDSDK_CONFIG/application_default_credentials.json"
