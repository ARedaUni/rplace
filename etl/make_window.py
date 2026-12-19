"""First 30 min of shard0 -> data/window.csv (replayer input) + data/oracle.json (expected answer).

usage: .venv/bin/python -I etl/make_window.py
"""
import json
import duckdb

BUCKET_MS, WINDOW_MIN, GRID, CELL = 300_000, 30, 40, 50
con = duckdb.connect()
con.sql(f"""
create view w as
select epoch_ms(ts) ts_ms, user_id, x, y, color,
       (y // {CELL}) * {GRID} + (x // {CELL}) cell,
       epoch_ms(ts) // {BUCKET_MS} bucket
from read_parquet('data/parquet/shard0.parquet')
where epoch_ms(ts) < (select (min(epoch_ms(ts)) // {BUCKET_MS}) * {BUCKET_MS} + {WINDOW_MIN * 60_000} from read_parquet('data/parquet/shard0.parquet'))
""")
con.sql("copy (select ts_ms, user_id, x, y, color from w order by ts_ms) to 'data/window.csv' (format csv, header false, quote '')")

oracle = {}
for b, c, n in con.sql("select bucket, cell, count(*) from w group by all").fetchall():
    oracle.setdefault(str(b), {"cells": {}, "top": []})["cells"][str(c)] = n
# count desc, then user asc: ties are the norm (5-min cooldown), so the tie-break is part of the contract
for b, u, n in con.sql("""
  select bucket, user_id, n from (
    select bucket, user_id, count(*) n,
           row_number() over (partition by bucket order by count(*) desc, user_id asc) r
    from w group by bucket, user_id) where r <= 20 order by bucket, r""").fetchall():
    oracle[str(b)]["top"].append([u, n])
json.dump(oracle, open("data/oracle.json", "w"))

# canvas: palette index = position+1 (0 = never placed, drawn white); last write per pixel wins
palette = [r[0] for r in con.sql("select distinct color from read_parquet('data/parquet/shard0.parquet') order by 1").fetchall()]
json.dump(palette, open("data/palette.json", "w"))
canvas = bytearray(2000 * 2000)
for x, y, c in con.sql("select x, y, arg_max(color, ts_ms) from w group by x, y").fetchall():
    canvas[y * 2000 + x] = palette.index(c) + 1
open("data/canvas.bin", "wb").write(canvas)
print("events", con.sql("select count(*) from w").fetchall()[0][0], "buckets", len(oracle))
