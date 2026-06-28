import { Type } from "@sinclair/typebox";
import { MetricRegistry } from "./registry";
import { JsonPersistence } from "./persistence";
import { exportJson, exportMarkdownString, exportOpenMetrics } from "./exporters";
import { toolResult } from "./result";
import {
  MetricsRecordParams,
  MetricsReportParams,
  MetricsExportParams,
  type MetricsRecordInput,
  type MetricsReportInput,
  type MetricsExportInput,
} from "./schemas";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// ── Singleton registry ──

const persistence = new JsonPersistence();
const registry = new MetricRegistry({ persistence });

// ── Tool: metrics_record ──

function registerMetricsRecord(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "metrics_record",
    label: "Record Metric",
    description:
      "Record one or more metric observations. Supports counter (increment), gauge (set/delta), histogram (observe), and timer (observe) types with optional labels, namespace, and unit.",
    parameters: MetricsRecordParams,
    async execute(_toolCallId, params: MetricsRecordInput) {
      const { name, type, namespace, labels, value, unit, timestamp, operation } = params;

      let result: { ok: boolean; warnings: string[]; error?: string };

      switch (type) {
        case "counter":
          result = registry.recordCounter(name, {
            namespace,
            labels,
            value,
            unit,
            timestamp,
            operation: operation as "increment" | "reset" | undefined,
          });
          break;
        case "gauge":
          result = registry.recordGauge(name, {
            namespace,
            labels,
            value,
            unit,
            timestamp,
            operation: operation as "set" | "delta" | "reset" | undefined,
          });
          break;
        case "histogram":
          result = registry.recordHistogram(name, {
            namespace,
            labels,
            value,
            unit,
            timestamp,
            operation: operation as "observe" | "reset" | undefined,
          });
          break;
        case "timer":
          result = registry.recordTimer(name, {
            namespace,
            labels,
            value,
            unit,
            timestamp,
            operation: operation as "observe" | "reset" | undefined,
          });
          break;
        default:
          return toolResult(JSON.stringify({ error: `Unknown metric type: ${type}` }), { error: true });
      }

      if (!result.ok) {
        return toolResult(JSON.stringify({ error: result.error, warnings: result.warnings }), { error: true });
      }

      const response: Record<string, unknown> = {
        status: "recorded",
        type,
        name,
        namespace: namespace ?? "default",
        seriesCount: registry.seriesCount(),
      };
      if (result.warnings.length > 0) {
        response.warnings = result.warnings;
      }
      if (labels && Object.keys(labels).length > 0) {
        response.labels = labels;
      }

      return toolResult(JSON.stringify(response, null, 2), response);
    },
  });
}

// ── Tool: metrics_report ──

function registerMetricsReport(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "metrics_report",
    label: "Metrics Report",
    description:
      "Produce a snapshot/rollup report from recorded metrics. Output as JSON or Markdown with counts, percentiles, rates, and optional threshold checks for health integration.",
    parameters: MetricsReportParams,
    async execute(_toolCallId, params: MetricsReportInput) {
      const { format = "markdown", namespace, prefix, thresholds, resetAfter } = params;

      const snapshot = registry.snapshot({ namespace, prefix });

      if (snapshot.entries.length === 0) {
        return toolResult(
          JSON.stringify({ message: "No metrics recorded yet.", seriesCount: 0 }),
          { empty: true },
        );
      }

      let output: string;

      if (format === "json") {
        output = exportJson(snapshot);
      } else {
        output = exportMarkdownString(snapshot, thresholds);
      }

      if (resetAfter) {
        registry.reset({ namespace, prefix });
      }

      return toolResult(output, {
        format,
        seriesCount: snapshot.entries.length,
        capturedAt: snapshot.capturedAt,
      });
    },
  });
}

// ── Tool: metrics_export ──

function registerMetricsExport(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "metrics_export",
    label: "Export Metrics",
    description:
      "Export metrics for machine consumption as JSON or OpenMetrics/Prometheus text exposition format. Stable deterministic ordering, escaped labels, includes HELP and TYPE lines.",
    parameters: MetricsExportParams,
    async execute(_toolCallId, params: MetricsExportInput) {
      const { format = "json", namespace, prefix } = params;

      const snapshot = registry.snapshot({ namespace, prefix });

      if (snapshot.entries.length === 0) {
        return toolResult(
          JSON.stringify({ message: "No metrics recorded yet.", seriesCount: 0 }),
          { empty: true },
        );
      }

      let output: string;

      if (format === "openmetrics") {
        output = exportOpenMetrics(snapshot);
      } else {
        output = exportJson(snapshot);
      }

      return toolResult(output, {
        format,
        seriesCount: snapshot.entries.length,
        capturedAt: snapshot.capturedAt,
      });
    },
  });
}

// ── Registration entry point ──

export default function register(pi: ExtensionAPI): void {
  registerMetricsRecord(pi);
  registerMetricsReport(pi);
  registerMetricsExport(pi);
}

// ── Public API for programmatic use ──

export { MetricRegistry } from "./registry";
export { JsonPersistence } from "./persistence";
export { exportJson, exportMarkdownString, exportOpenMetrics } from "./exporters";
export { toolResult } from "./result";
export { isValidMetricName, sanitizeMetricName } from "./registry";
export * from "./types";
