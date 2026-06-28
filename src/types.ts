// ── Metric types ──

export type MetricType = "counter" | "gauge" | "histogram" | "timer";

export interface Labels {
  [key: string]: string;
}

export interface CounterData {
  count: number;
  sum: number;
  firstTimestamp: number;
  lastTimestamp: number;
}

export interface GaugeData {
  current: number;
  min: number;
  max: number;
  sum: number;
  count: number;
}

export interface HistogramData {
  count: number;
  sum: number;
  min: number;
  max: number;
  buckets: number[];
  bucketBounds: number[];
}

export interface TimerData {
  count: number;
  sum: number;
  min: number;
  max: number;
  values: number[];
}

export type MetricData = CounterData | GaugeData | HistogramData | TimerData;

export interface MetricEntry {
  type: MetricType;
  namespace: string;
  name: string;
  labels: Labels;
  unit?: string;
  data: MetricData;
  createdAt: number;
  updatedAt: number;
}

export interface MetricSnapshot {
  entries: MetricEntry[];
  capturedAt: number;
}

export interface ReportThreshold {
  metric: string;
  warn?: number;
  fail?: number;
}

export interface ReportResult {
  format: "json" | "markdown";
  metrics: MetricSummary[];
  thresholdResults: ThresholdResult[];
  capturedAt: number;
}

export interface MetricSummary {
  type: MetricType;
  namespace: string;
  name: string;
  labels: Labels;
  unit?: string;
  count: number;
  sum: number;
  min?: number;
  max?: number;
  avg?: number;
  rate?: number;
  percentiles?: Record<string, number>;
}

export interface ThresholdResult {
  metric: string;
  value: number;
  level: "warn" | "fail" | "ok";
  threshold: number;
}

// ── Clock injection ──

export type Clock = () => number;

export const defaultClock: Clock = () => Date.now();

// ── Cardinality limits ──

export const DEFAULT_MAX_LABEL_KEYS = 10;
export const DEFAULT_MAX_SERIES = 1000;
export const DEFAULT_HISTOGRAM_BOUNDS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
export const DEFAULT_PERCENTILES = [50, 90, 95, 99];
