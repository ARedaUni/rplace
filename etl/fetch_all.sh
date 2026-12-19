#!/usr/bin/env bash
# Download + convert all 79 shards (00..78), one at a time. Resumable: re-run it and finished work is skipped.
# usage: etl/fetch_all.sh   (from the rplace/ directory)   output: data/parquet/shard<N>.parquet
set -euo pipefail

BASE=https://placedata.reddit.com/data/canvas-history/2022_place_canvas_history-0000000000
mkdir -p data/raw data/parquet

for n in $(seq 0 78); do
  pad=$(printf "%02d" "$n")
  gz="data/raw/2022_place_canvas_history-0000000000${pad}.csv.gzip"
  out="data/parquet/shard${n}.parquet"

  if [ -f "$out" ]; then echo "shard $n: parquet exists, skip"; continue; fi

  if [ ! -f "$gz" ]; then
    echo "shard $n: downloading"
    # .part + mv so an interrupted download is never mistaken for a finished one; -C - resumes it
    curl -fsS -C - -o "$gz.part" "${BASE}${pad}.csv.gzip"
    mv "$gz.part" "$gz"
  fi

  echo "shard $n: converting"
  # write to .tmp then mv for the same reason
  .venv/bin/python -I etl/to_parquet.py "$out.tmp" "$gz"
  mv "$out.tmp" "$out"
done
echo "ALL DONE"
