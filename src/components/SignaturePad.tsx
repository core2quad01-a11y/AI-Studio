import React, {useCallback, useEffect, useRef} from 'react';
import {Eraser} from 'lucide-react';

interface SignaturePadProps {
  value: string;
  onChange: (dataUrl: string, hasInk: boolean) => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({value, onChange}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasInkRef = useRef(Boolean(value));

  const setupContext = useCallback((canvas: HTMLCanvasElement, preserveImage?: string) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || rect.width < 20) return;

    const cssWidth = rect.width;
    const cssHeight = 176;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const pixelW = Math.round(cssWidth * dpr);
    const pixelH = Math.round(cssHeight * dpr);

    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      const snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      if (snapshot.width > 0 && snapshot.height > 0) {
        snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
      }

      canvas.width = pixelW;
      canvas.height = pixelH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (snapshot.width > 0 && snapshot.height > 0 && hasInkRef.current) {
        ctx.drawImage(snapshot, 0, 0, snapshot.width, snapshot.height, 0, 0, cssWidth, cssHeight);
      } else if (preserveImage) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, cssWidth, cssHeight);
        };
        img.src = preserveImage;
      }
    } else {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      }
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const raf = requestAnimationFrame(() => setupContext(canvas, value));
    const onResize = () => setupContext(canvas);
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [setupContext, value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    setupContext(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawingRef.current = true;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
    const {x, y} = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const {x, y} = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    hasInkRef.current = true;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (hasInkRef.current) {
        onChange(canvas.toDataURL('image/png'), true);
      }
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasInkRef.current = false;
    onChange('', false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <label className="text-sm font-semibold text-slate-800">
          Assinatura Eletrônica do Técnico <span className="text-rose-600">*</span>
        </label>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 cursor-pointer"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span>Limpar assinatura</span>
        </button>
      </div>
      <div className="relative overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="block h-[176px] w-full cursor-crosshair touch-none"
        />
        <span className="pointer-events-none absolute right-3 bottom-2 text-xs text-slate-400">
          Assine com o dedo ou mouse
        </span>
      </div>
    </div>
  );
};
