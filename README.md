# pi-metrics

> Metrics collection, rollup, and export toolkit for pi.dev extensions — counters, gauges, histograms, timers, deterministic local aggregation, and JSON/Markdown/OpenMetrics output.

## Installation

```bash
pi install npm:pi-metrics
```

## What It Does

`pi-metrics` is a zero-dependency metrics toolkit for pi.dev extensions. It provides in-memory aggregation of counters, gauges, histograms, and timers with deterministic timestamps, bounded cardinality, and multiple export formats. No network calls, no telemetry — fully offline and deterministic.

### Key Features

- **Counter** — track cumulative counts with increment/reset semantics
- **Gauge** — track current values with set/delta/reset operations
- **Histogram** — bucketed observations with configurable bounds
- **Timer** — raw value tracking with percentile calculations (p50/p90/p95/p99)
- **Labels** — key-value metadata with canonical sorting and cardinality bounds
- **Namespaces** — organize metrics into isolated groups
- **Exports** — JSON, Markdown (CI-friendly), and OpenMetrics/Prometheus text format
- **Persistence** — optional JSON file persistence for cross-invocation continuity
- **Deterministic** — injectable clock for reproducible tests

## Tools

### `metrics_record`

Record one or more metric observations.

**Parameters:**
- `name` (string, required) — Metric name (alphanumeric, underscores, dots)
- `type` (string, required) — One of: `counter`, `gauge`, `histogram`, `timer`
- `namespace` (string, optional) — Metric namespace (default: `default`)
- `labels` (object, optional) — Key-value labels (max 10 keys)
- `value` (number, optional) — Observation value (default: 1 for counters)
- `unit` (string, optional) — Unit of measurement (e.g. `ms`, `bytes`)
- `timestamp` (number, optional) — Unix timestamp in ms (default: now)
- `operation` (string, optional) — `increment`, `set`, `delta`, `observe`, or `reset`

**Example:**
```
Record a counter metric: name="http_requests", type="counter", labels={"method": "GET", "status": "200"}, value=1
```

```
Record a timer observation: name="response_time", type="timer", value=142.5, unit="ms", namespace="api"
```

```
Set a gauge value: name="memory_usage", type="gauge", value=2048, unit="mb"
```

### `metrics_report`

Produce a snapshot/rollup report from recorded metrics.

**Parameters:**
- `format` (string, optional) — `json` or `markdown` (default: `markdown`)
- `namespace` (string, optional) — Filter by namespace
- `prefix` (string, optional) — Filter metrics by name prefix
- `thresholds` (array, optional) — Threshold checks with `metric`, `warn`, and `fail` fields
- `resetAfter` (boolean, optional) — Reset metrics after report (default: false)

**Example:**
```
Generate a markdown report with thresholds: format="markdown", thresholds=[{"metric": "error_rate", "warn": 0.01, "fail": 0.05}]
```

```
Get JSON snapshot of all API metrics: format="json", namespace="api"
```

### `metrics_export`

Export metrics for machine consumption.

**Parameters:**
- `format` (string, optional) — `json` or `openmetrics` (default: `json`)
- `namespace` (string, optional) — Filter by namespace
- `prefix` (string, optional) — Filter metrics by name prefix

**Example:**
```
Export all metrics as OpenMetrics text: format="openmetrics"
```

```
Export JSON for a specific namespace: format="json", namespace="api"
```

## Integration with Other Packages

`pi-metrics` complements the pi.dev observability stack:

- **pi-health** — turn metric thresholds into readiness checks
- **@realvendex/pi-log** — log threshold crossing events
- **pi-perf** — feed benchmark metrics into counters/histograms
- **@realvendex/pi-cache** — report hit/miss/stale ratios
- **pi-rate-limit** — expose rate/circuit breaker metrics
- **pi-ci** — gate CI workflows on metrics reports
- **@realvendex/pi-doc** / **pi-readme** — document metric schemas

## Resources

- [npm](https://www.npmjs.com/package/pi-metrics)
- [GitHub](https://github.com/ZachDreamZ/pi-metrics)
- [pi.dev](https://pi.dev/packages/pi-metrics)

## License

MIT
