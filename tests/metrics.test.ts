import { describe, it, expect, beforeEach } from "vitest";
import { MetricRegistry } from "../src/registry";
import { JsonPersistence } from "../src/persistence";
import { exportJson, exportMarkdownString, exportOpenMetrics } from "../src/exporters";
import { isValidMetricName, sanitizeMetricName } from "../src/registry";
import type { Clock, MetricSnapshot } from "../src/types";

// ── Deterministic clock ──

function makeClock(start = 1000000): Clock & { advance: (ms: number) => void } {
  let t = start;
  const clock = () => t;
  clock.advance = (ms: number) => { t += ms; };
  return clock;
}

// ── Tests ──

describe("MetricRegistry", () => {
  let clock: ReturnType<typeof makeClock>;
  let registry: MetricRegistry;

  beforeEach(() => {
    clock = makeClock();
    registry = new MetricRegistry({ clock, persistence: new JsonPersistence() });
  });

  // ── Counter ──

  it("should increment a counter", () => {
    registry.recordCounter("requests", { namespace: "api", value: 1 });
    registry.recordCounter("requests", { namespace: "api", value: 3 });
    const snap = registry.snapshot();
    expect(snap.entries).toHaveLength(1);
    const entry = snap.entries[0];
    expect(entry.type).toBe("counter");
    expect((entry.data as any).count).toBe(2);
    expect((entry.data as any).sum).toBe(4);
  });

  it("should reset a counter", () => {
    registry.recordCounter("hits", { value: 10 });
    registry.recordCounter("hits", { operation: "reset", value: 0 });
    const snap = registry.snapshot();
    expect((snap.entries[0].data as any).count).toBe(1);
    expect((snap.entries[0].data as any).sum).toBe(0);
  });

  // ── Gauge ──

  it("should set a gauge", () => {
    registry.recordGauge("temperature", { value: 22.5 });
    registry.recordGauge("temperature", { value: 25.0 });
    const snap = registry.snapshot();
    const d = snap.entries[0].data as any;
    expect(d.current).toBe(25.0);
    expect(d.min).toBe(22.5);
    expect(d.max).toBe(25.0);
  });

  it("should apply delta to a gauge", () => {
    registry.recordGauge("queue_size", { value: 10 });
    registry.recordGauge("queue_size", { value: -3, operation: "delta" });
    const snap = registry.snapshot();
    expect((snap.entries[0].data as any).current).toBe(7);
  });

  // ── Histogram ──

  it("should record histogram observations", () => {
    registry.recordHistogram("request_duration", { value: 50 });
    registry.recordHistogram("request_duration", { value: 150 });
    registry.recordHistogram("request_duration", { value: 25 });
    const snap = registry.snapshot();
    const d = snap.entries[0].data as any;
    expect(d.count).toBe(3);
    expect(d.sum).toBe(225);
    expect(d.min).toBe(25);
    expect(d.max).toBe(150);
  });

  // ── Timer ──

  it("should record timer observations and calculate percentiles", () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    for (const v of values) {
      registry.recordTimer("response_time", { value: v });
    }
    const snap = registry.snapshot();
    const d = snap.entries[0].data as any;
    expect(d.count).toBe(10);
    expect(d.sum).toBe(550);
    expect(d.min).toBe(10);
    expect(d.max).toBe(100);
    // Values array should have all observations
    expect(d.values).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  });

  it("should calculate correct percentiles", () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(MetricRegistry.percentile(sorted, 50)).toBe(5.5);
    expect(MetricRegistry.percentile(sorted, 90)).toBe(9.1);
    expect(MetricRegistry.percentile(sorted, 99)).toBe(9.91);
  });

  it("should return 0 for empty percentile calculation", () => {
    expect(MetricRegistry.percentile([], 50)).toBe(0);
  });

  // ── Deterministic timestamp injection ──

  it("should use injected timestamps", () => {
    clock.advance(1000);
    registry.recordCounter("ts_test", { timestamp: clock() });
    clock.advance(2000);
    registry.recordCounter("ts_test", { timestamp: clock() });
    const snap = registry.snapshot();
    const d = snap.entries[0].data as any;
    expect(d.firstTimestamp).toBe(1001000);
    expect(d.lastTimestamp).toBe(1003000);
  });

  // ── Label canonicalization ──

  it("should canonicalize label keys", () => {
    registry.recordCounter("labeled", { labels: { z: "1", a: "2", m: "3" } });
    registry.recordCounter("labeled", { labels: { a: "2", m: "3", z: "1" } });
    const snap = registry.snapshot();
    // Should be the same series
    expect(snap.entries).toHaveLength(1);
    expect(Object.keys(snap.entries[0].labels)).toEqual(["a", "m", "z"]);
  });

  // ── Metric name validation ──

  it("should validate metric names", () => {
    expect(isValidMetricName("valid_name")).toBe(true);
    expect(isValidMetricName("valid.name")).toBe(true);
    expect(isValidMetricName("_private")).toBe(true);
    expect(isValidMetricName("123invalid")).toBe(false);
    expect(isValidMetricName("has spaces")).toBe(false);
    expect(isValidMetricName("has-dashes")).toBe(false);
  });

  it("should sanitize metric names", () => {
    expect(sanitizeMetricName("123invalid")).toBe("_123invalid");
    expect(sanitizeMetricName("has spaces")).toBe("has_spaces");
    expect(sanitizeMetricName("has-dashes")).toBe("has_dashes");
  });

  it("should reject invalid metric names on record", () => {
    const result = registry.recordCounter("123 bad!");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Invalid metric name");
  });

  // ── Label cardinality limits ──

  it("should reject too many label keys", () => {
    const labels: Record<string, string> = {};
    for (let i = 0; i < 15; i++) {
      labels[`key${i}`] = `val${i}`;
    }
    const result = registry.recordCounter("cardinality", { labels });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Too many label keys");
  });

  it("should accept labels within cardinality limit", () => {
    const labels: Record<string, string> = {};
    for (let i = 0; i < 10; i++) {
      labels[`key${i}`] = `val${i}`;
    }
    const result = registry.recordCounter("cardinality_ok", { labels });
    expect(result.ok).toBe(true);
  });

  // ── Namespace filtering and reset ──

  it("should filter by namespace", () => {
    registry.recordCounter("a", { namespace: "ns1" });
    registry.recordCounter("b", { namespace: "ns2" });
    registry.recordCounter("c", { namespace: "ns1" });
    const snap = registry.snapshot({ namespace: "ns1" });
    expect(snap.entries).toHaveLength(2);
    expect(snap.entries.every((e) => e.namespace === "ns1")).toBe(true);
  });

  it("should filter by prefix", () => {
    registry.recordCounter("http_requests");
    registry.recordCounter("http_errors");
    registry.recordCounter("db_queries");
    const snap = registry.snapshot({ prefix: "http_" });
    expect(snap.entries).toHaveLength(2);
  });

  it("should reset all metrics", () => {
    registry.recordCounter("a");
    registry.recordCounter("b");
    expect(registry.seriesCount()).toBe(2);
    const count = registry.reset();
    expect(count).toBe(2);
    expect(registry.seriesCount()).toBe(0);
  });

  it("should reset by namespace", () => {
    registry.recordCounter("a", { namespace: "ns1" });
    registry.recordCounter("b", { namespace: "ns2" });
    const count = registry.reset({ namespace: "ns1" });
    expect(count).toBe(1);
    expect(registry.seriesCount()).toBe(1);
  });

  // ── Snapshot ordering ──

  it("should produce deterministic ordered snapshots", () => {
    registry.recordCounter("z_metric", { namespace: "b" });
    registry.recordCounter("a_metric", { namespace: "a" });
    registry.recordCounter("m_metric", { namespace: "a" });
    const snap = registry.snapshot();
    expect(snap.entries[0].name).toBe("a_metric");
    expect(snap.entries[1].name).toBe("m_metric");
    expect(snap.entries[2].name).toBe("z_metric");
  });
});

