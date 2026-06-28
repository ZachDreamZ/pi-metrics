import {
  type CounterData,
  type GaugeData,
  type HistogramData,
  type MetricEntry,
  type MetricSnapshot,
  type MetricSummary,
  type ReportResult,
  type ReportThreshold,
  type ThresholdResult,
  type TimerData,
  DEFAULT_PERCENTILES,
} from "./types";
import { MetricRegistry } from "./registry";

// ── JSON export ──

export function exportJson(snapshot: MetricSnapshot): string {
  const metrics: Record<string, unknown>[] = [];
  for (const entry of snapshot.entries) {
    const base = {
      type: entry.type,
      namespace: entry.namespace,
      name: entry.name,
      labels: entry.labels,
      unit: entry.unit,
    };
    switch (entry.type) {
      case "counter": {
        const d = entry.data as CounterData;
        const durationMs = d.lastTimestamp - d.firstTimestamp;
        metrics.push({
          ...base,
          count: d.count,
          sum: d.sum,
          rate: durationMs > 0 ? d.sum / (durationMs / 1000) : undefined,
        });
        break;
      }
      case "gauge": {
        const d = entry.data as GaugeData;
        metrics.push({
          ...base,
          current: d.current,
          min: d.min,
          max: d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
        });
        break;
      }
      case "histogram": {
        const d = entry.data as HistogramData;
        const sorted = [...d.buckets].sort((a, b) => a - b);
        const percentiles: Record<string, number> = {};
        for (const p of DEFAULT_PERCENTILES) {
          percentiles[`p${p}`] = MetricRegistry.percentile(sorted, p);
        }
        metrics.push({
          ...base,
          count: d.count,
          sum: d.sum,
          min: d.min === Number.POSITIVE_INFINITY ? 0 : d.min,
          max: d.max === Number.NEGATIVE_INFINITY ? 0 : d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
          percentiles,
          buckets: d.bucketBounds.map((bound, i) => ({ le: bound, count: d.buckets[i] })),
        });
        break;
      }
      case "timer": {
        const d = entry.data as TimerData;
        const sorted = [...d.values].sort((a, b) => a - b);
        const percentiles: Record<string, number> = {};
        for (const p of DEFAULT_PERCENTILES) {
          percentiles[`p${p}`] = MetricRegistry.percentile(sorted, p);
        }
        metrics.push({
          ...base,
          count: d.count,
          sum: d.sum,
          min: d.min === Number.POSITIVE_INFINITY ? 0 : d.min,
          max: d.max === Number.NEGATIVE_INFINITY ? 0 : d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
          percentiles,
        });
        break;
      }
    }
  }
  return JSON.stringify({ metrics, capturedAt: snapshot.capturedAt }, null, 2);
}

// ── Markdown report ──

