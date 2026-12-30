import { useCallback, useMemo, useRef, useState } from 'react';

export function useSvgZoomPan(viewBoxStr: string, maxZoom = 12) {
  const [vbX, vbY, vbW, vbH] = useMemo(() => viewBoxStr.split(/\s+/).map(Number), [viewBoxStr]);
  const initial = useMemo(() => ({ x: vbX, y: vbY, w: vbW, h: vbH }), [vbX, vbY, vbW, vbH]);
  const [view, setView] = useState(initial);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ pointerId: number; startClientX: number; startClientY: number; startView: typeof initial; dragging: boolean } | null>(null);

  const clamp = useCallback((v: typeof initial) => {
    const minW = vbW / maxZoom, minH = vbH / maxZoom;
    const w = Math.min(vbW, Math.max(minW, v.w));
    const h = Math.min(vbH, Math.max(minH, v.h));
    const x = Math.min(vbX + vbW - w, Math.max(vbX, v.x));
    const y = Math.min(vbY + vbH - h, Math.max(vbY, v.y));
    return { x, y, w, h };
  }, [vbX, vbY, vbW, vbH, maxZoom]);

  const zoomAt = useCallback((factor: number, px: number, py: number) => {
    setView((v) => {
      const focalX = v.x + px * v.w, focalY = v.y + py * v.h;
      const w = v.w * factor, h = v.h * factor;
      return clamp({ x: focalX - px * w, y: focalY - py * h, w, h });
    });
  }, [clamp]);

  const onWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = svgRef.current!.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    zoomAt(Math.exp(e.deltaY * 0.0015), px, py);
  }, [zoomAt]);

  const DRAG_THRESHOLD_PX = 4;

  const onPointerDown = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = { pointerId: e.pointerId, startClientX: e.clientX, startClientY: e.clientY, startView: view, dragging: false };
  }, [view]);

  const onPointerMove = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return;
    const rect = svgRef.current!.getBoundingClientRect();
    if (!drag.current.dragging) {
      const movedPx = Math.hypot(e.clientX - drag.current.startClientX, e.clientY - drag.current.startClientY);
      if (movedPx < DRAG_THRESHOLD_PX) return;
      drag.current.dragging = true;
      (e.currentTarget as Element).setPointerCapture?.(drag.current.pointerId);
    }
    const dx = -((e.clientX - drag.current.startClientX) / rect.width) * drag.current.startView.w;
    const dy = -((e.clientY - drag.current.startClientY) / rect.height) * drag.current.startView.h;
    setView(clamp({ ...drag.current.startView, x: drag.current.startView.x + dx, y: drag.current.startView.y + dy }));
  }, [clamp]);

  const endDrag = useCallback(() => { drag.current = null; }, []);
  const zoomIn = useCallback(() => zoomAt(1 / 1.4, 0.5, 0.5), [zoomAt]);
  const zoomOut = useCallback(() => zoomAt(1.4, 0.5, 0.5), [zoomAt]);
  const reset = useCallback(() => setView(initial), [initial]);
  const zoomToBBox = useCallback((x0: number, y0: number, x1: number, y1: number, pad = 0.25) => {
    const w = (x1 - x0) * (1 + pad), h = (y1 - y0) * (1 + pad);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    setView(clamp({ x: cx - w / 2, y: cy - h / 2, w, h }));
  }, [clamp]);
  const zoomed = view.w < vbW - 0.5;

  return {
    svgRef,
    viewBox: `${view.x} ${view.y} ${view.w} ${view.h}`,
    zoomed,
    handlers: {
      onWheel,
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerLeave: endDrag,
      onPointerCancel: endDrag,
    },
    zoomIn,
    zoomOut,
    reset,
    zoomToBBox,
  };
}
