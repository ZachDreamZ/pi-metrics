import * as fs from "fs";
import * as path from "path";

export interface PersistenceStore {
  load<T>(key: string, fallback: T): T;
  save<T>(key: string, data: T): void;
  clear(): void;
}

/**
 * In-memory store with optional JSON file persistence.
 * When filePath is provided, state is persisted to disk on every save.
 */
export class JsonPersistence implements PersistenceStore {
  private cache = new Map<string, unknown>();
  private filePath: string | null;

  constructor(filePath?: string) {
    this.filePath = filePath ?? null;
    if (this.filePath) {
      this.loadFromFile();
    }
  }

  load<T>(key: string, fallback: T): T {
    if (this.cache.has(key)) {
      return this.cache.get(key) as T;
    }
    return fallback;
  }

  save<T>(key: string, data: T): void {
    this.cache.set(key, data);
    if (this.filePath) {
      this.saveToFile();
    }
  }

  clear(): void {
    this.cache.clear();
    if (this.filePath) {
      this.saveToFile();
    }
  }

  private loadFromFile(): void {
    if (!this.filePath) return;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf-8");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        for (const [k, v] of Object.entries(parsed)) {
          this.cache.set(k, v);
        }
      }
    } catch {
      // corrupt file — start fresh
    }
  }

  private saveToFile(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const obj: Record<string, unknown> = {};
      const entries = Array.from(this.cache.entries());
      for (let i = 0; i < entries.length; i++) {
        obj[entries[i][0]] = entries[i][1];
      }
      fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), "utf-8");
    } catch {
      // best-effort persistence
    }
  }
}
