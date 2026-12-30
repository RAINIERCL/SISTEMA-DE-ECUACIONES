import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Eraser, Undo2, Trash2, X } from 'lucide-react';

export type MarkerColorKey = 'red' | 'blue' | 'green' | 'black';

interface Point {
    x: number;
    y: number;
}

interface Stroke {
    tool: 'pen' | 'eraser';
    colorKey: MarkerColorKey;
    width: number;
    points: Point[];
}

interface DrawingOverlayProps {
    isActive: boolean;
    onClose: () => void;
    isLightMode: boolean;
    isFullscreen: boolean;
    clearSignal?: number;
}

const MARKER_CONFIG: Array<{
    key: MarkerColorKey;
    label: string;
    lightHex: string;
    darkHex: string;
    swatchClass: string;
}> = [
    { key: 'red', label: 'Plumón rojo', lightHex: '#dc2626', darkHex: '#ef4444', swatchClass: 'bg-red-500' },
    { key: 'blue', label: 'Plumón azul', lightHex: '#2563eb', darkHex: '#3b82f6', swatchClass: 'bg-blue-500' },
    { key: 'green', label: 'Plumón verde', lightHex: '#16a34a', darkHex: '#22c55e', swatchClass: 'bg-green-500' },
    { key: 'black', label: 'Plumón negro', lightHex: '#0f172a', darkHex: '#f8fafc', swatchClass: 'bg-slate-950' },
];

