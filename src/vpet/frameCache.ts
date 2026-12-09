import { convertFileSrc } from "@tauri-apps/api/core";

const ATLAS_CELL_W = 192;
const ATLAS_CELL_H = 208;

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ ||
        (window as unknown as Record<string, unknown>).__TAURI__
    )
  );
}

/**
 * Low-memory LRU ImageBitmap cache supporting:
 * 1) Tauri local filesystem mod frames (`vpetasset://`)
 * 2) Remote HTTP/LAN-streamed mod frames (`http://...` / `https://...`)
 * 3) Built-in mobile/PWA HD sprite atlas cells (`atlas://<row>:<col>`)
 */
export class FrameBitmapCache {
  private maxEntries: number;
  private map = new Map<string, ImageBitmap>();
  private inflight = new Map<string, Promise<ImageBitmap | null>>();
  private pinnedPath: string | null = null;
  private atlasMasterPromise: Promise<ImageBitmap | null> | null = null;

  constructor(maxEntries = 96) {
    this.maxEntries = maxEntries;
  }

  setPinned(filePath: string | null) {
    this.pinnedPath = filePath;
  }

  getSync(filePath: string): ImageBitmap | undefined {
    const bmp = this.map.get(filePath);
    if (bmp) {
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
        // Ignore
      }
    }
    this.map.clear();
    this.inflight.clear();
  }

  private async getAtlasMaster(): Promise<ImageBitmap | null> {
    if (!this.atlasMasterPromise) {
      this.atlasMasterPromise = (async () => {
        try {
          const resp = await fetch("./mobile-pet/spritesheet.png");
          if (!resp.ok) return null;
          const blob = await resp.blob();
          return await createImageBitmap(blob);
        } catch {
          return null;
        }
      })();
    }
    return this.atlasMasterPromise;
  }

  private async decodeBitmap(filePath: string): Promise<ImageBitmap | null> {
    try {
      if (filePath.startsWith("atlas://")) {
        const [rowStr, colStr] = filePath.slice("atlas://".length).split(":");
        const row = Number.parseInt(rowStr, 10) || 0;
        const col = Number.parseInt(colStr, 10) || 0;
        const master = await this.getAtlasMaster();
        if (!master) return null;

        const bmp = await createImageBitmap(
          master,
          col * ATLAS_CELL_W,
          row * ATLAS_CELL_H,
          ATLAS_CELL_W,
          ATLAS_CELL_H
        );
        this.evictIfNeeded();
        this.map.set(filePath, bmp);
        return bmp;
      }

      const url =
        filePath.startsWith("http://") ||
        filePath.startsWith("https://") ||
        filePath.startsWith("data:") ||
        filePath.startsWith("./")
          ? filePath
          : convertFileSrc(filePath, "vpetasset");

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
