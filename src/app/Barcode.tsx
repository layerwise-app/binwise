import { useMemo } from 'react';
import { code128Path, qrPath } from '~/core/barcode';

/** Bars are always black on white, so scanners read them in dark mode too. */
export function Code128({ value, className, height = 40 }: { value: string; className?: string; height?: number }) {
  const { path, width } = useMemo(() => code128Path(value, height), [value, height]);
  return <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio='none' shapeRendering='crispEdges' className={className} role='img' aria-label={`Barcode ${value}`}><rect width={width} height={height} fill='#fff' /><path d={path} fill='#000' /></svg>;
}

export function QrCode({ value, className }: { value: string; className?: string }) {
  const { path, size } = useMemo(() => qrPath(value), [value]);
  return <svg viewBox={`0 0 ${size} ${size}`} shapeRendering='crispEdges' className={className} role='img' aria-label={`QR code ${value}`}><rect width={size} height={size} fill='#fff' /><path d={path} fill='#000' /></svg>;
}
