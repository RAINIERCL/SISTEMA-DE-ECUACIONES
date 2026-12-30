import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, ZoomIn, ZoomOut, Crosshair } from 'lucide-react';

export interface PlottedPoint {
    x: number;
    y: number;
    label: string;
}

export interface LineEquation {
    a: number;
    b: number;
    c: number;
}

interface GeoGebraPlaneProps {
    isLightMode: boolean;
    eq1Points: PlottedPoint[];
    eq2Points: PlottedPoint[];
    eq1Line: LineEquation | null;
    eq2Line: LineEquation | null;
    eq1Label?: string;
    eq2Label?: string;
    intersection: { x: number; y: number } | null;
    isFullscreen: boolean;
    onToggleFullscreen: () => void;
    resetSignal?: number;
}

const formatCoord = (val: number): string => {
    const rounded = Math.round(val * 100) / 100;
    if (Math.abs(rounded) < 1e-9) return '0';
    return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
};

const getNiceGridStep = (pxPerUnit: number): number => {
    const targetPx = 70;
    const rawStep = targetPx / Math.max(pxPerUnit, 1e-4);
    const pow10 = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const normalized = rawStep / pow10;
    if (normalized <= 1.2) return pow10;
    if (normalized <= 2.4) return 2 * pow10;
    if (normalized <= 5.5) return 5 * pow10;
    return 10 * pow10;
};

/** Clips ax + by = c to the bounding box [xMin, xMax] x [yMin, yMax]. */
const clipLineToBounds = (
    line: LineEquation,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number
): [{ x: number; y: number }, { x: number; y: number }] | null => {
    const { a, b, c } = line;
    const candidates: Array<{ x: number; y: number }> = [];
    const eps = 1e-6;

    if (Math.abs(b) > eps) {
        const yAtMin = (c - a * xMin) / b;
        if (yAtMin >= yMin - eps && yAtMin <= yMax + eps) candidates.push({ x: xMin, y: yAtMin });
        const yAtMax = (c - a * xMax) / b;
        if (yAtMax >= yMin - eps && yAtMax <= yMax + eps) candidates.push({ x: xMax, y: yAtMax });
    }
    if (Math.abs(a) > eps) {
        const xAtMin = (c - b * yMin) / a;
        if (xAtMin >= xMin - eps && xAtMin <= xMax + eps) candidates.push({ x: xAtMin, y: yMin });
        const xAtMax = (c - b * yMax) / a;
        if (xAtMax >= xMin - eps && xAtMax <= xMax + eps) candidates.push({ x: xAtMax, y: yMax });
    }

    // Deduplicate corners
    const unique: Array<{ x: number; y: number }> = [];
    for (const pt of candidates) {
        if (!unique.some(u => Math.hypot(u.x - pt.x, u.y - pt.y) < 1e-4)) {
            unique.push(pt);
        }
    }
    if (unique.length < 2) return null;
    return [unique[0], unique[1]];
};

