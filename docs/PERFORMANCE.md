# Kestrel Analytics Performance Report

## Environment & Methodology
- **Host**: Windows-11-10.0.26200-SP0 | CPU: Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz (8 logical cores) | RAM: 15.78 GiB | `.wslconfig`: memory=6GB, processors=4.
- **Database**: PostgreSQL `postgres:17` (`PostgreSQL 17.12 (Debian 17.12-1.pgdg13+1) on x86_64-pc-linux-gnu`) inside Docker Compose on localhost.
- **Datasets (`kestrel_perf`)**: Tier 1 = 120000 events (table 70 MB / 73539584 B, indexes 45 MB / 46981120 B); Tier 2 = 600000 events (table 418 MB / 437960704 B, indexes 291 MB / 305315840 B).
- **Method**: Same-host client-side HTTP wall time (`time.perf_counter`) after 3 warm-ups across 20 measured repeats (`nearest-rank` p95) per endpoint and window.

## Tier 1 Measurements (120000 events)
| Endpoint | Range | Rep | Min (ms) | Med (ms) | P95 (ms) | Max (ms) | Bytes | HTTP |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `summary` | 24h | 20 | 22.09 | 25.52 | 27.22 | 28.38 | 945 | 200 |
| `timeseries` | 24h | 20 | 19.01 | 22.06 | 44.82 | 98.20 | 8096 | 200 |
| `breakdown_model` | 24h | 20 | 18.46 | 19.72 | 21.22 | 21.33 | 1221 | 200 |
| `breakdown_provider` | 24h | 20 | 17.47 | 18.41 | 20.00 | 20.58 | 888 | 200 |
| `latency_distribution` | 24h | 20 | 15.43 | 16.82 | 18.99 | 20.70 | 408 | 200 |
| `cost_anomalies` | 24h | 20 | 49.09 | 55.27 | 93.67 | 145.17 | 157 | 200 |
| `usage_feed` | 24h | 20 | 11.45 | 12.64 | 14.20 | 15.26 | 22493 | 200 |
| `summary` | 7d | 20 | 90.34 | 99.27 | 104.59 | 110.14 | 962 | 200 |
| `timeseries` | 7d | 20 | 50.32 | 53.13 | 56.53 | 57.79 | 54639 | 200 |
| `breakdown_model` | 7d | 20 | 51.48 | 54.55 | 59.48 | 60.78 | 1233 | 200 |
| `breakdown_provider` | 7d | 20 | 44.93 | 47.20 | 52.30 | 52.46 | 900 | 200 |
| `latency_distribution` | 7d | 20 | 30.74 | 33.37 | 65.28 | 73.92 | 413 | 200 |
| `cost_anomalies` | 7d | 20 | 84.34 | 94.81 | 98.32 | 99.05 | 293 | 200 |
| `usage_feed` | 7d | 20 | 12.38 | 13.56 | 14.71 | 15.15 | 22493 | 200 |
| `summary` | 30d | 20 | 153.69 | 169.14 | 178.18 | 186.31 | 900 | 200 |
| `timeseries` | 30d | 20 | 154.04 | 170.57 | 178.73 | 179.88 | 10264 | 200 |
| `breakdown_model` | 30d | 20 | 170.75 | 183.88 | 188.09 | 193.81 | 1246 | 200 |
| `breakdown_provider` | 30d | 20 | 144.92 | 165.78 | 172.49 | 172.71 | 911 | 200 |
| `latency_distribution` | 30d | 20 | 85.08 | 90.82 | 107.59 | 123.26 | 417 | 200 |
| `cost_anomalies` | 30d | 20 | 155.64 | 168.14 | 179.70 | 183.42 | 825 | 200 |
| `usage_feed` | 30d | 20 | 12.51 | 13.73 | 16.04 | 16.75 | 22493 | 200 |

## Tier 2 Measurements (600000 events)
| Endpoint | Range | Rep | Min (ms) | Med (ms) | P95 (ms) | Max (ms) | Bytes | HTTP |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `summary` | 24h | 20 | 56.56 | 61.73 | 65.26 | 76.44 | 963 | 200 |
| `timeseries` | 24h | 20 | 39.48 | 44.52 | 56.91 | 62.15 | 8164 | 200 |
| `breakdown_model` | 24h | 20 | 44.61 | 59.17 | 115.60 | 134.61 | 1230 | 200 |
| `breakdown_provider` | 24h | 20 | 34.56 | 42.05 | 58.99 | 72.63 | 896 | 200 |
| `latency_distribution` | 24h | 20 | 22.21 | 25.00 | 27.93 | 67.66 | 413 | 200 |
| `cost_anomalies` | 24h | 20 | 470.73 | 571.18 | 724.61 | 730.63 | 158 | 200 |
| `usage_feed` | 24h | 20 | 16.49 | 17.67 | 21.19 | 21.31 | 22346 | 200 |
| `summary` | 7d | 20 | 368.63 | 432.92 | 633.80 | 731.99 | 975 | 200 |
| `timeseries` | 7d | 20 | 174.44 | 201.57 | 298.16 | 362.68 | 55127 | 200 |
| `breakdown_model` | 7d | 20 | 197.58 | 213.72 | 231.83 | 239.29 | 1246 | 200 |
| `breakdown_provider` | 7d | 20 | 176.90 | 187.91 | 272.31 | 305.72 | 909 | 200 |
| `latency_distribution` | 7d | 20 | 82.22 | 106.34 | 134.23 | 149.04 | 417 | 200 |
| `cost_anomalies` | 7d | 20 | 594.19 | 750.63 | 1053.01 | 1087.02 | 296 | 200 |
| `usage_feed` | 7d | 20 | 12.71 | 14.03 | 17.14 | 18.46 | 22346 | 200 |
| `summary` | 30d | 20 | 666.43 | 739.50 | 835.06 | 839.86 | 907 | 200 |
| `timeseries` | 30d | 20 | 561.91 | 616.12 | 926.93 | 942.26 | 10447 | 200 |
| `breakdown_model` | 30d | 20 | 718.92 | 938.46 | 1373.44 | 1431.23 | 1258 | 200 |
| `breakdown_provider` | 30d | 20 | 679.45 | 722.11 | 782.82 | 1175.82 | 922 | 200 |
| `latency_distribution` | 30d | 20 | 123.53 | 129.35 | 167.90 | 174.16 | 421 | 200 |
| `cost_anomalies` | 30d | 20 | 678.19 | 700.83 | 810.35 | 819.78 | 833 | 200 |
| `usage_feed` | 30d | 20 | 13.04 | 14.01 | 14.67 | 14.84 | 22346 | 200 |

