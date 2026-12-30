import React, { useState } from 'react';
import { Term, TermType } from '../types';

interface TermTokenProps {
    term: Term;
    onClick?: () => void;
    onDragStart?: (e: React.DragEvent) => void;
    onDragEnd?: () => void;
    onDrop?: (e: React.DragEvent) => void;
    isAnimTarget?: boolean;
    animData?: any;
    draggedType?: TermType | null;
}

// Helper to force decimal to fraction for display if the state missed it
const decimalToFraction = (val: number) => {
    const tolerance = 1.0E-6;
    let h1 = 1, h2 = 0, k1 = 0, k2 = 1;
    let b = val;
    do {
        let a = Math.floor(b);
        let aux = h1; h1 = a * h1 + h2; h2 = aux;
        aux = k1; k1 = a * k1 + k2; k2 = aux;
        b = 1 / (b - a);
    } while (Math.abs(val - h1 / k1) > val * tolerance);
    
    // Handle signs
    if (k1 < 0) { k1 = -k1; h1 = -h1; }
    return { n: h1, d: k1 };
};

export const TermToken: React.FC<TermTokenProps> = ({ term, onClick, onDragStart, onDragEnd, onDrop, isAnimTarget, animData, draggedType }) => {
    const { type, value, fraction, isDeleting, isNew } = term;
    const isZero = value === 0 && (!fraction || fraction.n === 0);
    const isPositive = value >= 0;
    const [isHovered, setIsHovered] = useState(false);
    
    // Logic for displaying value: Fraction vs Integer
    const renderValue = () => {
        // 0. Explicit Zero Display - BIG AND CENTERED
        if (isZero) return <span className="font-black tracking-tighter text-4xl md:text-5xl pointer-events-none drop-shadow-[0_4px_4px_rgba(0,0,0,0.8)] z-[100] text-white absolute inset-0 flex items-center justify-center">0</span>;

        // 1. If explicit fraction object exists and is not integer (d=1)
        if (fraction && fraction.d !== 1) {
            return (
                <div className="flex flex-col items-center justify-center font-black pointer-events-none z-50 mr-0.5 scale-110" style={{ lineHeight: '0.85' }}>
                    <span className="border-b-2 border-current px-1 block text-sm md:text-base">{fraction.n}</span>
                    <span className="block text-sm md:text-base">{fraction.d}</span>
                </div>
            );
        }
        
        // 2. SAFETY NET: If no fraction object, but value is DECIMAL (float), convert it on the fly
        if (!Number.isInteger(value) && Math.abs(value) > 0.0001) {
             const derived = decimalToFraction(value);
             if (derived.d !== 1) {
                return (
                    <div className="flex flex-col items-center justify-center font-black pointer-events-none z-50 mr-0.5 scale-110" style={{ lineHeight: '0.85' }}>
                        <span className="border-b-2 border-current px-1 block text-sm md:text-base">{derived.n}</span>
                        <span className="block text-sm md:text-base">{derived.d}</span>
                    </div>
                );
             }
        }

        // 3. Integer Rendering
        const displayVal = value > 0 ? `+${Math.round(value)}` : `${Math.round(value)}`;
        // Adjusted text size for smaller tokens
        return <span className="font-black tracking-tighter text-2xl md:text-3xl pointer-events-none drop-shadow-md z-50">{displayVal}</span>;
    };

    const getBgColor = () => {
        if (isZero) return '#6b7280'; // gray-500
        if (type === 'x') return isPositive ? '#2563eb' : '#dc2626'; // blue-600 : red-600
        if (type === 'y') return isPositive ? '#c026d3' : '#ea580c'; // fuchsia-600 : orange-600
        return isPositive ? '#facc15' : '#475569'; // yellow-400 : slate-600
    };

    const getBorderColor = () => {
        if (isZero) return '#9ca3af';
        if (type === 'x') return isPositive ? '#60a5fa' : '#f87171';
        if (type === 'y') return isPositive ? '#e879f9' : '#fb923c';
        return isPositive ? '#fef08a' : '#94a3b8';
    };

    const textClass = (type === 'c' && isPositive && !isZero) ? 'text-black' : 'text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.8)]';
    const mainColor = getBgColor();
    const borderColor = getBorderColor();

    const highlightClass = isNew ? 'scale-125 z-20 brightness-125' : '';
    const animOpacity = isAnimTarget && animData?.step !== 'fly' ? 'opacity-30' : 'opacity-100';

    // CONSTANTS - OPTIMIZED FOR MOBILE
    const SIZE = 64; // Reduced from 80px
    const DEPTH = 12; // Reduced depth
    const SKEW = 45; // Degrees for isometric skew

    const renderShape = () => {
        // NOTE: All shapes have pointer-events-none because interaction is handled by the parent container + hitbox
        if (type === 'x') {
            // ROBUST 2.5D CUBE (CSS SKEW ART)
            return (
                <div className="relative pointer-events-none" style={{ width: `${SIZE}px`, height: `${SIZE}px` }}>
                    {/* TOP FACE (Lighter) */}
                    <div style={{
                        position: 'absolute',
                        top: `-${DEPTH}px`,
                        left: `${DEPTH/2}px`,
                        width: '100%',
                        height: `${DEPTH}px`,
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        transform: `skewX(-${SKEW}deg)`,
                        filter: 'brightness(130%)',
                        zIndex: 1,
                    }} />

                    {/* RIGHT FACE (Darker) */}
                    <div style={{
                        position: 'absolute',
                        top: `-${DEPTH/2}px`,
                        right: `-${DEPTH}px`,
                        width: `${DEPTH}px`,
                        height: '100%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        transform: `skewY(-${SKEW}deg)`,
                        filter: 'brightness(70%)',
                        zIndex: 1,
                    }} />

                    {/* FRONT FACE (Main) */}
                    <div style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10, // On top
                        boxShadow: 'inset 0 0 10px rgba(0,0,0,0.1)',
                    }} className={textClass}>
                        <div className="flex items-center justify-center w-full h-full">
                            {renderValue()}
                            {!isZero && <span className="text-3xl md:text-4xl font-black mb-1 ml-0.5 opacity-100 leading-none" style={{ textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>x</span>}
                        </div>
                    </div>
                </div>
            );
        } else if (type === 'y') {
            // ROBUST 2.5D CYLINDER (Stacked layers)
            return (
                 <div className="relative pointer-events-none" style={{ width: `${SIZE}px`, height: `${SIZE}px` }}>
                    {/* TOP CAP (Oval) */}
                    <div style={{
                        position: 'absolute',
                        top: '-8px',
                        left: 0,
                        width: '100%',
                        height: '16px',
                        borderRadius: '50%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        filter: 'brightness(120%)',
                        zIndex: 20,
                        boxShadow: 'inset 0 2px 4px rgba(255,255,255,0.4)',
                    }}></div>
                    
                    {/* BOTTOM CAP (Oval - for rounded bottom look) */}
                    <div style={{
                        position: 'absolute',
                        bottom: '-8px',
                        left: 0,
                        width: '100%',
                        height: '16px',
                        borderRadius: '50%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        zIndex: 5,
                        filter: 'brightness(80%)',
                    }}></div>

                    {/* BODY (Rectangle covering middle) */}
                    <div style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '100%',
                        backgroundColor: mainColor,
                        borderLeft: `2px solid ${borderColor}`,
                        borderRight: `2px solid ${borderColor}`,
                        zIndex: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxShadow: 'inset -10px 0 15px rgba(0,0,0,0.2), inset 5px 0 5px rgba(255,255,255,0.1)', // Fake roundness
                    }} className={textClass}>
                        <div className="flex items-center justify-center w-full h-full pt-1">
                            {renderValue()}
                            {!isZero && <span className="text-3xl md:text-4xl font-black mb-2 ml-0.5 opacity-100 leading-none" style={{ textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>y</span>}
                        </div>
                    </div>
                </div>
            );
        } else {
            // SPHERE (Standard with inset shadow)
            return (
                <div style={{ width: `${SIZE}px`, height: `${SIZE}px` }} className={`relative flex items-center justify-center transition-transform hover:scale-110 pointer-events-none ${textClass}`}>
                     <div style={{
                         width: '100%', height: '100%', borderRadius: '50%',
                         backgroundColor: mainColor, border: `4px solid ${borderColor}`,
                         boxShadow: 'inset -8px -8px 15px rgba(0,0,0,0.4), inset 5px 5px 15px rgba(255,255,255,0.4), 0 5px 10px rgba(0,0,0,0.3)',
                         display: 'flex', alignItems: 'center', justifyContent: 'center',
                     }}>
                        {renderValue()}
                     </div>
                </div>
            );
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        if (onDrop) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move"; // Explicitly indicate drop is allowed
        }
    };

    const handleDragEnter = (e: React.DragEvent) => {
        if (draggedType === type) {
            setIsHovered(true);
        }
    };

    const handleDragLeave = (e: React.DragEvent) => {
        setIsHovered(false);
    };

    // Need extra margin right and top for the extrusion to not clip
    // Reduced margins for tighter packing
    const wrapperMargin = type === 'x' ? '14px 14px 8px 8px' : '10px';

    // Yellow glow effect style - EXTREMELY VISIBLE
    const hoverEffectClass = isHovered ? 'scale-110 border-4 border-yellow-400 shadow-[0_0_50px_10px_rgba(250,204,21,1)] z-50 ring-4 ring-yellow-400 rounded-xl bg-yellow-500/20' : '';

    return (
        <div 
            onClick={(e) => { e.stopPropagation(); onClick?.(); }}
            draggable={!!onDragStart}
            onDragStart={onDragStart}
            onDragEnd={() => { onDragEnd?.(); setIsHovered(false); }}
            onDragOver={handleDragOver}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDrop={(e) => { setIsHovered(false); onDrop?.(e); }}
            className={`
                flex flex-col items-center transition-all duration-100 draggable-token relative
                cursor-grab active:cursor-grabbing
                ${isDeleting ? 'animate-implode' : 'animate-float'}
                ${highlightClass}
                ${animOpacity}
                ${hoverEffectClass}
            `}
            style={{ 
                margin: wrapperMargin,
                touchAction: 'none', // CRITICAL for mobile drag support
                userSelect: 'none',
                WebkitUserSelect: 'none'
            }} 
            title={`Valor: ${value}`}
            onMouseDown={(e) => e.stopPropagation()} 
        >
            {/* 
                THE INVISIBLE HITBOX 
                This covers the entire area + overflow to ensure touch events are captured by THIS div (the draggable one)
                and not lost to 3D transforms or inner elements.
            */}
            <div className="absolute inset-0 z-50 bg-transparent scale-125" style={{ touchAction: 'none' }}></div>

            {renderShape()}
        </div>
    );
};