export const DrawingOverlay: React.FC<DrawingOverlayProps> = ({
    isActive,
    onClose,
    isLightMode,
    isFullscreen,
    clearSignal = 0,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const strokesRef = useRef<Stroke[]>([]);
    const currentStrokeRef = useRef<Stroke | null>(null);
    const [strokeCount, setStrokeCount] = useState(0);
    const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
    const [colorKey, setColorKey] = useState<MarkerColorKey>('red');

    const getStrokeHex = useCallback(
        (key: MarkerColorKey) => {
            const cfg = MARKER_CONFIG.find(m => m.key === key) || MARKER_CONFIG[0];
            return isLightMode ? cfg.lightHex : cfg.darkHex;
        },
        [isLightMode]
    );

    const drawStroke = useCallback(
        (ctx: CanvasRenderingContext2D, stroke: Stroke) => {
            if (stroke.points.length === 0) return;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = stroke.width;

            if (stroke.tool === 'eraser') {
                ctx.globalCompositeOperation = 'destination-out';
                ctx.strokeStyle = 'rgba(0,0,0,1)';
                ctx.fillStyle = 'rgba(0,0,0,1)';
            } else {
                ctx.globalCompositeOperation = 'source-over';
                const hex = getStrokeHex(stroke.colorKey);
                ctx.strokeStyle = hex;
                ctx.fillStyle = hex;
            }

            if (stroke.points.length === 1) {
                const pt = stroke.points[0];
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, stroke.width / 2, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
                for (let i = 1; i < stroke.points.length; i++) {
                    const prev = stroke.points[i - 1];
                    const curr = stroke.points[i];
                    const midX = (prev.x + curr.x) / 2;
                    const midY = (prev.y + curr.y) / 2;
                    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
                }
                const last = stroke.points[stroke.points.length - 1];
                ctx.lineTo(last.x, last.y);
                ctx.stroke();
            }
            ctx.restore();
        },
        [getStrokeHex]
    );

    const redrawAll = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dpr = window.devicePixelRatio || 1;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.scale(dpr, dpr);
        for (const stroke of strokesRef.current) {
            drawStroke(ctx, stroke);
        }
        if (currentStrokeRef.current) {
            drawStroke(ctx, currentStrokeRef.current);
        }
        ctx.restore();
    }, [drawStroke]);

    useEffect(() => {
        const container = containerRef.current;
        const canvas = canvasRef.current;
        if (!container || !canvas) return;

        const resizeCanvas = () => {
            const rect = container.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            canvas.width = Math.max(1, Math.floor(rect.width * dpr));
            canvas.height = Math.max(1, Math.floor(rect.height * dpr));
            canvas.style.width = `${rect.width}px`;
            canvas.style.height = `${rect.height}px`;
            redrawAll();
        };

        resizeCanvas();
        const observer = new ResizeObserver(resizeCanvas);
        observer.observe(container);
        return () => observer.disconnect();
    }, [redrawAll]);

    useEffect(() => {
        redrawAll();
    }, [isLightMode, redrawAll]);

    useEffect(() => {
        if (clearSignal > 0) {
            strokesRef.current = [];
            currentStrokeRef.current = null;
            setStrokeCount(0);
            redrawAll();
        }
    }, [clearSignal, redrawAll]);

    const getPointerPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
        const canvas = canvasRef.current!;
        const rect = canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isActive || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const point = getPointerPoint(e);
        const stroke: Stroke = {
            tool,
            colorKey,
            width: tool === 'eraser' ? (isFullscreen ? 32 : 24) : (isFullscreen ? 6 : 4.5),
            points: [point],
        };
        currentStrokeRef.current = stroke;
        redrawAll();
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isActive || !currentStrokeRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        currentStrokeRef.current.points.push(getPointerPoint(e));
        redrawAll();
    };

    const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!currentStrokeRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        strokesRef.current.push(currentStrokeRef.current);
        currentStrokeRef.current = null;
        setStrokeCount(strokesRef.current.length);
        redrawAll();
    };

    const handleUndo = () => {
        if (strokesRef.current.length === 0) return;
        strokesRef.current.pop();
        setStrokeCount(strokesRef.current.length);
        redrawAll();
    };

    const handleClear = () => {
        strokesRef.current = [];
        currentStrokeRef.current = null;
        setStrokeCount(0);
        redrawAll();
    };

    return (
        <div
            ref={containerRef}
            className="absolute inset-0 z-[45] pointer-events-none overflow-hidden"
        >
            <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishStroke}
                onPointerCancel={finishStroke}
                className={`w-full h-full block ${isActive ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'}`}
                style={{ touchAction: isActive ? 'none' : 'auto' }}
            />

            {isActive && (
                <div
                    className={`pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 z-[46] flex items-center ${isFullscreen ? 'gap-2.5 px-4 py-2.5' : 'gap-2 px-3 py-2'} rounded-2xl border shadow-2xl backdrop-blur-xl transition-all ${
                        isLightMode
                            ? 'bg-white/95 border-slate-300 text-slate-800'
                            : 'bg-slate-900/95 border-slate-600 text-slate-100'
                    }`}
                >
                    {MARKER_CONFIG.map(marker => {
                        const isSelected = tool === 'pen' && colorKey === marker.key;
                        const visualClass =
                            marker.key === 'black' && !isLightMode
                                ? 'bg-slate-950 ring-1 ring-white/80'
                                : marker.swatchClass;
                        return (
                            <button
                                key={marker.key}
                                type="button"
                                onClick={() => {
                                    setTool('pen');
                                    setColorKey(marker.key);
                                }}
                                title={
                                    marker.key === 'black' && !isLightMode
                                        ? 'Plumón negro (tinta clara en modo oscuro)'
                                        : marker.label
                                }
                                aria-label={marker.label}
                                className={`${isFullscreen ? 'w-11 h-11' : 'w-9 h-9'} rounded-full flex items-center justify-center transition-all ${
                                    isSelected
                                        ? 'ring-4 ring-cyan-400 scale-110 shadow-lg'
                                        : 'hover:scale-105 opacity-85 hover:opacity-100'
                                }`}
                            >
                                <span
                                    className={`${isFullscreen ? 'w-8 h-8' : 'w-6 h-6'} rounded-full border-2 ${
                                        isLightMode ? 'border-slate-300' : 'border-white/40'
                                    } ${visualClass} shadow-inner`}
                                />
                            </button>
                        );
                    })}

                    <div className={`w-px ${isFullscreen ? 'h-8' : 'h-6'} mx-1 ${isLightMode ? 'bg-slate-300' : 'bg-slate-600'}`} />

                    <button
                        type="button"
                        onClick={() => setTool('eraser')}
                        title="Borrador"
                        aria-label="Borrador"
                        className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-xl transition-all ${
                            tool === 'eraser'
                                ? 'bg-cyan-600 text-white ring-2 ring-cyan-300 shadow-lg'
                                : isLightMode
                                    ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                    >
                        <Eraser className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                    </button>

                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={strokeCount === 0}
                        title="Deshacer último trazo"
                        aria-label="Deshacer último trazo"
                        className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-xl transition-all ${
                            strokeCount === 0
                                ? 'opacity-35 cursor-not-allowed'
                                : isLightMode
                                    ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                    >
                        <Undo2 className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                    </button>

                    <button
                        type="button"
                        onClick={handleClear}
                        disabled={strokeCount === 0}
                        title="Borrar todos los trazos"
                        aria-label="Borrar todos los trazos"
                        className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-xl transition-all ${
                            strokeCount === 0
                                ? 'opacity-35 cursor-not-allowed'
                                : 'bg-red-600/90 text-white hover:bg-red-500'
                        }`}
                    >
                        <Trash2 className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                    </button>

                    <div className={`w-px ${isFullscreen ? 'h-8' : 'h-6'} mx-1 ${isLightMode ? 'bg-slate-300' : 'bg-slate-600'}`} />

                    <button
                        type="button"
                        onClick={onClose}
                        title="Cerrar plumones y seguir moviendo fichas"
                        aria-label="Cerrar plumones"
                        className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-xl transition-all ${
                            isLightMode
                                ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                        }`}
                    >
                        <X className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                    </button>
                </div>
            )}
        </div>
    );
};
