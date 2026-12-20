#!/bin/sh
# One-off from your laptop: copy only the runtime data (~2.6 GB) to the server. Usage: deploy/push-data.sh SERVER_IP
set -e
cd "$(dirname "$0")/.."
rsync -avz --progress data/events.parquet data/oracle.json data/canvas.bin data/palette.json data/snapshots data/heat "deploy@$1:/srv/rplace/data/"