export const TrayIcon: React.FC<{ type: TermType, val: number, label: string, large?: boolean }> = ({ type, val, label, large = false }) => {
    const isZero = val === 0;
    const isPositive = val >= 0;

    let mainColor = '';
    let borderColor = '';
    if (isZero) {
        mainColor = '#6b7280';
        borderColor = '#9ca3af';
    } else if (type === 'x') {
        mainColor = isPositive ? '#2563eb' : '#dc2626';
        borderColor = isPositive ? '#60a5fa' : '#f87171';
    } else if (type === 'y') {
        mainColor = isPositive ? '#c026d3' : '#ea580c';
        borderColor = isPositive ? '#e879f9' : '#fb923c';
    } else {
        mainColor = isPositive ? '#facc15' : '#475569';
        borderColor = isPositive ? '#fef08a' : '#94a3b8';
    }

    const textClass = (type === 'c' && isPositive && !isZero)
        ? 'text-black'
        : 'text-white drop-shadow-[0_2px_3px_rgba(0,0,0,0.8)]';

    const displayLabel = label.startsWith('+') || label.startsWith('-') ? label : `+${label}`;
    const sizePx = large ? 58 : 44;
    const depthPx = large ? 10 : 8;
    const capH = large ? 13 : 10;
    const fontSizeClass = large ? 'text-base md:text-lg' : 'text-xs md:text-sm';

    if (type === 'x') {
        // 2.5D Cube matching TermToken x
        return (
            <div
                className="relative flex items-center justify-center pointer-events-none transition-transform"
                style={{
                    width: `${sizePx}px`,
                    height: `${sizePx}px`,
                    marginTop: `${depthPx}px`,
                    marginRight: `${depthPx}px`,
                }}
            >
                <div
                    style={{
                        position: 'absolute',
                        top: `-${depthPx}px`,
                        left: `${depthPx / 2}px`,
                        width: '100%',
                        height: `${depthPx}px`,
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        transform: 'skewX(-45deg)',
                        filter: 'brightness(130%)',
                        zIndex: 1,
                    }}
                />
                <div
                    style={{
                        position: 'absolute',
                        top: `-${depthPx / 2}px`,
                        right: `-${depthPx}px`,
                        width: `${depthPx}px`,
                        height: '100%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        transform: 'skewY(-45deg)',
                        filter: 'brightness(70%)',
                        zIndex: 1,
                    }}
                />
                <div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        boxShadow: 'inset 0 0 8px rgba(0,0,0,0.12), 0 6px 12px rgba(0,0,0,0.28)',
                        zIndex: 10,
                    }}
                    className={`flex items-center justify-center font-black tracking-tight ${fontSizeClass} ${textClass}`}
                >
                    {displayLabel}
                </div>
            </div>
        );
    }

    if (type === 'y') {
        // 2.5D Cylinder matching TermToken y
        return (
            <div
                className="relative flex items-center justify-center pointer-events-none transition-transform"
                style={{
                    width: `${sizePx}px`,
                    height: `${sizePx}px`,
                    marginTop: `${Math.round(capH / 2)}px`,
                    marginBottom: `${Math.round(capH / 2)}px`,
                    marginLeft: `${Math.round(depthPx / 2)}px`,
                    marginRight: `${Math.round(depthPx / 2)}px`,
                }}
            >
                <div
                    style={{
                        position: 'absolute',
                        top: `-${Math.round(capH / 2)}px`,
                        left: 0,
                        width: '100%',
                        height: `${capH}px`,
                        borderRadius: '50%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        filter: 'brightness(122%)',
                        zIndex: 20,
                        boxShadow: 'inset 0 2px 3px rgba(255,255,255,0.4)',
                    }}
                />
                <div
                    style={{
                        position: 'absolute',
                        bottom: `-${Math.round(capH / 2)}px`,
                        left: 0,
                        width: '100%',
                        height: `${capH}px`,
                        borderRadius: '50%',
                        backgroundColor: mainColor,
                        border: `2px solid ${borderColor}`,
                        zIndex: 5,
                        filter: 'brightness(78%)',
                    }}
                />
                <div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        backgroundColor: mainColor,
                        borderLeft: `2px solid ${borderColor}`,
                        borderRight: `2px solid ${borderColor}`,
                        boxShadow: 'inset -8px 0 12px rgba(0,0,0,0.22), inset 4px 0 4px rgba(255,255,255,0.12)',
                        zIndex: 10,
                    }}
                    className={`flex items-center justify-center font-black tracking-tight pt-1 ${fontSizeClass} ${textClass}`}
                >
                    {displayLabel}
                </div>
            </div>
        );
    }

    // 3D Sphere / wheel matching TermToken c
    return (
        <div
            className="relative flex items-center justify-center pointer-events-none transition-transform"
            style={{
                width: `${sizePx + 4}px`,
                height: `${sizePx + 4}px`,
                margin: `${Math.round(depthPx / 3)}px`,
            }}
        >
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    borderRadius: '50%',
                    backgroundColor: mainColor,
                    border: `3px solid ${borderColor}`,
                    boxShadow: 'inset -6px -6px 12px rgba(0,0,0,0.38), inset 4px 4px 12px rgba(255,255,255,0.42), 0 5px 10px rgba(0,0,0,0.3)',
                }}
                className={`flex items-center justify-center font-black tracking-tight ${fontSizeClass} ${textClass}`}
            >
                {displayLabel}
            </div>
        </div>
    );
};