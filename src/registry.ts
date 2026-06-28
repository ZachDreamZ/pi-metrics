import {
  type Clock,
  type CounterData,
  type GaugeData,
  type HistogramData,
  type TimerData,
  type Labels,
  type MetricData,
  type MetricEntry,
  type MetricSnapshot,
  type MetricType,
  defaultClock,
  DEFAULT_HISTOGRAM_BOUNDS,
  DEFAULT_MAX_LABEL_KEYS,
  DEFAULT_MAX_SERIES,
} from "./types";
import { JsonPersistence, type PersistenceStore } from "./persistence";

// ── Canonical label key sorting ──

function canonicalLabels(labels: Labels): Labels {
  const sorted: Labels = {};
  const keys = Object.keys(labels).sort();
  for (const k of keys) {
    sorted[k] = labels[k];
  }
  return sorted;
}

function labelsKey(labels: Labels): string {
  const c = canonicalLabels(labels);
  return Object.entries(c)
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
}

// ── Metric name validation ──

const VALID_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;

export function isValidMetricName(name: string): boolean {
  return VALID_NAME_RE.test(name) && name.length <= 256;
}

export function sanitizeMetricName(name: string): string {
  let sanitized = name.replace(/[^a-zA-Z0-9_.]/g, "_");
  if (/^[0-9]/.test(sanitized)) {
    sanitized = "_" + sanitized;
  }
  return sanitized.slice(0, 256);
}

// ── MetricRegistry ──

export interface RegistryOptions {
  maxLabelKeys?: number;
  maxSeries?: number;
  clock?: Clock;
  persistence?: PersistenceStore;
  histogramBounds?: number[];
}

export class MetricRegistry {
  private series = new Map<string, MetricEntry>();
  private maxLabelKeys: number;
  private maxSeries: number;
  private clock: Clock;
  private persistence: PersistenceStore;
  private histogramBounds: number[];

  constructor(opts?: RegistryOptions) {
    this.maxLabelKeys = opts?.maxLabelKeys ?? DEFAULT_MAX_LABEL_KEYS;
    this.maxSeries = opts?.maxSeries ?? DEFAULT_MAX_SERIES;
    this.clock = opts?.clock ?? defaultClock;
    this.persistence = opts?.persistence ?? new JsonPersistence();
    this.histogramBounds = opts?.histogramBounds ?? DEFAULT_HISTOGRAM_BOUNDS;
    this.loadFromPersistence();
  }

  // ── Record operations ──

  recordCounter(
    name: string,
    opts?: { namespace?: string; labels?: Labels; value?: number; unit?: string; timestamp?: number; operation?: "increment" | "reset" },
  ): { ok: boolean; warnings: string[]; error?: string } {
    const warnings: string[] = [];
    const ns = opts?.namespace ?? "default";
    const labels = canonicalLabels(opts?.labels ?? {});
    const ts = opts?.timestamp ?? this.clock();
    const value = opts?.value ?? 1;

    const validateResult = this.validateInput(name, labels, warnings);
    if (!validateResult.ok) return { ok: false, warnings, error: validateResult.error };

    const key = this.seriesKey("counter", ns, name, labels);
    const existing = this.series.get(key);

    if (opts?.operation === "reset" && existing) {
      existing.data = this.newCounterData(value, ts);
      existing.updatedAt = ts;
      this.persist();
      return { ok: true, warnings };
    }

    if (existing && existing.type === "counter") {
      const d = existing.data as CounterData;
      d.count += 1;
      d.sum += value;
      d.lastTimestamp = ts;
      existing.updatedAt = ts;
    } else {
      this.ensureCapacity(key, warnings);
      this.series.set(key, {
        type: "counter",
        namespace: ns,
        name,
        labels,
        unit: opts?.unit,
        data: this.newCounterData(value, ts),
        createdAt: ts,
        updatedAt: ts,
      });
    }
    this.persist();
    return { ok: true, warnings };
  }