describe("Exporters", () => {
  let clock: ReturnType<typeof makeClock>;
  let registry: MetricRegistry;

  beforeEach(() => {
    clock = makeClock();
    registry = new MetricRegistry({ clock, persistence: new JsonPersistence() });
  });

  it("should export JSON format", () => {
    registry.recordCounter("requests", { namespace: "api", value: 5 });
    registry.recordGauge("memory", { value: 1024, unit: "mb" });
    const snap = registry.snapshot();
    const json = exportJson(snap);
    const parsed = JSON.parse(json);
    expect(parsed.metrics).toHaveLength(2);
    expect(parsed.metrics[0].type).toBe("counter");
    expect(parsed.metrics[0].sum).toBe(5);
    expect(parsed.metrics[1].type).toBe("gauge");
    expect(parsed.metrics[1].current).toBe(1024);
    expect(parsed.capturedAt).toBeDefined();
  });

  it("should export Markdown format with table", () => {
    registry.recordCounter("requests", { namespace: "api", value: 10 });
    const snap = registry.snapshot();
    const md = exportMarkdownString(snap);
    expect(md).toContain("# Metrics Report");
    expect(md).toContain("Namespace: `api`");
    expect(md).toContain("requests");
    expect(md).toContain("counter");
  });

  it("should export OpenMetrics format", () => {
    registry.recordCounter("http_requests", { namespace: "api", labels: { method: "GET" }, value: 42 });
    const snap = registry.snapshot();
    const om = exportOpenMetrics(snap);
    expect(om).toContain("# HELP api_http_requests Counter metric");
    expect(om).toContain("# TYPE api_http_requests counter");
    expect(om).toContain('api_http_requests{method="GET"} 42');
    expect(om).toContain("# EOF");
  });

  it("should produce deterministic export ordering", () => {
    registry.recordCounter("z_metric");
    registry.recordCounter("a_metric");
    registry.recordCounter("m_metric");
    const snap = registry.snapshot();
    const json = exportJson(snap);
    const parsed = JSON.parse(json);
    expect(parsed.metrics[0].name).toBe("a_metric");
    expect(parsed.metrics[1].name).toBe("m_metric");
    expect(parsed.metrics[2].name).toBe("z_metric");
  });

  it("should include percentiles in Markdown for timers", () => {
    for (let i = 1; i <= 100; i++) {
      registry.recordTimer("latency", { value: i });
    }
    const snap = registry.snapshot();
    const md = exportMarkdownString(snap);
    expect(md).toContain("Percentiles");
    expect(md).toContain("p50");
    expect(md).toContain("p99");
  });
});

