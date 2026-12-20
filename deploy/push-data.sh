#!/bin/sh
# One-off from your laptop: copy only the scrub data to the server. Usage: deploy/push-data.sh SERVER_IP
set -e
cd "$(dirname "$0")/.."
rsync -avz --progress data/oracle.json data/palette.json data/snapshots data/heat "deploy@$1:/srv/rplace/data/"
