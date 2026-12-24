import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { labelOverflowBoost, measureLabelOverflow } from './chartFitOverflow';

const MIN_CHART_WIDTH = 280;
const MIN_CHART_HEIGHT = 220;
const MAX_DRAW_WIDTH = 960;
const MAX_DRAW_HEIGHT = 720;

/**
 * Draws the chart at a readable size, then scales that drawing down so the
 * whole chart stays visible when the report card is shrunk.
 * If a label still spills past the drawing, the drawing grows until the label fits.
 */
export function ChartFit({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [boost, setBoost] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const update = () => {
      const width = Math.round(node.clientWidth);
      const height = Math.round(node.clientHeight);
      setFrame((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setBoost({ width: 0, height: 0 });
  }, [frame.width, frame.height]);

  const ready = frame.width > 0 && frame.height > 0;
  const drawWidth = ready ? Math.min(MAX_DRAW_WIDTH, Math.max(frame.width, MIN_CHART_WIDTH) + boost.width) : 0;
  const drawHeight = ready ? Math.min(MAX_DRAW_HEIGHT, Math.max(frame.height, MIN_CHART_HEIGHT) + boost.height) : 0;
  const scale = ready ? Math.min(1, frame.width / drawWidth, frame.height / drawHeight) : 1;
  const scaledWidth = ready ? drawWidth * scale : 0;
  const scaledHeight = ready ? drawHeight * scale : 0;
  const offsetX = ready ? (frame.width - scaledWidth) / 2 : 0;
  const offsetY = ready ? (frame.height - scaledHeight) / 2 : 0;

  useLayoutEffect(() => {
    if (!ready) return;
    const node = frameRef.current;
    if (!node) return;
    const frameId = window.requestAnimationFrame(() => {
      const next = labelOverflowBoost(measureLabelOverflow(node), scale);
      if (next.width === 0 && next.height === 0) return;
      setBoost((prev) => {
        const width = Math.min(MAX_DRAW_WIDTH - Math.max(frame.width, MIN_CHART_WIDTH), prev.width + next.width);
        const height = Math.min(MAX_DRAW_HEIGHT - Math.max(frame.height, MIN_CHART_HEIGHT), prev.height + next.height);
        if (width === prev.width && height === prev.height) return prev;
        return { width: Math.max(0, width), height: Math.max(0, height) };
      });
    });
    return () => window.cancelAnimationFrame(frameId);
  });

  return (
    <div ref={frameRef} className="chart-fit relative h-full w-full min-h-0 min-w-0 overflow-hidden">
      <div
        className="chart-fit-slot"
        style={
          ready
            ? {
                position: 'absolute',
                left: offsetX,
                top: offsetY,
                width: scaledWidth,
                height: scaledHeight,
                overflow: 'hidden',
              }
            : { width: '100%', height: '100%' }
        }
      >
        <div
          className="chart-fit-canvas"
          style={
            ready
              ? {
                  width: drawWidth,
                  height: drawHeight,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }
              : { width: '100%', height: '100%' }
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}
