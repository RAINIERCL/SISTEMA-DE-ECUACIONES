import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Term, TermType } from '../types';
import { TermToken } from './VisualAssets';

export type InlineSubstitutionPhase =
    | 'READY_TO_FLY'
    | 'FLYING'
    | 'INSIDE_PARENS'
    | 'TERM_MULTIPLYING'
    | 'TERM_DONE';

export interface InlineSubstitutionState {
    sourceEqId: number;
    sourceSide: 'lhs' | 'rhs';
    targetEqId: number;
    targetTermId: string;
    variable: TermType;
    multiplier: number;
    multiplierFraction?: { n: number; d: number };
    expression: Term[];
    computedTerms: Term[];
    phase: InlineSubstitutionPhase;
    /** Number of inner terms already multiplied (0..expression.length). */
    appliedCount: number;
    /** Index of the term currently receiving the moving multiplier during TERM_MULTIPLYING. */
    activeTermIndex: number;
}

interface InlineSubstitutionBlockProps {
    state: InlineSubstitutionState;
    isLightMode: boolean;
    slotRef?: (el: HTMLDivElement | null) => void;
    onTermMultiplyComplete?: () => void;
}

const formatNum = (val: number, fraction?: { n: number; d: number }, showPlus = false): string => {
    if (fraction && fraction.d !== 1) {
        const prefix = fraction.n > 0 && showPlus ? '+' : '';
        return `${prefix}${fraction.n}/${fraction.d}`;
    }
    const rounded = Math.round(val * 1000) / 1000;
    const prefix = rounded > 0 && showPlus ? '+' : '';
    return `${prefix}${rounded}`;
};

export const formatTermLabel = (t: Term, showPlus = true): string => {
    const suffix = t.type === 'c' ? '' : t.type;
    return `${formatNum(t.value, t.fraction, showPlus)}${suffix}`;
};

export const formatMultiplierLabel = (value: number, fraction?: { n: number; d: number }): string =>
    formatNum(value, fraction, false);

const easeInOutCubic = (t: number) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const MULT_TRAVEL_MS = 700;
const MULT_HOLD_BEFORE_FLIP_MS = 280;
const MULT_FLIP_HOLD_MS = 650;
const MULT_TOTAL_MS = MULT_TRAVEL_MS + MULT_HOLD_BEFORE_FLIP_MS + MULT_FLIP_HOLD_MS;