export function exportMarkdown(snapshot: MetricSnapshot, thresholds?: ReportThreshold[]): ReportResult {
  const summaries = buildSummaries(snapshot);
  const thresholdResults = evaluateThresholds(summaries, thresholds);

  const lines: string[] = [];
  lines.push("# Metrics Report");
  lines.push("");
  lines.push(`> Captured at: ${new Date(snapshot.capturedAt).toISOString()}`);
  lines.push(`> Total series: ${summaries.length}`);
  lines.push("");

  if (thresholdResults.length > 0) {
    const failures = thresholdResults.filter((t) => t.level === "fail");
    const warnings = thresholdResults.filter((t) => t.level === "warn");
    if (failures.length > 0) {
      lines.push(`## ❌ Threshold Failures (${failures.length})`);
      for (const f of failures) {
        lines.push(`- **${f.metric}**: value=${f.value} >= fail threshold=${f.threshold}`);
      }
      lines.push("");
    }
    if (warnings.length > 0) {
      lines.push(`## ⚠️ Threshold Warnings (${warnings.length})`);
      for (const w of warnings) {
        lines.push(`- **${w.metric}**: value=${w.value} >= warn threshold=${w.threshold}`);
      }
      lines.push("");
    }
    const okCount = thresholdResults.filter((t) => t.level === "ok").length;
    if (okCount > 0) {
      lines.push(`## ✅ Thresholds OK (${okCount})`);
      lines.push("");
    }
  }

  // Group by namespace
  const byNs = new Map<string, MetricSummary[]>();
  for (const s of summaries) {
    const arr = byNs.get(s.namespace) ?? [];
    arr.push(s);
    byNs.set(s.namespace, arr);
  }

  const namespaces = Array.from(byNs.keys()).sort();
  for (const ns of namespaces) {
    const metrics = byNs.get(ns)!;
    lines.push(`## Namespace: \`${ns}\``);
    lines.push("");
    lines.push("| Metric | Type | Count | Sum | Min | Max | Avg |");
    lines.push("|--------|------|-------|-----|-----|-----|-----|");
    for (const m of metrics) {
      const labelStr = Object.keys(m.labels).length > 0 ? ` {${Object.entries(m.labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : "";
      lines.push(
        `| ${m.name}${labelStr} | ${m.type} | ${m.count} | ${fmtNum(m.sum)} | ${fmtNum(m.min)} | ${fmtNum(m.max)} | ${fmtNum(m.avg)} |`,
      );
    }
    lines.push("");

    // Show percentiles for timers/histograms
    const withPercentiles = metrics.filter((m) => m.percentiles);
    if (withPercentiles.length > 0) {
      lines.push("### Percentiles");
      lines.push("");
      lines.push("| Metric | p50 | p90 | p95 | p99 |");
      lines.push("|--------|-----|-----|-----|-----|");
      for (const m of withPercentiles) {
        const p = m.percentiles!;
        lines.push(`| ${m.name} | ${fmtNum(p["p50"])} | ${fmtNum(p["p90"])} | ${fmtNum(p["p95"])} | ${fmtNum(p["p99"])} |`);
      }
      lines.push("");
    }
  }

  return {
    format: "markdown",
    metrics: summaries,
    thresholdResults,
    capturedAt: snapshot.capturedAt,
  };

  // helper to produce the markdown
  function _lines(): string[] {
    return lines;
  }
}

// Re-export the markdown as a string
export function exportMarkdownString(snapshot: MetricSnapshot, thresholds?: ReportThreshold[]): string {
  const result = exportMarkdown(snapshot, thresholds);
  // Rebuild lines from the result
  const lines: string[] = [];
  lines.push("# Metrics Report");
  lines.push("");
  lines.push(`> Captured at: ${new Date(result.capturedAt).toISOString()}`);
  lines.push(`> Total series: ${result.metrics.length}`);
  lines.push("");

  if (result.thresholdResults.length > 0) {
    const failures = result.thresholdResults.filter((t) => t.level === "fail");
    const warnings = result.thresholdResults.filter((t) => t.level === "warn");
    if (failures.length > 0) {
      lines.push(`## ❌ Threshold Failures (${failures.length})`);
      for (const f of failures) {
        lines.push(`- **${f.metric}**: value=${f.value} >= fail threshold=${f.threshold}`);
      }
      lines.push("");
    }
    if (warnings.length > 0) {
      lines.push(`## ⚠️ Threshold Warnings (${warnings.length})`);
      for (const w of warnings) {
        lines.push(`- **${w.metric}**: value=${w.value} >= warn threshold=${w.threshold}`);
      }
      lines.push("");
    }
    const okCount = result.thresholdResults.filter((t) => t.level === "ok").length;
    if (okCount > 0) {
      lines.push(`## ✅ Thresholds OK (${okCount})`);
      lines.push("");
    }
  }

  const byNs = new Map<string, MetricSummary[]>();
  for (const s of result.metrics) {
    const arr = byNs.get(s.namespace) ?? [];
    arr.push(s);
    byNs.set(s.namespace, arr);
  }

  const namespaces = Array.from(byNs.keys()).sort();
  for (const ns of namespaces) {
    const metrics = byNs.get(ns)!;
    lines.push(`## Namespace: \`${ns}\``);
    lines.push("");
    lines.push("| Metric | Type | Count | Sum | Min | Max | Avg |");
    lines.push("|--------|------|-------|-----|-----|-----|-----|");
    for (const m of metrics) {
      const labelStr = Object.keys(m.labels).length > 0 ? ` {${Object.entries(m.labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : "";
      lines.push(
        `| ${m.name}${labelStr} | ${m.type} | ${m.count} | ${fmtNum(m.sum)} | ${fmtNum(m.min)} | ${fmtNum(m.max)} | ${fmtNum(m.avg)} |`,
      );
    }
    lines.push("");

    const withPercentiles = metrics.filter((m) => m.percentiles);
    if (withPercentiles.length > 0) {
      lines.push("### Percentiles");
      lines.push("");
      lines.push("| Metric | p50 | p90 | p95 | p99 |");
      lines.push("|--------|-----|-----|-----|-----|");
      for (const m of withPercentiles) {
        const p = m.percentiles!;
        lines.push(`| ${m.name} | ${fmtNum(p["p50"])} | ${fmtNum(p["p90"])} | ${fmtNum(p["p95"])} | ${fmtNum(p["p99"])} |`);
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

// ── OpenMetrics / Prometheus text exposition ──

export function exportOpenMetrics(snapshot: MetricSnapshot): string {
  const lines: string[] = [];

  for (const entry of snapshot.entries) {
    const fullName = entry.namespace !== "default" ? `${entry.namespace}_${entry.name}` : entry.name;
    const metricName = fullName.replace(/[^a-zA-Z0-9_]/g, "_");
    const labelStr = formatPromLabels(entry.labels);

    switch (entry.type) {
      case "counter": {
        const d = entry.data as CounterData;
        lines.push(`# HELP ${metricName} Counter metric`);
        lines.push(`# TYPE ${metricName} counter`);
        lines.push(`${metricName}${labelStr} ${d.sum}`);
        break;
      }
      case "gauge": {
        const d = entry.data as GaugeData;
        lines.push(`# HELP ${metricName} Gauge metric`);
        lines.push(`# TYPE ${metricName} gauge`);
        lines.push(`${metricName}${labelStr} ${d.current}`);
        break;
      }
      case "histogram": {
        const d = entry.data as HistogramData;
        lines.push(`# HELP ${metricName} Histogram metric`);
        lines.push(`# TYPE ${metricName} histogram`);
        for (let i = 0; i < d.bucketBounds.length; i++) {
          const bucketLabel = labelStr ? `${labelStr.slice(0, -1)},le="${d.bucketBounds[i]}"}` : `{le="${d.bucketBounds[i]}"}`;
          lines.push(`${metricName}_bucket${bucketLabel} ${d.buckets[i]}`);
        }
        const infLabel = labelStr ? `${labelStr.slice(0, -1)},le="+Inf"}` : `{le="+Inf"}`;
        lines.push(`${metricName}_bucket${infLabel} ${d.count}`);
        lines.push(`${metricName}_sum${labelStr} ${d.sum}`);
        lines.push(`${metricName}_count${labelStr} ${d.count}`);
        break;
      }
      case "timer": {
        const d = entry.data as TimerData;
        lines.push(`# HELP ${metricName} Timer metric`);
        lines.push(`# TYPE ${metricName} summary`);
        const sorted = [...d.values].sort((a, b) => a - b);
        for (const p of DEFAULT_PERCENTILES) {
          const qLabel = labelStr ? `${labelStr.slice(0, -1)},quantile="${p / 100}"}` : `{quantile="${p / 100}"}`;
          lines.push(`${metricName}${qLabel} ${MetricRegistry.percentile(sorted, p)}`);
        }
        lines.push(`${metricName}_sum${labelStr} ${d.sum}`);
        lines.push(`${metricName}_count${labelStr} ${d.count}`);
        break;
      }
    }
    lines.push("");
  }

  lines.push("# EOF");
  return lines.join("\n");
}