describe("Persistence", () => {
  it("should persist and restore metrics", () => {
    const persistence = new JsonPersistence();
    const clock = makeClock();
    const reg1 = new MetricRegistry({ clock, persistence });
    reg1.recordCounter("persist_test", { value: 42 });
    reg1.recordGauge("gauge_test", { value: 99 });

    // Create new registry with same persistence
    const reg2 = new MetricRegistry({ clock, persistence });
    const snap = reg2.snapshot();
    expect(snap.entries).toHaveLength(2);
    const counter = snap.entries.find((e) => e.type === "counter")!;
    expect((counter.data as any).sum).toBe(42);
  });

  it("should clear persistence", () => {
    const persistence = new JsonPersistence();
    const clock = makeClock();
    const reg = new MetricRegistry({ clock, persistence });
    reg.recordCounter("clear_test");
    expect(reg.seriesCount()).toBe(1);
    persistence.clear();
    const reg2 = new MetricRegistry({ clock, persistence });
    expect(reg2.seriesCount()).toBe(0);
  });
});

describe("Threshold evaluation", () => {
  it("should evaluate threshold warnings and failures in Markdown", () => {
    const clock = makeClock();
    const registry = new MetricRegistry({ clock, persistence: new JsonPersistence() });
    registry.recordGauge("cpu_usage", { value: 85 });
    const snap = registry.snapshot();
    const md = exportMarkdownString(snap, [
      { metric: "cpu_usage", warn: 70, fail: 90 },
    ]);
    expect(md).toContain("Threshold Warnings");
    expect(md).toContain("cpu_usage");
  });
});


describe("Timestamp injection (detailed)", () => {
  it("should track first and last timestamps on counters", () => {
    const clock = makeClock(5000);
    const reg = new MetricRegistry({ clock, persistence: new JsonPersistence() });
    reg.recordCounter("ts_counter", { timestamp: 1000 });
    reg.recordCounter("ts_counter", { timestamp: 3000 });
    reg.recordCounter("ts_counter", { timestamp: 5000 });
    const snap = reg.snapshot();
    const d = snap.entries[0].data as any;
    expect(d.firstTimestamp).toBe(1000);
    expect(d.lastTimestamp).toBe(5000);
    expect(d.count).toBe(3);
  });
});