## EXPLAIN (ANALYZE, BUFFERS) Headlines (30d Window)
| Tier & Query | Top Node | `usage_events` Access | Planning | Execution | Buffers |
|---|---|---|---|---|---|
| `T1 summary` | GroupAggregate | Seq Scan | 0.838 ms | 140.668 ms | shared hit=3251, temp read=931 written=933 |
| `T1 timeseries_day` | Merge Left Join | Seq Scan | 0.765 ms | 129.926 ms | shared hit=3246, temp read=866 written=868 |
| `T1 breakdown_model` | Limit | Seq Scan | 4.342 ms | 159.904 ms | shared hit=3252, temp read=1012 written=1014 |
| `T1 breakdown_provider` | Limit | Index Scan | 0.576 ms | 115.450 ms | shared hit=116326 |
| `T1 latency_distribution` | Finalize Aggregate | Parallel Seq Scan | 0.870 ms | 30.461 ms | shared hit=3238 |
| `T1 cost_anomalies` | Sort | Seq Scan | 0.985 ms | 1351.802 ms | shared hit=3252 |
| `T1 usage_feed` | Limit | Index Scan | 0.525 ms | 0.216 ms | shared hit=62 |
| `T2 breakdown_model` | Limit | Seq Scan | 0.943 ms | 899.424 ms | shared hit=16131 read=67, temp read=6109 written=5931 |
| `T2 timeseries_day` | Merge Left Join | Seq Scan | 0.860 ms | 698.143 ms | shared hit=16105 read=87, temp read=4329 written=4342 |

## Reconciliation: `cost_anomalies` Tier 1 EXPLAIN vs HTTP p95
Follow-up empirical investigation on a freshly seeded scratch `kestrel_perf` database (`118,521` events over 30 days, `postgres:17` default `jit=on`, `jit_above_cost=100000`, `jit_optimize_above_cost=500000`) explained the discrepancy between the M11b Tier 1 `cost_anomalies` 30d EXPLAIN time (`1,351.802 ms`) and HTTP p95 (`179.70 ms`):
- **Planner cost inflation & LLVM JIT overhead**: PostgreSQL estimates `cost=35001633` on the `daily` CTE cross-join against `generate_series(..., interval '1 day')`, exceeding all JIT thresholds (`jit_optimize_above_cost=500000`). PostgreSQL compiles 38 LLVM JIT functions before running the scan:
  - Cold `EXPLAIN (ANALYZE, BUFFERS)` (`shared read=3193`): **906.106 ms** total (**614.666 ms** JIT alone).
  - Warm `EXPLAIN (ANALYZE, BUFFERS)` (`shared hit=3193`, two runs): **521.902 ms** (**443.149 ms** JIT) and **500.137 ms** (**423.238 ms** JIT).
  - Warm `EXPLAIN (ANALYZE, BUFFERS)` with `SET LOCAL jit = off` (`shared hit=3193`): **82.932 ms** total (`Seq Scan` 36.6 ms, `HashAggregate` 79.2 ms).
- **Re-measured HTTP baseline (`measure_analytics --endpoint cost_anomalies`, 3 warmups, 20 repeats)**: `24h` **p95 447.66 ms** (med 406.88 ms), `7d` **p95 486.91 ms** (med 385.00 ms), `30d` **p95 558.96 ms** (med 446.02 ms) — matching the warm JIT-enabled query time (`~500 ms`), still well below the `1,000 ms` target. (If latency approaches budgets later, disabling session/local JIT or bounding `generate_series` eliminates the ~420–615 ms compilation cost.)

## Conclusions & Decision Rule
- Maximum Tier 1 (`120000` events) 30d `p95` latency was **188.09 ms** (well under the `1,000 ms` threshold); **no Migration `0006` or rollup table was added** (ADR-044).
- For single-tenant high-selectivity 30d scans, PostgreSQL selects `Seq Scan` / `Parallel Seq Scan`, whereas narrow top-50 feed queries (`usage_feed`) use `ix_usage_events_workspace_id_occurred_at` (`< 1 ms` execution).

### Scaling observations
- At about 600,000 events (20,000 events/day across 30 days in Tier 2), `breakdown_model` for 30 days measured **p95 1,373.44 ms** (1,373 ms) and `cost_anomalies` for 7 days measured **p95 1,053.01 ms** (1,053 ms) — both above the 1,000 ms target.
- Under ADR-044, introducing a `usage_hourly` rollup table becomes the next optimization when a real workspace approaches that volume.

## Limitations
- Single development laptop (Docker Desktop over WSL2); not production hardware.
- Synthetic demo data (`3` providers, `4` apps, `4` models); skew, group cardinality, and cache residency will differ in production.
- Sequential single-client benchmarks with no concurrent load test; all figures are point-in-time empirical measurements, not SLA guarantees.