export const GeoGebraPlane: React.FC<GeoGebraPlaneProps> = ({
    isLightMode,
    eq1Points,
    eq2Points,
    eq1Line,
    eq2Line,
    eq1Label,
    eq2Label,
    intersection,
    isFullscreen,
    onToggleFullscreen,
    resetSignal = 0,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ width: 560, height: 480 });
    // Center in world coordinates + pixels per unit
    const [view, setView] = useState({ cx: 0, cy: 0, scale: 34 });
    const [isPanning, setIsPanning] = useState(false);
    const panRef = useRef<{ pointerId: number; startX: number; startY: number; startCx: number; startCy: number } | null>(null);
    const hoverBadgeRef = useRef<HTMLSpanElement | null>(null);

    // Allow Escape key to exit fullscreen plane immediately
    useEffect(() => {
        if (!isFullscreen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onToggleFullscreen();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isFullscreen, onToggleFullscreen]);

    // Track container dimensions accurately (normal + fullscreen)
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const update = () => {
            const rect = el.getBoundingClientRect();
            if (rect.width > 10 && rect.height > 10) {
                setSize({ width: rect.width, height: rect.height });
            }
        };
        update();
        const raf = requestAnimationFrame(update);
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [isFullscreen]);

    const handleResetView = useCallback(() => {
        const pts: Array<{ x: number; y: number }> = [
            ...eq1Points,
            ...eq2Points,
            ...(intersection ? [intersection] : []),
        ];
        if (pts.length === 0) {
            const defaultScale = Math.max(24, Math.min(44, Math.min(size.width, size.height) / 14));
            setView({ cx: 0, cy: 0, scale: defaultScale });
            return;
        }
        let minX = -3;
        let maxX = 3;
        let minY = -3;
        let maxY = 3;
        pts.forEach(p => {
            minX = Math.min(minX, p.x);
            maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y);
            maxY = Math.max(maxY, p.y);
        });
        const spanX = Math.max(8, (maxX - minX) * 1.45);
        const spanY = Math.max(8, (maxY - minY) * 1.45);
        const scale = Math.max(12, Math.min(72, Math.min(size.width / spanX, size.height / spanY)));
        setView({
            cx: (minX + maxX) / 2,
            cy: (minY + maxY) / 2,
            scale,
        });
    }, [eq1Points, eq2Points, intersection, size.width, size.height]);

    // Reset view when new problem loads
    useEffect(() => {
        const defaultScale = Math.max(24, Math.min(44, Math.min(size.width, size.height) / 14));
        setView({ cx: 0, cy: 0, scale: defaultScale });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resetSignal]);

    // World <-> Screen transforms
    const toScreenX = useCallback((wx: number) => size.width / 2 + (wx - view.cx) * view.scale, [size.width, view.cx, view.scale]);
    const toScreenY = useCallback((wy: number) => size.height / 2 - (wy - view.cy) * view.scale, [size.height, view.cy, view.scale]);
    const toWorldX = useCallback((sx: number) => view.cx + (sx - size.width / 2) / view.scale, [size.width, view.cx, view.scale]);
    const toWorldY = useCallback((sy: number) => view.cy - (sy - size.height / 2) / view.scale, [size.height, view.cy, view.scale]);

    const handleZoom = (factor: number, anchorSx?: number, anchorSy?: number) => {
        setView(prev => {
            const nextScale = Math.max(6, Math.min(180, prev.scale * factor));
            if (anchorSx === undefined || anchorSy === undefined) {
                return { ...prev, scale: nextScale };
            }
            const wxBefore = prev.cx + (anchorSx - size.width / 2) / prev.scale;
            const wyBefore = prev.cy - (anchorSy - size.height / 2) / prev.scale;
            const nextCx = wxBefore - (anchorSx - size.width / 2) / nextScale;
            const nextCy = wyBefore + (anchorSy - size.height / 2) / nextScale;
            return { cx: nextCx, cy: nextCy, scale: nextScale };
        });
    };

    const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
        handleZoom(factor, sx, sy);
    };

    const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.currentTarget.setPointerCapture(e.pointerId);
        panRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startCx: view.cx,
            startCy: view.cy,
        };
        setIsPanning(true);
    };

    const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        if (hoverBadgeRef.current) {
            hoverBadgeRef.current.textContent = `(${formatCoord(toWorldX(sx))}, ${formatCoord(toWorldY(sy))})`;
            hoverBadgeRef.current.style.opacity = '1';
        }

        const pan = panRef.current;
        if (!pan || pan.pointerId !== e.pointerId) return;
        const { startX, startY, startCx, startCy } = pan;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        setView(prev => ({
            ...prev,
            cx: startCx - dx / prev.scale,
            cy: startCy + dy / prev.scale,
        }));
    };

    const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
        if (panRef.current && panRef.current.pointerId === e.pointerId) {
            try {
                e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
                // ignore
            }
            panRef.current = null;
            setIsPanning(false);
        }
    };

    const bounds = useMemo(() => {
        const xMin = toWorldX(0);
        const xMax = toWorldX(size.width);
        const yMax = toWorldY(0);
        const yMin = toWorldY(size.height);
        return { xMin, xMax, yMin, yMax };
    }, [size.width, size.height, toWorldX, toWorldY]);

    const grid = useMemo(() => {
        const step = getNiceGridStep(view.scale);
        const minorStep = step / 2;
        const xMajors: number[] = [];
        const yMajors: number[] = [];
        const xMinors: number[] = [];
        const yMinors: number[] = [];

        const firstX = Math.floor(bounds.xMin / step) * step;
        for (let x = firstX; x <= bounds.xMax + step; x += step) {
            const clean = Math.round(x * 1e6) / 1e6;
            xMajors.push(clean);
        }
        const firstY = Math.floor(bounds.yMin / step) * step;
        for (let y = firstY; y <= bounds.yMax + step; y += step) {
            const clean = Math.round(y * 1e6) / 1e6;
            yMajors.push(clean);
        }

        if (minorStep * view.scale >= 18) {
            const firstMinorX = Math.floor(bounds.xMin / minorStep) * minorStep;
            for (let x = firstMinorX; x <= bounds.xMax + minorStep; x += minorStep) {
                const clean = Math.round(x * 1e6) / 1e6;
                if (Math.abs(Math.round(clean / step) * step - clean) > 1e-5) xMinors.push(clean);
            }
            const firstMinorY = Math.floor(bounds.yMin / minorStep) * minorStep;
            for (let y = firstMinorY; y <= bounds.yMax + minorStep; y += minorStep) {
                const clean = Math.round(y * 1e6) / 1e6;
                if (Math.abs(Math.round(clean / step) * step - clean) > 1e-5) yMinors.push(clean);
            }
        }

        return { xMajors, yMajors, xMinors, yMinors };
    }, [bounds, view.scale]);

    const axisXScreen = toScreenY(0);
    const axisYScreen = toScreenX(0);
    const clampedAxisX = Math.max(18, Math.min(size.height - 18, axisXScreen));
    const clampedAxisY = Math.max(24, Math.min(size.width - 18, axisYScreen));

    const seg1 = eq1Line ? clipLineToBounds(eq1Line, bounds.xMin - 1, bounds.xMax + 1, bounds.yMin - 1, bounds.yMax + 1) : null;
    const seg2 = eq2Line ? clipLineToBounds(eq2Line, bounds.xMin - 1, bounds.xMax + 1, bounds.yMin - 1, bounds.yMax + 1) : null;

    const palette = isLightMode
        ? {
              bg: '#ffffff',
              gridMinor: '#f1f5f9',
              gridMajor: '#cbd5e1',
              axis: '#0f172a',
              tickText: '#0f172a',
              eq1: '#0e7490',
              eq1Fill: '#06b6d4',
              eq2: '#be185d',
              eq2Fill: '#ec4899',
              sol: '#059669',
              labelBg: 'rgba(255,255,255,0.97)',
              labelBorder: 'rgba(148,163,184,0.6)',
          }
        : {
              bg: '#0b1220',
              gridMinor: 'rgba(51,65,85,0.28)',
              gridMajor: 'rgba(100,116,139,0.45)',
              axis: '#f8fafc',
              tickText: '#f1f5f9',
              eq1: '#22d3ee',
              eq1Fill: '#06b6d4',
              eq2: '#f472b6',
              eq2Fill: '#ec4899',
              sol: '#10b981',
              labelBg: 'rgba(15,23,42,0.96)',
              labelBorder: 'rgba(100,116,139,0.6)',
          };

    const tickFontSize = isFullscreen ? 20 : 17;
    const axisLabelSize = isFullscreen ? 27 : 23;
    const pointFontSize = isFullscreen ? 19 : 16;
    const pointPillH = isFullscreen ? 40 : 34;
    const solFontSize = isFullscreen ? 21 : 18;
    const solPillH = isFullscreen ? 44 : 38;

    const renderPoint = (
        pt: PlottedPoint,
        color: string,
        fill: string,
        key: string,
        labelOffsetY: number
    ) => {
        const sx = toScreenX(pt.x);
        const sy = toScreenY(pt.y);
        const axisYSx = toScreenX(0);
        const axisXSy = toScreenY(0);
        const text = `${pt.label}(${formatCoord(pt.x)}, ${formatCoord(pt.y)})`;
        const charW = pointFontSize * 0.63;
        const pillW = Math.max(96, text.length * charW + 24);
        const labelX = Math.max(8, sx + pillW + 14 > size.width ? sx - pillW - 14 : sx + 14);
        const rawLabelY = sy + labelOffsetY;
        const clampedLabelY = Math.max(54, Math.min(size.height - pointPillH - 52, rawLabelY));

        return (
            <g key={key} className="pointer-events-none">
                {/* Dashed guides to X and Y axes */}
                <line
                    x1={sx}
                    y1={sy}
                    x2={sx}
                    y2={axisXSy}
                    stroke={color}
                    strokeWidth={2.4}
                    strokeDasharray="6 5"
                    opacity={0.72}
                />
                <line
                    x1={sx}
                    y1={sy}
                    x2={axisYSx}
                    y2={sy}
                    stroke={color}
                    strokeWidth={2.4}
                    strokeDasharray="6 5"
                    opacity={0.72}
                />
                {/* Halo & Point */}
                <circle cx={sx} cy={sy} r={isFullscreen ? 17 : 15} fill={fill} opacity={0.26} />
                <circle cx={sx} cy={sy} r={isFullscreen ? 10 : 8.5} fill={fill} stroke="#ffffff" strokeWidth={3} />
                {/* Coordinate Pill */}
                <g transform={`translate(${labelX}, ${clampedLabelY})`}>
                    <rect
                        width={pillW}
                        height={pointPillH}
                        rx={10}
                        fill={palette.labelBg}
                        stroke={color}
                        strokeWidth={2.8}
                    />
                    <text
                        x={pillW / 2}
                        y={pointPillH / 2 + pointFontSize * 0.36}
                        textAnchor="middle"
                        fill={color}
                        fontSize={pointFontSize}
                        fontWeight={900}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                        {text}
                    </text>
                </g>
            </g>
        );
    };

    const toolbarBtnClass = `p-2 rounded-lg border shadow-sm transition-all active:scale-95 ${
        isLightMode
            ? 'bg-white/95 border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-950'
            : 'bg-slate-900/90 border-slate-600 text-slate-200 hover:bg-slate-800 hover:text-white'
    }`;

    const planeContent = (
        <div
            className={`${
                isFullscreen
                    ? 'fixed inset-0 z-[250] w-screen h-screen'
                    : 'relative w-full h-full'
            } flex flex-col overflow-hidden transition-colors duration-200 ${
                isLightMode ? 'bg-white border-l border-slate-300' : 'bg-[#0b1220] border-l border-slate-700/70'
            }`}
        >
            {/* Top GeoGebra-style Toolbar */}
            <div
                className={`absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none`}
            >
                <div
                    className={`pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border backdrop-blur-md shadow-sm ${
                        isLightMode
                            ? 'bg-white/95 border-slate-300 text-slate-700'
                            : 'bg-slate-900/90 border-slate-700 text-slate-200'
                    }`}
                >
                    <span className="text-[11px] font-black uppercase tracking-wider">Plano Cartesiano</span>
                    <span
                        ref={hoverBadgeRef}
                        style={{ opacity: 0 }}
                        className={`hidden sm:inline-block ml-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold transition-opacity duration-100 ${
                            isLightMode ? 'bg-slate-100 text-slate-700' : 'bg-slate-800 text-slate-200'
                        }`}
                    >
                        (0, 0)
                    </span>
                </div>

                <div className="pointer-events-auto flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => handleZoom(1.25)}
                        className={toolbarBtnClass}
                        title="Acercar (Zoom +)"
                        aria-label="Acercar"
                    >
                        <ZoomIn className="w-4 h-4 md:w-5 md:h-5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => handleZoom(1 / 1.25)}
                        className={toolbarBtnClass}
                        title="Alejar (Zoom -)"
                        aria-label="Alejar"
                    >
                        <ZoomOut className="w-4 h-4 md:w-5 md:h-5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleResetView}
                        className={toolbarBtnClass}
                        title="Centrar plano"
                        aria-label="Centrar plano"
                    >
                        <Crosshair className="w-4 h-4 md:w-5 md:h-5" />
                    </button>
                    <button
                        type="button"
                        onClick={onToggleFullscreen}
                        className={`flex items-center gap-1.5 rounded-lg border font-black shadow-md transition-all active:scale-95 ${
                            isFullscreen
                                ? 'px-3.5 py-2 text-xs md:text-sm bg-rose-600 hover:bg-rose-500 border-white text-white'
                                : 'px-2.5 py-2 text-xs bg-indigo-600 hover:bg-indigo-500 border-indigo-400 text-white'
                        }`}
                        title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Ver plano en pantalla completa'}
                        aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                    >
                        {isFullscreen ? <Minimize2 className="w-4 h-4 md:w-5 md:h-5" /> : <Maximize2 className="w-4 h-4" />}
                        <span>{isFullscreen ? 'SALIR' : 'AMPLIAR'}</span>
                    </button>
                </div>
            </div>

            {/* Interactive SVG Plane */}
            <div
                ref={containerRef}
                className={`flex-1 w-full h-full relative touch-none ${isPanning ? 'cursor-move' : 'cursor-default'}`}
                style={{ cursor: isPanning ? 'move' : 'default' }}
            >
                <svg
                    width={size.width}
                    height={size.height}
                    onWheel={handleWheel}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onPointerLeave={() => {
                        if (hoverBadgeRef.current) hoverBadgeRef.current.style.opacity = '0';
                    }}
                    className={`block w-full h-full select-none ${isPanning ? 'cursor-move' : 'cursor-default'}`}
                    style={{ background: palette.bg, cursor: isPanning ? 'move' : 'default' }}
                >
                    <defs>
                        <marker id="ggb-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                            <path d="M0,0 L8,4 L0,8 L2,4 z" fill={palette.axis} />
                        </marker>
                    </defs>

                    {/* Minor Grid */}
                    <g>
                        {grid.xMinors.map(x => (
                            <line
                                key={`xm-${x}`}
                                x1={toScreenX(x)}
                                y1={0}
                                x2={toScreenX(x)}
                                y2={size.height}
                                stroke={palette.gridMinor}
                                strokeWidth={1}
                            />
                        ))}
                        {grid.yMinors.map(y => (
                            <line
                                key={`ym-${y}`}
                                x1={0}
                                y1={toScreenY(y)}
                                x2={size.width}
                                y2={toScreenY(y)}
                                stroke={palette.gridMinor}
                                strokeWidth={1}
                            />
                        ))}
                    </g>

                    {/* Major Grid */}
                    <g>
                        {grid.xMajors.map(x => (
                            <line
                                key={`xM-${x}`}
                                x1={toScreenX(x)}
                                y1={0}
                                x2={toScreenX(x)}
                                y2={size.height}
                                stroke={palette.gridMajor}
                                strokeWidth={1}
                            />
                        ))}
                        {grid.yMajors.map(y => (
                            <line
                                key={`yM-${y}`}
                                x1={0}
                                y1={toScreenY(y)}
                                x2={size.width}
                                y2={toScreenY(y)}
                                stroke={palette.gridMajor}
                                strokeWidth={1}
                            />
                        ))}
                    </g>

                    {/* X & Y Axes */}
                    <line
                        x1={0}
                        y1={axisXScreen}
                        x2={size.width - 4}
                        y2={axisXScreen}
                        stroke={palette.axis}
                        strokeWidth={2.8}
                        markerEnd="url(#ggb-arrow)"
                    />
                    <line
                        x1={axisYScreen}
                        y1={size.height}
                        x2={axisYScreen}
                        y2={4}
                        stroke={palette.axis}
                        strokeWidth={2.8}
                        markerEnd="url(#ggb-arrow)"
                    />

                    {/* Axis labels x, y */}
                    <text
                        x={size.width - 20}
                        y={Math.max(24, Math.min(size.height - 10, axisXScreen - 12))}
                        fill={palette.axis}
                        fontSize={axisLabelSize}
                        fontWeight={900}
                        fontStyle="italic"
                        fontFamily="Georgia, serif"
                        paintOrder="stroke"
                        stroke={palette.bg}
                        strokeWidth={5}
                        strokeLinejoin="round"
                    >
                        x
                    </text>
                    <text
                        x={Math.max(12, Math.min(size.width - 24, axisYScreen + 14))}
                        y={Math.max(26, Math.min(size.height - 20, 62))}
                        fill={palette.axis}
                        fontSize={axisLabelSize}
                        fontWeight={900}
                        fontStyle="italic"
                        fontFamily="Georgia, serif"
                        paintOrder="stroke"
                        stroke={palette.bg}
                        strokeWidth={5}
                        strokeLinejoin="round"
                    >
                        y
                    </text>

                    {/* Tick Labels (large, bold, with background halo for instant readability) */}
                    <g className="pointer-events-none">
                        {grid.xMajors.map(x => {
                            if (Math.abs(x) < 1e-6) return null;
                            const sx = toScreenX(x);
                            if (sx < 18 || sx > size.width - 22) return null;
                            const ty = clampedAxisX + tickFontSize + 10 > size.height - 8
                                ? clampedAxisX - 10
                                : clampedAxisX + tickFontSize + 6;
                            return (
                                <text
                                    key={`xt-${x}`}
                                    x={sx}
                                    y={ty}
                                    textAnchor="middle"
                                    fill={palette.tickText}
                                    fontSize={tickFontSize}
                                    fontWeight={900}
                                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                    paintOrder="stroke"
                                    stroke={palette.bg}
                                    strokeWidth={5}
                                    strokeLinejoin="round"
                                >
                                    {formatCoord(x)}
                                </text>
                            );
                        })}
                        {grid.yMajors.map(y => {
                            if (Math.abs(y) < 1e-6) return null;
                            const sy = toScreenY(y);
                            if (sy < 22 || sy > size.height - 16) return null;
                            const placeRight = clampedAxisY - 12 < 36;
                            return (
                                <text
                                    key={`yt-${y}`}
                                    x={placeRight ? clampedAxisY + 12 : clampedAxisY - 12}
                                    y={sy + tickFontSize * 0.35}
                                    textAnchor={placeRight ? 'start' : 'end'}
                                    fill={palette.tickText}
                                    fontSize={tickFontSize}
                                    fontWeight={900}
                                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                    paintOrder="stroke"
                                    stroke={palette.bg}
                                    strokeWidth={5}
                                    strokeLinejoin="round"
                                >
                                    {formatCoord(y)}
                                </text>
                            );
                        })}
                    </g>

                    {/* Line 1 */}
                    {seg1 && (
                        <line
                            x1={toScreenX(seg1[0].x)}
                            y1={toScreenY(seg1[0].y)}
                            x2={toScreenX(seg1[1].x)}
                            y2={toScreenY(seg1[1].y)}
                            stroke={palette.eq1}
                            strokeWidth={4.5}
                            strokeLinecap="round"
                            className="animate-in fade-in duration-700"
                        />
                    )}

                    {/* Line 2 */}
                    {seg2 && (
                        <line
                            x1={toScreenX(seg2[0].x)}
                            y1={toScreenY(seg2[0].y)}
                            x2={toScreenX(seg2[1].x)}
                            y2={toScreenY(seg2[1].y)}
                            stroke={palette.eq2}
                            strokeWidth={4.5}
                            strokeLinecap="round"
                            className="animate-in fade-in duration-700"
                        />
                    )}

                    {/* Points Ec. 1 */}
                    {eq1Points.map((p, idx) => renderPoint(p, palette.eq1, palette.eq1Fill, `p1-${idx}`, idx % 2 === 0 ? -44 : 16))}

                    {/* Points Ec. 2 */}
                    {eq2Points.map((p, idx) => renderPoint(p, palette.eq2, palette.eq2Fill, `p2-${idx}`, idx % 2 === 0 ? 18 : -46))}

                    {/* Intersection Solution */}
                    {intersection && (() => {
                        const sx = toScreenX(intersection.x);
                        const sy = toScreenY(intersection.y);
                        const axisYSx = toScreenX(0);
                        const axisXSy = toScreenY(0);
                        const text = `Solución (${formatCoord(intersection.x)}, ${formatCoord(intersection.y)})`;
                        const pillW = Math.max(170, text.length * (solFontSize * 0.62) + 28);
                        const lx = Math.max(10, Math.min(size.width - pillW - 10, sx - pillW / 2));
                        const ly = sy - solPillH - 18 < 54 ? sy + 20 : sy - solPillH - 18;
                        return (
                            <g className="pointer-events-none">
                                <line x1={sx} y1={sy} x2={sx} y2={axisXSy} stroke={palette.sol} strokeWidth={2.8} strokeDasharray="6 5" opacity={0.85} />
                                <line x1={sx} y1={sy} x2={axisYSx} y2={sy} stroke={palette.sol} strokeWidth={2.8} strokeDasharray="6 5" opacity={0.85} />
                                <circle cx={sx} cy={sy} r={20} fill={palette.sol} opacity={0.22} className="animate-ping" />
                                <circle cx={sx} cy={sy} r={14} fill={palette.sol} opacity={0.34} />
                                <circle cx={sx} cy={sy} r={10} fill={palette.sol} stroke="#ffffff" strokeWidth={3} />
                                <g transform={`translate(${lx}, ${ly})`}>
                                    <rect width={pillW} height={solPillH} rx={11} fill={palette.sol} stroke="#ffffff" strokeWidth={2.6} />
                                    <text
                                        x={pillW / 2}
                                        y={solPillH / 2 + solFontSize * 0.36}
                                        textAnchor="middle"
                                        fill="#ffffff"
                                        fontSize={solFontSize}
                                        fontWeight={900}
                                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                                    >
                                        {text}
                                    </text>
                                </g>
                            </g>
                        );
                    })()}
                </svg>
            </div>

            {/* Bottom Legend & Hint */}
            <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
                {(eq1Label || eq2Label || intersection) && (
                    <div
                        className={`pointer-events-auto flex flex-wrap items-center gap-3 px-4 py-2 rounded-xl border-2 backdrop-blur-md shadow-md text-sm md:text-base font-black ${
                            isLightMode
                                ? 'bg-white/95 border-slate-300 text-slate-800'
                                : 'bg-slate-900/90 border-slate-600 text-slate-100'
                        }`}
                    >
                        {eq1Label && (
                            <span className="flex items-center gap-2 font-mono">
                                <span className="w-4 h-1.5 rounded-full" style={{ background: palette.eq1 }} />
                                <span style={{ color: palette.eq1 }}>Ec. 1: {eq1Label}</span>
                            </span>
                        )}
                        {eq2Label && (
                            <span className="flex items-center gap-2 font-mono">
                                <span className="w-4 h-1.5 rounded-full" style={{ background: palette.eq2 }} />
                                <span style={{ color: palette.eq2 }}>Ec. 2: {eq2Label}</span>
                            </span>
                        )}
                    </div>
                )}

                <div
                    className={`hidden sm:block ml-auto px-2.5 py-1 rounded-lg border text-[10px] font-semibold backdrop-blur-md ${
                        isLightMode
                            ? 'bg-white/85 border-slate-200 text-slate-500'
                            : 'bg-slate-900/75 border-slate-700/80 text-slate-400'
                    }`}
                >
                    Arrastra para mover · Rueda o +/− para zoom{isFullscreen ? ' · Esc para salir' : ''}
                </div>
            </div>
        </div>
    );

    if (isFullscreen) {
        return (
            <>
                <div className="w-full h-full" />
                {createPortal(planeContent, document.body)}
            </>
        );
    }

    return planeContent;
};
