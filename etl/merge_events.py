"""Merge per-shard Parquet files into one time-sorted events file with integer user ids.

usage: .venv/bin/python -I etl/merge_events.py OUT_DIR SHARD.parquet [SHARD.parquet ...]
writes: OUT_DIR/events.parquet (ts, uid, color, x, y)   OUT_DIR/users.parquet (uid, user_id)
"""
import os
import sys
import duckdb

out_dir, shards = sys.argv[1], sys.argv[2:]
os.makedirs(out_dir, exist_ok=True)
events, users = f"{out_dir}/events.parquet", f"{out_dir}/users.parquet"

con = duckdb.connect()
con.sql(f"set temp_directory='{out_dir}/duckdb_tmp'")  # joins over 160M rows may spill to disk
src = f"read_parquet({shards})"

# Order check: shards must be chronological. Overlap is tolerated (the global sort fixes it) but reported.
spans = [con.sql(f"select min(ts), max(ts), count(*) from read_parquet('{s}')").fetchall()[0] for s in shards]
overlaps = [i for i in range(1, len(spans)) if spans[i][0] < spans[i - 1][1]]
total = sum(s[2] for s in spans)
print(f"shards={len(shards)} rows={total} span={spans[0][0]}..{spans[-1][1]} overlapping_with_previous={overlaps}")

# ponytail: uid = rank of the hash string, so reruns give the same ids; no first-seen order
con.sql(f"create table u as select user_id, row_number() over (order by user_id)::INTEGER as uid "
        f"from (select distinct user_id from {src})")

# ponytail: ties on ts broken by x,y,uid so the replay order is the same every run
con.sql(f"""copy (
  select s.ts, u.uid, s.color, s.x, s.y from {src} s join u using (user_id)
  order by s.ts, s.x, s.y, u.uid
) to '{events}.tmp' (format parquet, compression zstd)""")
con.sql(f"copy (select uid, user_id from u order by uid) to '{users}.tmp' (format parquet, compression zstd)")

kept = con.sql(f"select count(*) from read_parquet('{events}.tmp')").fetchall()[0][0]
assert kept == total, f"row count changed in merge: {total} -> {kept}"
os.replace(f"{events}.tmp", events)
os.replace(f"{users}.tmp", users)
print(f"events={kept} users={con.sql('select count(*) from u').fetchall()[0][0]} "
      f"events_mb={os.path.getsize(events) / 1e6:.1f} users_mb={os.path.getsize(users) / 1e6:.1f}")