  recordGauge(
    name: string,
    opts?: { namespace?: string; labels?: Labels; value?: number; unit?: string; timestamp?: number; operation?: "set" | "delta" | "reset" },
  ): { ok: boolean; warnings: string[]; error?: string } {
    const warnings: string[] = [];
    const ns = opts?.namespace ?? "default";
    const labels = canonicalLabels(opts?.labels ?? {});
    const ts = opts?.timestamp ?? this.clock();
    const value = opts?.value ?? 0;
    const op = opts?.operation ?? "set";

    const validateResult = this.validateInput(name, labels, warnings);
    if (!validateResult.ok) return { ok: false, warnings, error: validateResult.error };

    const key = this.seriesKey("gauge", ns, name, labels);
    const existing = this.series.get(key);

    if (op === "reset" && existing) {
      existing.data = this.newGaugeData(value);
      existing.updatedAt = ts;
      this.persist();
      return { ok: true, warnings };
    }

    if (existing && existing.type === "gauge") {
      const d = existing.data as GaugeData;
      if (op === "delta") {
        d.current += value;
      } else {
        d.current = value;
      }
      d.min = Math.min(d.min, d.current);
      d.max = Math.max(d.max, d.current);
      d.sum += d.current;
      d.count += 1;
      existing.updatedAt = ts;
    } else {
      this.ensureCapacity(key, warnings);
      this.series.set(key, {
        type: "gauge",
        namespace: ns,
        name,
        labels,
        unit: opts?.unit,
        data: this.newGaugeData(value),
        createdAt: ts,
        updatedAt: ts,
      });
    }
    this.persist();
    return { ok: true, warnings };
  }

  recordHistogram(
    name: string,
    opts?: { namespace?: string; labels?: Labels; value?: number; unit?: string; timestamp?: number; operation?: "observe" | "reset" },
  ): { ok: boolean; warnings: string[]; error?: string } {
    const warnings: string[] = [];
    const ns = opts?.namespace ?? "default";
    const labels = canonicalLabels(opts?.labels ?? {});
    const ts = opts?.timestamp ?? this.clock();
    const value = opts?.value ?? 0;

    const validateResult = this.validateInput(name, labels, warnings);
    if (!validateResult.ok) return { ok: false, warnings, error: validateResult.error };

    const key = this.seriesKey("histogram", ns, name, labels);
    const existing = this.series.get(key);

    if (opts?.operation === "reset" && existing) {
      existing.data = this.newHistogramData();
      existing.updatedAt = ts;
      this.persist();
      return { ok: true, warnings };
    }

    if (existing && existing.type === "histogram") {
      const d = existing.data as HistogramData;
      d.count += 1;
      d.sum += value;
      d.min = Math.min(d.min, value);
      d.max = Math.max(d.max, value);
      for (let i = 0; i < d.bucketBounds.length; i++) {
        if (value <= d.bucketBounds[i]) {
          d.buckets[i] += 1;
        }
      }
      existing.updatedAt = ts;
    } else {
      this.ensureCapacity(key, warnings);
      const data = this.newHistogramData();
      data.count = 1;
      data.sum = value;
      data.min = value;
      data.max = value;
      for (let i = 0; i < data.bucketBounds.length; i++) {
        if (value <= data.bucketBounds[i]) {
          data.buckets[i] = 1;
        }
      }
      this.series.set(key, {
        type: "histogram",
        namespace: ns,
        name,
        labels,
        unit: opts?.unit,
        data,
        createdAt: ts,
        updatedAt: ts,
      });
    }
    this.persist();
    return { ok: true, warnings };
  }

  recordTimer(
    name: string,
    opts?: { namespace?: string; labels?: Labels; value?: number; unit?: string; timestamp?: number; operation?: "observe" | "reset" },
  ): { ok: boolean; warnings: string[]; error?: string } {
    const warnings: string[] = [];
    const ns = opts?.namespace ?? "default";
    const labels = canonicalLabels(opts?.labels ?? {});
    const ts = opts?.timestamp ?? this.clock();
    const value = opts?.value ?? 0;

    const validateResult = this.validateInput(name, labels, warnings);
    if (!validateResult.ok) return { ok: false, warnings, error: validateResult.error };

    const key = this.seriesKey("timer", ns, name, labels);
    const existing = this.series.get(key);

    if (opts?.operation === "reset" && existing) {
      existing.data = this.newTimerData();
      existing.updatedAt = ts;
      this.persist();
      return { ok: true, warnings };
    }

    if (existing && existing.type === "timer") {
      const d = existing.data as TimerData;
      d.count += 1;
      d.sum += value;
      d.min = Math.min(d.min, value);
      d.max = Math.max(d.max, value);
      d.values.push(value);
      existing.updatedAt = ts;
    } else {
      this.ensureCapacity(key, warnings);
      this.series.set(key, {
        type: "timer",
        namespace: ns,
        name,
        labels,
        unit: opts?.unit ?? "ms",
        data: { count: 1, sum: value, min: value, max: value, values: [value] },
        createdAt: ts,
        updatedAt: ts,
      });
    }
    this.persist();
    return { ok: true, warnings };
  }

