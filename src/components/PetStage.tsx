import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MoreHorizontal } from "lucide-react";
import { FrameBitmapCache, isTauriRuntime } from "../vpet/frameCache";
import { PetGraphController } from "../vpet/graphCore";
import { RectBox } from "../vpet/lpsParser";

export interface PetStageHandle {
  isOpaqueAt: (windowX: number, windowY: number) => boolean;
}

interface PetStageProps {
  controller: PetGraphController;
  frameCache: FrameBitmapCache;
  scale: number;
  menuOpen: boolean;
  inRoomDrag?: boolean;
  walkOffsetX?: number;
  onTouchHead: () => void;
  onTouchBody: () => void;
  onPinch: () => void;
  onToggleMenu: () => void;
  onDoubleClickPet: () => void;
  onDragChange: (dragging: boolean) => void;
}

const HIT_GRID_SIZE = 64;

function inRect(x: number, y: number, r: RectBox): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export const PetStage = React.forwardRef<PetStageHandle, PetStageProps>(
  (
    {
      controller,
      frameCache,
      scale,
      menuOpen,
      inRoomDrag = false,
      walkOffsetX = 0,
      onTouchHead,
      onTouchBody,
      onPinch,
      onToggleMenu,
      onDoubleClickPet,
      onDragChange,
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const hitCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const hitAlphaRef = useRef<Uint8ClampedArray | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [roomPos, setRoomPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isDropping, setIsDropping] = useState(false);

    const logicalSize = Math.round(500 * scale);

    useImperativeHandle(ref, () => ({
      isOpaqueAt: (winX: number, winY: number) => {
        const canvas = canvasRef.current;
        const alphaBuf = hitAlphaRef.current;
        if (!canvas || !alphaBuf) return false;

        const rect = canvas.getBoundingClientRect();
        if (
          winX < rect.left ||
          winX > rect.right ||
          winY < rect.top ||
          winY > rect.bottom ||
          rect.width <= 0 ||
          rect.height <= 0
        ) {
          return false;
        }

        const gx = Math.min(
          HIT_GRID_SIZE - 1,
          Math.max(0, Math.floor(((winX - rect.left) / rect.width) * HIT_GRID_SIZE))
        );
        const gy = Math.min(
          HIT_GRID_SIZE - 1,
          Math.max(0, Math.floor(((winY - rect.top) / rect.height) * HIT_GRID_SIZE))
        );

        const alpha = alphaBuf[(gy * HIT_GRID_SIZE + gx) * 4 + 3];
        return alpha > 16;
      },
    }));

    // Main animation render loop
    useEffect(() => {
      if (!hitCanvasRef.current) {
        const hc = document.createElement("canvas");
        hc.width = HIT_GRID_SIZE;
        hc.height = HIT_GRID_SIZE;
        hitCanvasRef.current = hc;
      }

      let rafId = 0;
      let lastTime = performance.now();
      let lastRenderedPath = "";
      let lastPrefetchedClipId = "";
      let destroyed = false;

      const drawBitmap = (bmp: ImageBitmap, path: string) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.round(logicalSize * dpr);
        const targetH = Math.round(logicalSize * dpr);

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bmp, 0, 0, targetW, targetH);

        frameCache.setPinned(path);

        // Refresh 64x64 alpha mask once per frame change
        const hc = hitCanvasRef.current;
        const hctx = hc?.getContext("2d", { willReadFrequently: true });
        if (hc && hctx) {
          hctx.clearRect(0, 0, HIT_GRID_SIZE, HIT_GRID_SIZE);
          hctx.drawImage(bmp, 0, 0, HIT_GRID_SIZE, HIT_GRID_SIZE);
          hitAlphaRef.current = hctx.getImageData(0, 0, HIT_GRID_SIZE, HIT_GRID_SIZE).data;
        }
      };

      const renderFramePath = (framePath: string | null) => {
        if (!framePath || framePath === lastRenderedPath) return;

        const syncBmp = frameCache.getSync(framePath);
        if (syncBmp) {
          lastRenderedPath = framePath;
          drawBitmap(syncBmp, framePath);
          return;
        }

        frameCache.load(framePath).then((bmp) => {
          if (destroyed || !bmp) return;
          if (controller.getCurrentFramePath() === framePath || !lastRenderedPath) {
            lastRenderedPath = framePath;
            drawBitmap(bmp, framePath);
          }
        });
      };

      const step = (now: number) => {
        const dt = now - lastTime;
        lastTime = now;

        controller.tick(dt);

        const active = controller.getActiveInfo();
        if (active.clip && active.clip.id !== lastPrefetchedClipId) {
          lastPrefetchedClipId = active.clip.id;
          frameCache.prefetchClip(active.clip.frames.map((f) => f.filePath));
        }

        renderFramePath(controller.getCurrentFramePath());
        rafId = requestAnimationFrame(step);
      };

      // Initial draw
      const initInfo = controller.getActiveInfo();
      if (initInfo.clip) {
        lastPrefetchedClipId = initInfo.clip.id;
        frameCache.prefetchClip(initInfo.clip.frames.map((f) => f.filePath));
      }
      renderFramePath(controller.getCurrentFramePath());
      rafId = requestAnimationFrame(step);

      return () => {
        destroyed = true;
        cancelAnimationFrame(rafId);
      };
    }, [controller, frameCache, logicalSize]);

    // Drag (Raise) & Touch / Pinch handler
    const handlePointerDown = async (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;

      const canvas = canvasRef.current;
      if (!canvas) return;

      // Ignore clicks on transparent pixels
      const alphaBuf = hitAlphaRef.current;
      const rect = canvas.getBoundingClientRect();
      if (alphaBuf && rect.width > 0 && rect.height > 0) {
        const gx = Math.min(
          HIT_GRID_SIZE - 1,
          Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * HIT_GRID_SIZE))
        );
        const gy = Math.min(
          HIT_GRID_SIZE - 1,
          Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * HIT_GRID_SIZE))
        );
        if (alphaBuf[(gy * HIT_GRID_SIZE + gx) * 4 + 3] <= 16) {
          return;
        }
      }

      const startScreenX = e.screenX;
      const startScreenY = e.screenY;
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const startRoomX = roomPos.x;
      const startRoomY = roomPos.y;

      let baseWinX = 0;
      let baseWinY = 0;
      if (!inRoomDrag && isTauriRuntime()) {
        try {
          const bounds = await invoke<{ winX: number; winY: number }>("get_screen_bounds");
          baseWinX = bounds.winX;
          baseWinY = bounds.winY;
        } catch {
          // Ignore in browser preview
        }
      }

      let draggingNow = false;
      let staticTimer: number | null = null;
      let inDynamic = false;

      const onMove = (ev: PointerEvent) => {
        const dx = inRoomDrag ? ev.clientX - startClientX : ev.screenX - startScreenX;
        const dy = inRoomDrag ? ev.clientY - startClientY : ev.screenY - startScreenY;

        if (!draggingNow && Math.hypot(dx, dy) > 7) {
          draggingNow = true;
          setIsDropping(false);
          setIsDragging(true);
          onDragChange(true);
          if (controller.hasAnyClip("Raised_Dynamic")) {
            controller.play({ graphType: "Raised_Dynamic", holdLoop: true });
            inDynamic = true;
          } else {
            controller.play({ graphType: "Raised_Static", holdLoop: true });
          }
        }

        if (draggingNow) {
          if (inRoomDrag) {
            const maxX = Math.max(80, (window.innerWidth - logicalSize * 0.45) / 2);
            const minY = -Math.max(140, window.innerHeight * 0.48);
            const nextX = Math.max(-maxX, Math.min(maxX, startRoomX + dx));
            const nextY = Math.max(minY, Math.min(20, startRoomY + dy));
            setRoomPos({ x: nextX, y: nextY });
          } else if (isTauriRuntime()) {
            invoke("move_pet_window", {
              x: baseWinX + dx,
              y: baseWinY + dy,
            }).catch(() => {});
          }

          if (!inDynamic && controller.hasAnyClip("Raised_Dynamic")) {
            controller.play({ graphType: "Raised_Dynamic", holdLoop: true });
            inDynamic = true;
          }

          if (staticTimer) window.clearTimeout(staticTimer);
          staticTimer = window.setTimeout(() => {
            if (draggingNow && controller.hasAnyClip("Raised_Static")) {
              controller.play({ graphType: "Raised_Static", holdLoop: true });
              inDynamic = false;
            }
          }, 220);
        }
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        if (staticTimer) window.clearTimeout(staticTimer);

        if (draggingNow) {
          setIsDragging(false);
          onDragChange(false);
          if (inRoomDrag) {
            setIsDropping(true);
            setRoomPos((prev) => ({ x: prev.x, y: 0 }));
          }
          // Play landing C_End from Raised_Static
          if (controller.hasAnyClip("Raised_Static")) {
            controller.play({ graphType: "Raised_Static", holdLoop: true });
            controller.releaseHold(true);
          } else {
            controller.playDefault();
          }
          return;
        }

        // Clean tap -> map to VPet 500x500 coordinate space
        const curRect = canvas.getBoundingClientRect();
        const vx = ((startClientX - curRect.left) / curRect.width) * 500;
        const vy = ((startClientY - curRect.top) / curRect.height) * 500;
        const cfg = controller.getModel().config;

        if (inRect(vx, vy, cfg.pinch) && controller.hasAnyClip("Common", "pinch")) {
          onPinch();
        } else if (inRect(vx, vy, cfg.touchHead)) {
          onTouchHead();
        } else if (inRect(vx, vy, cfg.touchBody)) {
          onTouchBody();
        } else if (vy < 210) {
          onTouchHead();
        } else {
          onTouchBody();
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    };

    const totalOffsetX = inRoomDrag ? roomPos.x + walkOffsetX : 0;
    const totalOffsetY = inRoomDrag ? roomPos.y : 0;
    const shadowScale = Math.max(0.5, 1 + totalOffsetY / 380);

    return (
      <div
        className="pet-stage-wrap"
        style={{
          width: logicalSize,
          height: logicalSize,
          transform: inRoomDrag
            ? `translate3d(${totalOffsetX}px, ${totalOffsetY}px, 0)`
            : undefined,
          transition: inRoomDrag && isDropping ? "transform 0.34s cubic-bezier(0.22, 1.18, 0.4, 1)" : undefined,
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onToggleMenu();
        }}
      >
        {inRoomDrag && (
          <div
            className="mobile-pet-shadow"
            style={{
              transform: `translateX(-50%) scale(${shadowScale})`,
            }}
          />
        )}
        <canvas
          ref={canvasRef}
          className={`pet-canvas ui-interactive ${isDragging ? "dragging" : ""}`}
          style={{ width: logicalSize, height: logicalSize }}
          onPointerDown={handlePointerDown}
          onDoubleClick={onDoubleClickPet}
        />

        <button
          type="button"
          className={`pet-hover-trigger ui-interactive ${menuOpen ? "active" : ""}`}
          data-ui-interactive="true"
          title="展开桌宠环形菜单"
          onClick={onToggleMenu}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
    );
  }
);