// ── Helpers ──

function buildSummaries(snapshot: MetricSnapshot): MetricSummary[] {
  const summaries: MetricSummary[] = [];
  for (const entry of snapshot.entries) {
    const base = {
      type: entry.type,
      namespace: entry.namespace,
      name: entry.name,
      labels: entry.labels,
      unit: entry.unit,
    };
    switch (entry.type) {
      case "counter": {
        const d = entry.data as CounterData;
        const durationMs = d.lastTimestamp - d.firstTimestamp;
        summaries.push({
          ...base,
          count: d.count,
          sum: d.sum,
          rate: durationMs > 0 ? d.sum / (durationMs / 1000) : undefined,
        });
        break;
      }
      case "gauge": {
        const d = entry.data as GaugeData;
        summaries.push({
          ...base,
          count: d.count,
          sum: d.sum,
          min: d.min,
          max: d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
        });
        break;
      }
      case "histogram": {
        const d = entry.data as HistogramData;
        const sorted: number[] = [];
        for (let i = 0; i < d.buckets.length; i++) {
          for (let j = 0; j < d.buckets[i]; j++) {
            sorted.push(d.bucketBounds[i]);
          }
        }
        sorted.sort((a, b) => a - b);
        const percentiles: Record<string, number> = {};
        for (const p of DEFAULT_PERCENTILES) {
          percentiles[`p${p}`] = MetricRegistry.percentile(sorted, p);
        }
        summaries.push({
          ...base,
          count: d.count,
          sum: d.sum,
          min: d.min === Number.POSITIVE_INFINITY ? 0 : d.min,
          max: d.max === Number.NEGATIVE_INFINITY ? 0 : d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
          percentiles,
        });
        break;
      }
      case "timer": {
        const d = entry.data as TimerData;
        const sorted = [...d.values].sort((a, b) => a - b);
        const percentiles: Record<string, number> = {};
        for (const p of DEFAULT_PERCENTILES) {
          percentiles[`p${p}`] = MetricRegistry.percentile(sorted, p);
        }
        summaries.push({
          ...base,
          count: d.count,
          sum: d.sum,
          min: d.min === Number.POSITIVE_INFINITY ? 0 : d.min,
          max: d.max === Number.NEGATIVE_INFINITY ? 0 : d.max,
          avg: d.count > 0 ? d.sum / d.count : undefined,
          percentiles,
        });
        break;
      }
    }
  }
  return summaries;
}

