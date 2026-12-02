import { convertFileSrc } from "@tauri-apps/api/core";

/**
 * Low-memory LRU ImageBitmap cache.
 * Explicitly calls `ImageBitmap.close()` on eviction so GPU/RAM pixel buffers
 * are freed immediately instead of accumulating in WebView image caches.
 */
export class FrameBitmapCache {
  private maxEntries: number;
  private map = new Map<string, ImageBitmap>();
  private inflight = new Map<string, Promise<ImageBitmap | null>>();
  private pinnedPath: string | null = null;

  constructor(maxEntries = 96) {
    this.maxEntries = maxEntries;
  }

  setPinned(filePath: string | null) {
    this.pinnedPath = filePath;
  }

  getSync(filePath: string): ImageBitmap | undefined {
    const bmp = this.map.get(filePath);
    if (bmp) {
      // Refresh LRU order
      this.map.delete(filePath);
      this.map.set(filePath, bmp);
    }
    return bmp;
  }

  async load(filePath: string): Promise<ImageBitmap | null> {
    const cached = this.getSync(filePath);
    if (cached) return cached;

    const existing = this.inflight.get(filePath);
    if (existing) return existing;

    const task = this.decodeBitmap(filePath).finally(() => {
      this.inflight.delete(filePath);
    });
    this.inflight.set(filePath, task);
    return task;
  }

  async prefetchClip(filePaths: string[]): Promise<void> {
    // Load first frame immediately for instant responsiveness, then batch remaining
    if (filePaths.length === 0) return;
    await this.load(filePaths[0]);

    const batchSize = 6;
    for (let i = 1; i < filePaths.length; i += batchSize) {
      const slice = filePaths.slice(i, i + batchSize);
      await Promise.all(slice.map((p) => this.load(p)));
    }
  }

  clearAll() {
    for (const [, bmp] of this.map) {
      try {
        bmp.close();
      } catch {
        // Ignore already closed
      }
    }
    this.map.clear();
    this.inflight.clear();
  }

  private async decodeBitmap(filePath: string): Promise<ImageBitmap | null> {
    try {
      const url = convertFileSrc(filePath, "vpetasset");
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const blob = await resp.blob();
      const bmp = await createImageBitmap(blob);

      this.evictIfNeeded();
      this.map.set(filePath, bmp);
      return bmp;
    } catch {
      return null;
    }
  }

  private evictIfNeeded() {
    while (this.map.size >= this.maxEntries) {
      let victimKey: string | null = null;
      for (const key of this.map.keys()) {
        if (key !== this.pinnedPath) {
          victimKey = key;
          break;
        }
      }
      if (!victimKey) break;
      const bmp = this.map.get(victimKey);
      this.map.delete(victimKey);
      if (bmp) {
        try {
          bmp.close();
        } catch {
          // Ignore
        }
      }
    }
  }
}
