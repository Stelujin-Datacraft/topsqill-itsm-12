import { useEffect, useRef, useState, type ReactNode } from 'react';

const MIN_CHART_WIDTH = 280;
const MIN_CHART_HEIGHT = 220;

/**
 * Draws the chart at a readable size, then scales that drawing down so the
 * whole chart stays visible when the report card is shrunk.
 */
export function ChartFit({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });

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

  const ready = frame.width > 0 && frame.height > 0;
  const drawWidth = ready ? Math.max(frame.width, MIN_CHART_WIDTH) : 0;
  const drawHeight = ready ? Math.max(frame.height, MIN_CHART_HEIGHT) : 0;
  const scale = ready ? Math.min(1, frame.width / drawWidth, frame.height / drawHeight) : 1;
  const scaledWidth = ready ? drawWidth * scale : 0;
  const scaledHeight = ready ? drawHeight * scale : 0;
  const offsetX = ready ? (frame.width - scaledWidth) / 2 : 0;
  const offsetY = ready ? (frame.height - scaledHeight) / 2 : 0;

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
