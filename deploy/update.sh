#!/usr/bin/env bash
# Redeploy latest code on the VM:  ssh vm 'cd app && ./deploy/update.sh'
set -euo pipefail
git pull --ff-only
sudo docker compose --profile infra up -d --build --wait
