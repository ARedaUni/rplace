"""Convert r/place CSV shards to one time-sorted Parquet file.

usage: .venv/bin/python -I etl/to_parquet.py OUT.parquet SHARD.csv.gzip [SHARD ...]
"""
import sys
import duckdb

out, shards = sys.argv[1], sys.argv[2:]

# ponytail: explicit compression/dialect because DuckDB doesn't recognise the ".gzip" extension.
src = """read_csv({files}, compression='gzip', header=true, delim=',', quote='"', escape='"',
  columns={{'timestamp':'VARCHAR','user_id':'VARCHAR','pixel_color':'VARCHAR','coordinate':'VARCHAR'}})""".format(files=shards)

con = duckdb.connect()
total = con.sql(f"select count(*) from {src}").fetchall()[0][0]

# ponytail: only "x,y" rows handled; rectangle/circle moderator rows (D-3) are dropped by the filter
# and counted below so the gap is visible, not silent.
con.sql(f"""
copy (
  select replace(timestamp, ' UTC', '')::TIMESTAMP as ts,  -- fractional seconds vary: none, .64, .577
         user_id,
         pixel_color as color,
         split_part(coordinate, ',', 1)::SMALLINT as x,
         split_part(coordinate, ',', 2)::SMALLINT as y
  from {src}
  where length(coordinate) - length(replace(coordinate, ',', '')) = 1
  order by ts
) to '{out}' (format parquet, compression zstd)
""")

kept = con.sql(f"select count(*) from read_parquet('{out}')").fetchall()[0][0]
print(f"csv rows={total} kept={kept} dropped_non_xy={total - kept}")
assert kept > 0
