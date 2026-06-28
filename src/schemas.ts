import { Type, type Static } from "@sinclair/typebox";

// ── metrics_record ──

export const MetricsRecordParams = Type.Object({
  name: Type.String({ description: "Metric name (alphanumeric, underscores, dots allowed)" }),
  type: Type.Union(
    [Type.Literal("counter"), Type.Literal("gauge"), Type.Literal("histogram"), Type.Literal("timer")],
    { description: "Metric type" },
  ),
  namespace: Type.Optional(Type.String({ description: "Metric namespace for grouping (default: 'default')" })),
  labels: Type.Optional(Type.Record(Type.String(), Type.String(), { description: "Key-value labels (max 10 keys)" })),
  value: Type.Optional(Type.Number({ description: "Observation value (default: 1 for counters)" })),
  unit: Type.Optional(Type.String({ description: "Unit of measurement (e.g. 'ms', 'bytes', 'count')" })),
  timestamp: Type.Optional(Type.Number({ description: "Unix timestamp in ms (default: now)" })),
  operation: Type.Optional(
    Type.Union(
      [
        Type.Literal("increment"),
        Type.Literal("set"),
        Type.Literal("delta"),
        Type.Literal("observe"),
        Type.Literal("reset"),
      ],
      { description: "Operation semantics: increment (counter), set/delta (gauge), observe (histogram/timer), reset (all)" },
    ),
  ),
});

export type MetricsRecordInput = Static<typeof MetricsRecordParams>;

// ── metrics_report ──

export const MetricsReportParams = Type.Object({
  format: Type.Optional(
    Type.Union([Type.Literal("json"), Type.Literal("markdown")], { description: "Output format (default: markdown)" }),
  ),
  namespace: Type.Optional(Type.String({ description: "Filter by namespace" })),
  prefix: Type.Optional(Type.String({ description: "Filter metrics by name prefix" })),
  thresholds: Type.Optional(
    Type.Array(
      Type.Object({
        metric: Type.String({ description: "Metric name to check" }),
        warn: Type.Optional(Type.Number({ description: "Warning threshold value" })),
        fail: Type.Optional(Type.Number({ description: "Failure threshold value" })),
      }),
      { description: "Threshold checks for health integration" },
    ),
  ),
  resetAfter: Type.Optional(Type.Boolean({ description: "Reset all metrics after report (default: false)" })),
});

export type MetricsReportInput = Static<typeof MetricsReportParams>;

// ── metrics_export ──

export const MetricsExportParams = Type.Object({
  format: Type.Optional(
    Type.Union([Type.Literal("json"), Type.Literal("openmetrics")], { description: "Export format (default: json)" }),
  ),
  namespace: Type.Optional(Type.String({ description: "Filter by namespace" })),
  prefix: Type.Optional(Type.String({ description: "Filter metrics by name prefix" })),
});

export type MetricsExportInput = Static<typeof MetricsExportParams>;