export const InlineSubstitutionBlock: React.FC<InlineSubstitutionBlockProps> = ({
    state,
    isLightMode,
    slotRef,
    onTermMultiplyComplete,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const multRef = useRef<HTMLDivElement>(null);
    const termRefs = useRef<Array<HTMLDivElement | null>>([]);
    const onCompleteRef = useRef(onTermMultiplyComplete);
    onCompleteRef.current = onTermMultiplyComplete;

    const {
        multiplier,
        multiplierFraction,
        expression,
        computedTerms,
        phase,
        appliedCount,
        activeTermIndex,
    } = state;

    const multText = formatMultiplierLabel(multiplier, multiplierFraction);
    const [flyState, setFlyState] = useState<{
        x: number;
        y: number;
        scale: number;
        opacity: number;
        badgeText: string;
        showResult: boolean;
        sx: number;
        sy: number;
        ex: number;
        ey: number;
    } | null>(null);
    const [flippedActive, setFlippedActive] = useState(false);

    // Animate the outside multiplier physically gliding directly onto the active inner term,
    // pulsing on top of it, and transforming it into the multiplied result.
    useEffect(() => {
        if (phase !== 'TERM_MULTIPLYING') {
            setFlyState(null);
            setFlippedActive(false);
            return;
        }

        const multEl = multRef.current;
        const targetEl = termRefs.current[activeTermIndex];
        const term = expression[activeTermIndex];
        const resultTerm = computedTerms[activeTermIndex];
        if (!multEl || !targetEl || !term || !resultTerm) {
            onCompleteRef.current?.();
            return;
        }

        let rafId = 0;
        let startTime: number | null = null;
        let finished = false;
        let flipped = false;
        setFlippedActive(false);

        const opLabel = `${multText} × (${formatTermLabel(term, true)})`;
        const resLabel = `= ${formatTermLabel(resultTerm, true)}`;

        const tick = (now: number) => {
            if (startTime === null) startTime = now;
            const elapsed = now - startTime;

            const mRect = multEl.getBoundingClientRect();
            const tRect = targetEl.getBoundingClientRect();
            const sx = mRect.left + mRect.width / 2;
            const sy = mRect.top + mRect.height / 2;
            const ex = tRect.left + tRect.width / 2;
            const ey = tRect.top + tRect.height / 2;

            if (elapsed < MULT_TRAVEL_MS) {
                const raw = Math.min(1, elapsed / MULT_TRAVEL_MS);
                const e = easeInOutCubic(raw);
                const lift = Math.sin(e * Math.PI) * 52;
                const x = sx + (ex - sx) * e;
                const y = sy + (ey - sy) * e - lift;
                const scale = 1 + Math.sin(e * Math.PI) * 0.28;
                setFlyState({
                    x,
                    y,
                    scale,
                    opacity: 1,
                    badgeText: opLabel,
                    showResult: false,
                    sx,
                    sy,
                    ex,
                    ey,
                });
            } else if (elapsed < MULT_TRAVEL_MS + MULT_HOLD_BEFORE_FLIP_MS) {
                const p = (elapsed - MULT_TRAVEL_MS) / MULT_HOLD_BEFORE_FLIP_MS;
                setFlyState({
                    x: ex,
                    y: ey,
                    scale: 1.15 - p * 0.12,
                    opacity: 1,
                    badgeText: opLabel,
                    showResult: false,
                    sx,
                    sy,
                    ex,
                    ey,
                });
            } else if (elapsed < MULT_TOTAL_MS) {
                if (!flipped) {
                    flipped = true;
                    setFlippedActive(true);
                }
                const p = (elapsed - MULT_TRAVEL_MS - MULT_HOLD_BEFORE_FLIP_MS) / MULT_FLIP_HOLD_MS;
                setFlyState({
                    x: ex,
                    y: ey,
                    scale: 1.05 + (1 - p) * 0.18,
                    opacity: Math.max(0, 1 - Math.max(0, (p - 0.35) / 0.65)),
                    badgeText: resLabel,
                    showResult: true,
                    sx,
                    sy,
                    ex,
                    ey,
                });
            } else if (!finished) {
                finished = true;
                setFlyState(null);
                onCompleteRef.current?.();
                return;
            }

            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [phase, activeTermIndex, expression, computedTerms, multText]);

    const showInsertedTerms =
        phase === 'INSIDE_PARENS' || phase === 'TERM_MULTIPLYING' || phase === 'TERM_DONE';
    const isSlotActive = phase === 'READY_TO_FLY' || phase === 'FLYING';
    const isAllDone = phase === 'TERM_DONE' && appliedCount >= expression.length && expression.length > 0;

    return (
        <div
            ref={containerRef}
            className={`relative inline-flex items-center gap-1 md:gap-1.5 px-2.5 py-2 rounded-2xl border-[3px] transition-all duration-300 ${
                isAllDone
                    ? isLightMode
                        ? 'border-emerald-600 bg-emerald-50/90 shadow-[0_0_24px_rgba(16,185,129,0.28)]'
                        : 'border-emerald-400 bg-emerald-950/40 shadow-[0_0_28px_rgba(16,185,129,0.3)]'
                    : phase === 'TERM_MULTIPLYING'
                        ? isLightMode
                            ? 'border-fuchsia-600 bg-fuchsia-50/90 shadow-[0_0_24px_rgba(192,38,211,0.25)]'
                            : 'border-fuchsia-400 bg-fuchsia-950/50 shadow-[0_0_30px_rgba(232,121,249,0.3)]'
                        : isLightMode
                            ? 'border-purple-600 bg-purple-50 shadow-[0_0_20px_rgba(147,51,234,0.2)]'
                            : 'border-purple-400 bg-purple-950/50 shadow-[0_0_25px_rgba(168,85,247,0.35)]'
            }`}
        >
            {/* Outside multiplier coefficient */}
            <div
                ref={multRef}
                className={`px-2.5 md:px-3 py-1.5 rounded-xl font-black text-xl md:text-3xl shadow-md transition-all duration-300 ${
                    phase === 'TERM_MULTIPLYING'
                        ? 'bg-fuchsia-600 text-white scale-110 ring-4 ring-fuchsia-300/70'
                        : isAllDone
                            ? 'bg-emerald-600 text-white opacity-60'
                            : 'bg-purple-600 text-white'
                }`}
            >
                {multText}
            </div>

            {/* Opening parenthesis */}
            <span
                className={`text-4xl md:text-6xl font-black leading-none select-none transition-colors ${
                    isAllDone
                        ? (isLightMode ? 'text-emerald-700' : 'text-emerald-300')
                        : (isLightMode ? 'text-purple-700' : 'text-purple-300')
                }`}
            >
                (
            </span>

            {/* Inner slot / inserted expression */}
            <div
                ref={slotRef}
                className="flex flex-wrap items-center justify-center gap-1 md:gap-2 min-w-[76px] transition-all duration-300"
            >
                {!showInsertedTerms ? (
                    <div
                        className={`h-[72px] rounded-xl border-2 border-dashed flex items-center justify-center px-3 transition-all duration-300 ${
                            isSlotActive
                                ? isLightMode
                                    ? 'border-purple-600 bg-purple-100/90 text-purple-700 animate-pulse'
                                    : 'border-purple-300 bg-purple-900/50 text-purple-200 animate-pulse'
                                : 'border-purple-400/80'
                        }`}
                        style={{ minWidth: `${Math.max(82, expression.length * 64)}px` }}
                    >
                        <span className="text-lg md:text-2xl font-black tracking-tight opacity-85">
                            {state.variable}
                        </span>
                    </div>
                ) : expression.length === 0 ? (
                    <span className={`text-2xl font-black px-3 ${isLightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                        0
                    </span>
                ) : (
                    expression.map((term, idx) => {
                        const isActiveAnimating = phase === 'TERM_MULTIPLYING' && idx === activeTermIndex;
                        const isAlreadyApplied = idx < appliedCount || (isActiveAnimating && flippedActive);
                        const isNextTarget =
                            (phase === 'INSIDE_PARENS' && idx === 0) ||
                            (phase === 'TERM_DONE' && idx === appliedCount);
                        const displayTerm = isAlreadyApplied ? computedTerms[idx] : term;

                        return (
                            <div
                                key={`${term.id}-${idx}`}
                                ref={el => {
                                    termRefs.current[idx] = el;
                                }}
                                className={`relative transition-all duration-300 rounded-2xl ${
                                    isActiveAnimating && flippedActive
                                        ? 'scale-115 ring-4 ring-emerald-400/80 shadow-[0_0_24px_rgba(16,185,129,0.75)]'
                                        : isActiveAnimating
                                            ? 'scale-105 ring-4 ring-fuchsia-400/70'
                                            : isAlreadyApplied
                                                ? 'ring-2 ring-emerald-500/60 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                                                : isNextTarget
                                                    ? 'ring-2 ring-dashed ring-purple-500/70'
                                                    : ''
                                }`}
                            >
                                <div className="scale-90 md:scale-95 origin-center">
                                    <TermToken
                                        term={{
                                            ...displayTerm,
                                            isNew: isActiveAnimating && flippedActive,
                                        }}
                                    />
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Closing parenthesis */}
            <span
                className={`text-4xl md:text-6xl font-black leading-none select-none transition-colors ${
                    isAllDone
                        ? (isLightMode ? 'text-emerald-700' : 'text-emerald-300')
                        : (isLightMode ? 'text-purple-700' : 'text-purple-300')
                }`}
            >
                )
            </span>

            {/* Single moving multiplier overlay rendered in document.body with pure clean arc (no text/numbers above) */}
            {flyState &&
                createPortal(
                    <div className="fixed inset-0 pointer-events-none z-[130]">
                        <svg className="w-full h-full overflow-visible">
                            <defs>
                                <marker
                                    id="dist-pure-arrow-purple"
                                    markerWidth="9"
                                    markerHeight="9"
                                    refX="7"
                                    refY="3.5"
                                    orient="auto"
                                >
                                    <path d="M0,0 L0,7 L8,3.5 z" fill={isLightMode ? '#9333ea' : '#e879f9'} />
                                </marker>
                                <marker
                                    id="dist-pure-arrow-green"
                                    markerWidth="9"
                                    markerHeight="9"
                                    refX="7"
                                    refY="3.5"
                                    orient="auto"
                                >
                                    <path d="M0,0 L0,7 L8,3.5 z" fill="#10b981" />
                                </marker>
                            </defs>
                            <path
                                d={`M ${flyState.sx} ${flyState.sy} Q ${(flyState.sx + flyState.ex) / 2} ${Math.min(flyState.sy, flyState.ey) - 56} ${flyState.ex} ${flyState.ey}`}
                                fill="none"
                                stroke={flyState.showResult ? '#10b981' : (isLightMode ? '#9333ea' : '#e879f9')}
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                opacity={flyState.opacity * 0.9}
                                markerEnd={flyState.showResult ? 'url(#dist-pure-arrow-green)' : 'url(#dist-pure-arrow-purple)'}
                            />
                        </svg>

                        {/* Floating multiplier chip moving onto the target term */}
                        <div
                            className={`fixed left-0 top-0 px-3.5 py-1.5 rounded-xl font-black text-2xl md:text-3xl text-white border-2 border-white shadow-[0_10px_30px_rgba(192,38,211,0.55)] ${
                                flyState.showResult ? 'bg-emerald-600' : 'bg-fuchsia-600'
                            }`}
                            style={{
                                transform: `translate(${flyState.x}px, ${flyState.y}px) translate(-50%, -50%) scale(${flyState.scale})`,
                                opacity: flyState.showResult ? Math.min(1, flyState.opacity * 0.45) : flyState.opacity,
                                willChange: 'transform, opacity',
                            }}
                        >
                            {multText}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};

interface SubstitutionFlightOverlayProps {
    state: InlineSubstitutionState;
    isLightMode: boolean;
    getSourceElement: () => HTMLDivElement | null;
    getTargetSlotElement: () => HTMLDivElement | null;
    onFlightComplete: () => void;
}

interface FlightCoords {
    sx: number;
    sy: number;
    ex: number;
    ey: number;
    cx: number;
    cy: number;
}

const FLIGHT_DURATION_MS = 1050;

export const SubstitutionFlightOverlay: React.FC<SubstitutionFlightOverlayProps> = ({
    state,
    isLightMode,
    getSourceElement,
    getTargetSlotElement,
    onFlightComplete,
}) => {
    const [coords, setCoords] = useState<FlightCoords | null>(null);
    const [progress, setProgress] = useState(0);
    const completedRef = useRef(false);
    const onCompleteRef = useRef(onFlightComplete);
    onCompleteRef.current = onFlightComplete;

    const { phase, expression } = state;

    const measure = () => {
        const srcEl = getSourceElement();
        const dstEl = getTargetSlotElement();
        if (!srcEl || !dstEl) return null;
        const sRect = srcEl.getBoundingClientRect();
        const dRect = dstEl.getBoundingClientRect();
        const sx = sRect.left + sRect.width / 2;
        const sy = sRect.top + sRect.height / 2;
        const ex = dRect.left + dRect.width / 2;
        const ey = dRect.top + dRect.height / 2;
        const dx = ex - sx;
        const arcOffset = Math.max(70, Math.min(180, Math.abs(dx) * 0.45 + 75));
        const dir = dx >= 0 ? 1 : -1;
        const cx = (sx + ex) / 2 + dir * arcOffset;
        const cy = (sy + ey) / 2;
        return { sx, sy, ex, ey, cx, cy };
    };

    useLayoutEffect(() => {
        if (phase !== 'READY_TO_FLY' && phase !== 'FLYING') {
            setCoords(null);
            return;
        }
        const update = () => {
            const next = measure();
            if (next) setCoords(next);
        };
        update();
        const raf = requestAnimationFrame(update);
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', update, true);
        };
    }, [phase, state.sourceEqId, state.sourceSide, state.targetEqId, state.targetTermId]);

    useEffect(() => {
        if (phase !== 'FLYING') {
            completedRef.current = false;
            setProgress(0);
            return;
        }

        let rafId = 0;
        let startTime: number | null = null;
        completedRef.current = false;

        const tick = (now: number) => {
            if (startTime === null) startTime = now;
            const raw = Math.min(1, (now - startTime) / FLIGHT_DURATION_MS);
            const eased = easeInOutCubic(raw);
            setProgress(eased);
            if (raw < 1) {
                rafId = requestAnimationFrame(tick);
            } else if (!completedRef.current) {
                completedRef.current = true;
                onCompleteRef.current();
            }
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [phase]);

    if ((phase !== 'READY_TO_FLY' && phase !== 'FLYING') || !coords) return null;

    const { sx, sy, ex, ey, cx, cy } = coords;
    const t = progress;
    const inv = 1 - t;
    const curX = inv * inv * sx + 2 * inv * t * cx + t * t * ex;
    const curY = inv * inv * sy + 2 * inv * t * cy + t * t * ey;
    const scale = phase === 'FLYING' ? 1 + Math.sin(t * Math.PI) * 0.14 - t * 0.08 : 1;
    const pathD = `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`;
    const strokeColor = isLightMode ? '#9333ea' : '#e879f9';

    return createPortal(
        <div className="fixed inset-0 pointer-events-none z-[120]">
            <svg className="w-full h-full overflow-visible">
                <defs>
                    <marker
                        id="sub-flight-arrow"
                        markerWidth="10"
                        markerHeight="10"
                        refX="8"
                        refY="4"
                        orient="auto"
                    >
                        <path d="M0,0 L0,8 L9,4 z" fill={strokeColor} />
                    </marker>
                </defs>
                <path
                    d={pathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={phase === 'FLYING' ? 4.5 : 3.5}
                    strokeDasharray={phase === 'FLYING' ? 'none' : '10 8'}
                    strokeLinecap="round"
                    opacity={phase === 'FLYING' ? 0.85 : 0.7}
                    markerEnd="url(#sub-flight-arrow)"
                    style={
                        phase === 'FLYING'
                            ? {
                                  filter: 'drop-shadow(0 0 8px rgba(192,38,211,0.65))',
                              }
                            : undefined
                    }
                />
                <circle
                    cx={sx}
                    cy={sy}
                    r={phase === 'FLYING' ? 7 : 9}
                    fill={strokeColor}
                    opacity={phase === 'FLYING' ? 0.5 : 0.85}
                />
            </svg>

            {phase === 'FLYING' && (
                <div
                    className={`fixed left-0 top-0 flex items-center gap-1.5 md:gap-2 px-3 py-2 rounded-2xl border-[3px] shadow-[0_14px_45px_rgba(147,51,234,0.55)] ${
                        isLightMode
                            ? 'bg-white/95 border-purple-600'
                            : 'bg-purple-950/95 border-fuchsia-400'
                    }`}
                    style={{
                        transform: `translate(${curX}px, ${curY}px) translate(-50%, -50%) scale(${scale})`,
                        willChange: 'transform',
                    }}
                >
                    {expression.length === 0 ? (
                        <span className="text-2xl font-black px-2 text-purple-600">0</span>
                    ) : (
                        expression.map((term, idx) => (
                            <div key={`fly-${term.id}-${idx}`} className="scale-90 origin-center">
                                <TermToken term={{ ...term, isNew: true }} />
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>,
        document.body
    );
};