function evaluateThresholds(summaries: MetricSummary[], thresholds?: ReportThreshold[]): ThresholdResult[] {
  if (!thresholds || thresholds.length === 0) return [];
  const results: ThresholdResult[] = [];
  for (const t of thresholds) {
    const metric = summaries.find((s) => s.name === t.metric);
    if (!metric) continue;
    const value = metric.avg ?? metric.sum ?? metric.count;
    if (t.fail !== undefined && value >= t.fail) {
      results.push({ metric: t.metric, value, level: "fail", threshold: t.fail });
    } else if (t.warn !== undefined && value >= t.warn) {
      results.push({ metric: t.metric, value, level: "warn", threshold: t.warn });
    } else {
      results.push({ metric: t.metric, value, level: "ok", threshold: t.fail ?? t.warn ?? 0 });
    }
  }
  return results;
}

function formatPromLabels(labels: Record<string, string>): string {
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return "";
  const parts = keys.map((k) => `${k}="${escapePromValue(labels[k])}"`);
  return `{${parts.join(",")}}`;
}

function escapePromValue(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

function fmtNum(n: number | undefined): string {
  if (n === undefined) return "-";
  if (n === Number.POSITIVE_INFINITY) return "+∞";
  if (n === Number.NEGATIVE_INFINITY) return "-∞";
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
