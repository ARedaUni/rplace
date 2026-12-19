"""Full-data answer key from data/events.parquet -> data/{oracle.json,canvas.bin,palette.json}.

oracle.json = {bucket: {"cells": {cell: count}}}. Top-20 users is parked (see events.parquet uid to revive).
usage: .venv/bin/python -I etl/make_oracle.py
"""
import json
import os
import duckdb

BUCKET_MS, GRID, CELL, SIZE = 300_000, 40, 50, 2000
OUT = "data"
os.makedirs(OUT, exist_ok=True)
con = duckdb.connect()
ev = "read_parquet('data/events.parquet')"

total = con.sql(f"select count(*) from {ev}").fetchall()[0][0]

oracle = {}
for b, c, n in con.sql(f"""select epoch_ms(ts) // {BUCKET_MS} b, (y // {CELL}) * {GRID} + (x // {CELL}) c, count(*)
                          from {ev} group by all order by b, c""").fetchall():
    oracle.setdefault(str(b), {"cells": {}})["cells"][str(c)] = n
assert sum(n for v in oracle.values() for n in v["cells"].values()) == total, "cell counts must add up to every event"
json.dump(oracle, open(f"{OUT}/oracle.json", "w"))

# palette index = position+1 (0 = never placed, drawn white). Sorted, so reruns give the same indices.
palette = [r[0] for r in con.sql(f"select distinct color from {ev} order by 1").fetchall()]
index = {c: i + 1 for i, c in enumerate(palette)}
json.dump(palette, open(f"{OUT}/palette.json", "w"))

# last write per pixel wins; (ts, uid) is the replay order for one pixel, so ties on ts resolve the same way
canvas = bytearray(SIZE * SIZE)
for x, y, c in con.sql(f"select x, y, arg_max(color, struct_pack(t := ts, u := uid)) from {ev} group by x, y").fetchall():
    canvas[y * SIZE + x] = index[c]
open(f"{OUT}/canvas.bin", "wb").write(canvas)

print(f"events={total} buckets={len(oracle)} palette={len(palette)} pixels_placed={SIZE * SIZE - canvas.count(0)}")