  // ── Snapshot / query ──

  snapshot(opts?: { namespace?: string; prefix?: string }): MetricSnapshot {
    let entries = Array.from(this.series.values());
    if (opts?.namespace) {
      entries = entries.filter((e) => e.namespace === opts.namespace);
    }
    if (opts?.prefix) {
      entries = entries.filter((e) => e.name.startsWith(opts.prefix!));
    }
    // Deterministic ordering: namespace, name, labels
    entries.sort((a, b) => {
      const nsCmp = a.namespace.localeCompare(b.namespace);
      if (nsCmp !== 0) return nsCmp;
      const nameCmp = a.name.localeCompare(b.name);
      if (nameCmp !== 0) return nameCmp;
      return labelsKey(a.labels).localeCompare(labelsKey(b.labels));
    });
    return { entries, capturedAt: this.clock() };
  }

  reset(opts?: { namespace?: string; prefix?: string }): number {
    let count = 0;
    if (!opts?.namespace && !opts?.prefix) {
      count = this.series.size;
      this.series.clear();
    } else {
      const toRemove: string[] = [];
      for (const [key, entry] of this.series) {
        const nsMatch = !opts?.namespace || entry.namespace === opts.namespace;
        const prefixMatch = !opts?.prefix || entry.name.startsWith(opts.prefix!);
        if (nsMatch && prefixMatch) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        this.series.delete(key);
        count++;
      }
    }
    this.persist();
    return count;
  }

  seriesCount(): number {
    return this.series.size;
  }

  // ── Percentile calculation ──

  static percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = (p / 100) * (sorted.length - 1);
    const low = Math.floor(idx);
    const high = Math.ceil(idx);
    if (low === high) return sorted[low];
    return sorted[low] + (idx - low) * (sorted[high] - sorted[low]);
  }

  // ── Private helpers ──

  private validateInput(name: string, labels: Labels, warnings: string[]): { ok: boolean; error?: string } {
    if (!isValidMetricName(name)) {
      return { ok: false, error: `Invalid metric name: "${name}". Must match [a-zA-Z_][a-zA-Z0-9_.]* and be <= 256 chars.` };
    }
    const labelKeys = Object.keys(labels);
    if (labelKeys.length > this.maxLabelKeys) {
      return { ok: false, error: `Too many label keys: ${labelKeys.length} > max ${this.maxLabelKeys}` };
    }
    return { ok: true };
  }

  private ensureCapacity(key: string, warnings: string[]): void {
    if (!this.series.has(key) && this.series.size >= this.maxSeries) {
      warnings.push(`Series limit reached (${this.maxSeries}). Metric "${key}" may not be recorded.`);
    }
  }

  private seriesKey(type: MetricType, ns: string, name: string, labels: Labels): string {
    return `${type}:${ns}:${name}:${labelsKey(labels)}`;
  }

  private newCounterData(value: number, ts: number): CounterData {
    return { count: 1, sum: value, firstTimestamp: ts, lastTimestamp: ts };
  }

  private newGaugeData(value: number): GaugeData {
    return { current: value, min: value, max: value, sum: value, count: 1 };
  }

  private newHistogramData(): HistogramData {
    return {
      count: 0,
      sum: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
      buckets: new Array(this.histogramBounds.length).fill(0),
      bucketBounds: [...this.histogramBounds],
    };
  }

  private newTimerData(): TimerData {
    return { count: 0, sum: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, values: [] };
  }

  private persist(): void {
    const serializable: Record<string, MetricEntry> = {};
    for (const [k, v] of this.series) {
      serializable[k] = v;
    }
    this.persistence.save("metrics_series", serializable);
  }

  private loadFromPersistence(): void {
    const loaded = this.persistence.load<Record<string, MetricEntry>>("metrics_series", {});
    for (const [k, v] of Object.entries(loaded)) {
      this.series.set(k, v);
    }
  }
}
