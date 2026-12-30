import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Dices, Pencil, RefreshCw, Target, AlertTriangle, ArrowRight } from 'lucide-react';
import { EquationState, GraphViewProps, Term } from '../types';
import { GeoGebraPlane, LineEquation, PlottedPoint } from './GeoGebraPlane';

const formatCoord = (val: number): string => {
    const rounded = Math.round(val * 100) / 100;
    if (Math.abs(rounded) < 1e-9) return '0';
    return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
};

const getIsolatedOtherSide = (eq: EquationState): Term[] | null => {
    const isPosY = (list: Term[]) =>
        list.length === 1 && list[0].type === 'y' && Math.abs(list[0].value - 1) < 1e-4;
    if (isPosY(eq.lhs)) return eq.rhs;
    if (isPosY(eq.rhs)) return eq.lhs;
    return null;
};

const isNegativeYOnly = (eq: EquationState): boolean => {
    const check = (list: Term[]) =>
        list.length === 1 && list[0].type === 'y' && Math.abs(list[0].value + 1) < 1e-4;
    return check(eq.lhs) || check(eq.rhs);
};

/** Returns the exact constant y value ONLY when the other side is fully reduced (no x/y, at most 1 constant chip). */
const getReducedConstantY = (eq: EquationState): number | null => {
    const other = getIsolatedOtherSide(eq);
    if (!other) return null;
    if (other.some(t => t.type !== 'c')) return null;
    if (other.length === 0) return 0;
    if (other.length === 1) {
        const t = other[0];
        return t.fraction ? t.fraction.n / t.fraction.d : t.value;
    }
    return null;
};

const hasXOnOtherSide = (eq: EquationState): boolean => {
    const other = getIsolatedOtherSide(eq);
    return Boolean(other && other.some(t => t.type === 'x'));
};

const lineFromIsolatedEq = (eq: EquationState): LineEquation | null => {
    const other = getIsolatedOtherSide(eq);
    if (!other) return null;
    const m = other
        .filter(t => t.type === 'x')
        .reduce((acc, t) => acc + (t.fraction ? t.fraction.n / t.fraction.d : t.value), 0);
    const k = other
        .filter(t => t.type === 'c')
        .reduce((acc, t) => acc + (t.fraction ? t.fraction.n / t.fraction.d : t.value), 0);
    // y = mx + k  =>  -mx + y = k
    return { a: -m, b: 1, c: k };
};

const cloneEq = (eq: EquationState): EquationState => JSON.parse(JSON.stringify(eq));

const formatTermPlain = (t: Term, lead: boolean): string => {
    const val = t.fraction ? t.fraction.n / t.fraction.d : t.value;
    const isFrac = t.fraction && t.fraction.d !== 1;
    const absN = t.fraction ? Math.abs(t.fraction.n) : Math.abs(val);
    const sign = val < 0 ? (lead ? '-' : '- ') : (lead ? '' : '+ ');
    const suffix = t.type === 'c' ? '' : t.type;
    if (t.type !== 'c' && !isFrac && Math.abs(absN - 1) < 1e-4) {
        return `${sign}${suffix}`;
    }
    const numStr = isFrac && t.fraction ? `(${absN}/${t.fraction.d})` : `${Math.round(absN * 100) / 100}`;
    return `${sign}${numStr}${suffix}`;
};

const formatEqLabel = (eq: EquationState | null): string | undefined => {
    if (!eq) return undefined;
    const other = getIsolatedOtherSide(eq);
    if (!other) return undefined;
    if (other.length === 0) return 'y = 0';
    return `y = ${other.map((t, i) => formatTermPlain(t, i === 0)).join(' ')}`;
};

type EqPhase = 'ISOLATING' | 'READY_INPUT' | 'SUBSTITUTING' | 'POINT_PLOTTED';

interface EqGraphState {
    phase: EqPhase;
    savedIsolatedEq: EquationState | null;
    records: [PlottedPoint | null, PlottedPoint | null];
    activeSlot: 0 | 1;
    activeX: number | null;
    inputStr: string;
    error: string | null;
}

const createInitialEqState = (): EqGraphState => ({
    phase: 'ISOLATING',
    savedIsolatedEq: null,
    records: [null, null],
    activeSlot: 0,
    activeX: null,
    inputStr: '',
    error: null,
});

export const GraphView: React.FC<GraphViewProps> = ({
    system,
    isLightMode = false,
    resetSignal = 0,
    selectedEquationId,
    inlineSubTargetEqId,
    postSubTargetEqId,
    onSelectEquation,
    onSubstituteX,
    onRestoreEquation,
    onClearPostSub,
    renderEquationRow,
    onComplete,
    onNewProblem,
}) => {
    const [planeFullscreen, setPlaneFullscreen] = useState(false);
    const [eq1State, setEq1State] = useState<EqGraphState>(createInitialEqState);
    const [eq2State, setEq2State] = useState<EqGraphState>(createInitialEqState);

    // Reset all graphing state when a new exercise loads
    useEffect(() => {
        setEq1State(createInitialEqState());
        setEq2State(createInitialEqState());
        setPlaneFullscreen(false);
    }, [resetSignal]);

    // Detect isolation + point resolution transitions while keeping 3D tokens always on screen
    useEffect(() => {
        const syncEquation = (
            eqId: 1 | 2,
            eq: EquationState,
            state: EqGraphState,
            setState: React.Dispatch<React.SetStateAction<EqGraphState>>,
            labels: [string, string]
        ) => {
            const isSubActiveHere = inlineSubTargetEqId === eqId;
            const isPostSubHere = postSubTargetEqId === eqId;
            const other = getIsolatedOtherSide(eq);
            const hasX = hasXOnOtherSide(eq);
            const reducedY = getReducedConstantY(eq);

            if (state.phase === 'ISOLATING') {
                // Capture once the student isolates positive +y (and still has an equation to evaluate)
                if (other !== null && other.length > 0 && hasX) {
                    setState(prev => ({
                        ...prev,
                        phase: 'READY_INPUT',
                        savedIsolatedEq: cloneEq(eq),
                        error: null,
                    }));
                } else if (other !== null && !hasX && reducedY !== null && other.length > 0) {
                    // Horizontal line y = k isolated directly
                    setState(prev => ({
                        ...prev,
                        phase: 'READY_INPUT',
                        savedIsolatedEq: cloneEq(eq),
                        error: null,
                    }));
                }
                return;
            }

            if (state.phase === 'READY_INPUT') {
                // Keep savedIsolatedEq synced if the student keeps tidying the isolated equation (e.g. combining terms)
                if (other === null) {
                    setState(createInitialEqState());
                }
                return;
            }

            if (state.phase === 'SUBSTITUTING') {
                // If user pressed Atrás / X before multiplying, return cleanly to READY_INPUT with x preserved
                if (!isSubActiveHere && !isPostSubHere && hasX) {
                    setState(prev => ({
                        ...prev,
                        phase: 'READY_INPUT',
                        activeX: null,
                        error: null,
                    }));
                    return;
                }
                // Once inline multiplication finishes and the student has reduced all number chips to a single y value -> PLOT!
                if (!isSubActiveHere && state.activeX !== null && reducedY !== null) {
                    const pt: PlottedPoint = {
                        x: state.activeX,
                        y: reducedY,
                        label: labels[state.activeSlot],
                    };
                    setState(prev => {
                        const nextRecords: [PlottedPoint | null, PlottedPoint | null] = [
                            prev.records[0],
                            prev.records[1],
                        ];
                        nextRecords[prev.activeSlot] = pt;
                        return {
                            ...prev,
                            phase: 'POINT_PLOTTED',
                            records: nextRecords,
                            error: null,
                        };
                    });
                    if (isPostSubHere) onClearPostSub?.(eqId);
                }
            }
        };

        syncEquation(1, system.eq1, eq1State, setEq1State, ['A', 'B']);
        syncEquation(2, system.eq2, eq2State, setEq2State, ['C', 'D']);
    }, [system.eq1, system.eq2, inlineSubTargetEqId, postSubTargetEqId, eq1State, eq2State, onClearPostSub]);

    const handleSubmitX = (eqId: 1 | 2) => {
        const state = eqId === 1 ? eq1State : eq2State;
        const setState = eqId === 1 ? setEq1State : setEq2State;
        const eq = eqId === 1 ? system.eq1 : system.eq2;
        const labels: [string, string] = eqId === 1 ? ['A', 'B'] : ['C', 'D'];

        const val = parseFloat(state.inputStr.replace(',', '.'));
        if (isNaN(val) || !isFinite(val)) {
            setState(prev => ({ ...prev, error: 'Escribe un número válido para x.' }));
            return;
        }
        if (Math.abs(val) > 25) {
            setState(prev => ({ ...prev, error: 'Usa un valor entre -25 y 25.' }));
            return;
        }
        const otherSlot: 0 | 1 = state.activeSlot === 0 ? 1 : 0;
        const otherPt = state.records[otherSlot];
        if (otherPt && Math.abs(otherPt.x - val) < 1e-4) {
            setState(prev => ({ ...prev, error: 'Elige un valor distinto al otro punto.' }));
            return;
        }

        const isoSnapshot = cloneEq(eq);

        // Horizontal line y = k (no x chip to substitute)
        if (!hasXOnOtherSide(eq)) {
            const yVal = getReducedConstantY(eq);
            if (yVal === null) {
                setState(prev => ({ ...prev, error: 'Primero termina de reducir la ecuación.' }));
                return;
            }
            const pt: PlottedPoint = { x: val, y: yVal, label: labels[state.activeSlot] };
            setState(prev => {
                const nextRecords: [PlottedPoint | null, PlottedPoint | null] = [prev.records[0], prev.records[1]];
                nextRecords[prev.activeSlot] = pt;
                return {
                    ...prev,
                    savedIsolatedEq: isoSnapshot,
                    records: nextRecords,
                    activeX: val,
                    phase: 'POINT_PLOTTED',
                    error: null,
                };
            });
            return;
        }

        // Trigger the exact same inline 3D substitution directly on the x chip!
        setState(prev => ({
            ...prev,
            savedIsolatedEq: isoSnapshot,
            activeX: val,
            phase: 'SUBSTITUTING',
            error: null,
        }));
        onSubstituteX?.(eqId, val);
    };

    const handlePickRandom = (eqId: 1 | 2) => {
        const state = eqId === 1 ? eq1State : eq2State;
        const setState = eqId === 1 ? setEq1State : setEq2State;
        const otherSlot: 0 | 1 = state.activeSlot === 0 ? 1 : 0;
        const otherPt = state.records[otherSlot];
        const pool = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5].filter(
            v => !otherPt || Math.abs(otherPt.x - v) > 1e-4
        );
        const pick = pool[Math.floor(Math.random() * pool.length)];
        setState(prev => ({ ...prev, inputStr: `${pick}`, error: null }));
    };

    const handlePrepareNextPoint = (eqId: 1 | 2, targetSlot?: 0 | 1) => {
        const state = eqId === 1 ? eq1State : eq2State;
        const setState = eqId === 1 ? setEq1State : setEq2State;
        const slotToUse: 0 | 1 = targetSlot !== undefined ? targetSlot : state.records[0] ? 1 : 0;
        if (state.savedIsolatedEq) {
            onRestoreEquation?.(eqId, cloneEq(state.savedIsolatedEq));
        }
        onSelectEquation?.(eqId);
        setState(prev => ({
            ...prev,
            phase: 'READY_INPUT',
            activeSlot: slotToUse,
            activeX: null,
            inputStr: '',
            error: null,
        }));
    };

    const handleBackToEditIsolation = (eqId: 1 | 2) => {
        const state = eqId === 1 ? eq1State : eq2State;
        const setState = eqId === 1 ? setEq1State : setEq2State;
        if (state.savedIsolatedEq) {
            onRestoreEquation?.(eqId, cloneEq(state.savedIsolatedEq));
        }
        onSelectEquation?.(eqId);
        setState({ ...createInitialEqState() });
    };

    const eq1Points = useMemo(
        () => eq1State.records.filter((r): r is PlottedPoint => r !== null),
        [eq1State.records]
    );
    const eq2Points = useMemo(
        () => eq2State.records.filter((r): r is PlottedPoint => r !== null),
        [eq2State.records]
    );

    const eq1HasLine = Boolean(eq1State.records[0] && eq1State.records[1] && eq1State.savedIsolatedEq);
    const eq2HasLine = Boolean(eq2State.records[0] && eq2State.records[1] && eq2State.savedIsolatedEq);

    const eq1Line = useMemo(
        () => (eq1HasLine && eq1State.savedIsolatedEq ? lineFromIsolatedEq(eq1State.savedIsolatedEq) : null),
        [eq1HasLine, eq1State.savedIsolatedEq]
    );
    const eq2Line = useMemo(
        () => (eq2HasLine && eq2State.savedIsolatedEq ? lineFromIsolatedEq(eq2State.savedIsolatedEq) : null),
        [eq2HasLine, eq2State.savedIsolatedEq]
    );

    const intersectionInfo = useMemo(() => {
        if (!eq1Line || !eq2Line) return { point: null as { x: number; y: number } | null, status: 'pending' as const };
        const det = eq1Line.a * eq2Line.b - eq2Line.a * eq1Line.b;
        if (Math.abs(det) < 1e-6) {
            const parallel = Math.abs(eq1Line.c - eq2Line.c) > 1e-4;
            return { point: null, status: parallel ? ('parallel' as const) : ('coincident' as const) };
        }
        const x = (eq1Line.c * eq2Line.b - eq2Line.c * eq1Line.b) / det;
        const y = (eq1Line.a * eq2Line.c - eq2Line.a * eq1Line.c) / det;
        return { point: { x, y }, status: 'unique' as const };
    }, [eq1Line, eq2Line]);

    const currentStage =
        !eq1State.savedIsolatedEq || !eq2State.savedIsolatedEq
            ? 1
            : !eq1HasLine
                ? 2
                : !eq2HasLine
                    ? 3
                    : 4;

    const renderEquationCard = (eqId: 1 | 2) => {
        const isEq1 = eqId === 1;
        const eq = isEq1 ? system.eq1 : system.eq2;
        const state = isEq1 ? eq1State : eq2State;
        const labels: [string, string] = isEq1 ? ['A', 'B'] : ['C', 'D'];
        const hasLine = isEq1 ? eq1HasLine : eq2HasLine;
        const isSubActiveHere = inlineSubTargetEqId === eqId;
        const isPostSubHere = postSubTargetEqId === eqId;
        const negY = state.phase === 'ISOLATING' && isNegativeYOnly(eq);
        const isSelected = selectedEquationId === eqId;
        const bothPointsDone = Boolean(state.records[0] && state.records[1]);
        const nextMissingSlot: 0 | 1 = state.records[0] ? 1 : 0;

        const borderClass = isEq1
            ? isSelected || isSubActiveHere
                ? isLightMode
                    ? 'border-cyan-600 shadow-[0_6px_22px_rgba(8,145,178,0.18)]'
                    : 'border-cyan-400 shadow-[0_0_22px_rgba(6,182,212,0.2)]'
                : isLightMode
                    ? 'border-cyan-300'
                    : 'border-cyan-700/60'
            : isSelected || isSubActiveHere
                ? isLightMode
                    ? 'border-pink-600 shadow-[0_6px_22px_rgba(219,39,119,0.18)]'
                    : 'border-pink-400 shadow-[0_0_22px_rgba(236,72,153,0.2)]'
                : isLightMode
                    ? 'border-pink-300'
                    : 'border-pink-700/60';

        const badgeClass = isEq1
            ? isLightMode
                ? 'bg-cyan-100 text-cyan-800'
                : 'bg-cyan-950/80 text-cyan-300'
            : isLightMode
                ? 'bg-pink-100 text-pink-800'
                : 'bg-pink-950/80 text-pink-300';

        const accentBtn = isEq1
            ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
            : 'bg-pink-600 hover:bg-pink-500 text-white';

        const accentText = isEq1
            ? isLightMode ? 'text-cyan-700' : 'text-cyan-300'
            : isLightMode ? 'text-pink-700' : 'text-pink-300';

        const currentPlottedPt = state.records[state.activeSlot];

        return (
            <div
                onClick={() => onSelectEquation?.(eqId)}
                className={`rounded-2xl border-2 p-2.5 md:p-3 transition-all duration-200 ${
                    isLightMode ? 'bg-white' : 'bg-slate-900/90'
                } ${borderClass}`}
            >
                {/* Header */}
                <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-black uppercase tracking-wider ${badgeClass}`}>
                            Ec. {eqId}
                        </span>
                        <span className={`text-[11px] font-bold ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                            {state.phase === 'ISOLATING'
                                ? 'Despeja y positiva con las fichas'
                                : state.phase === 'READY_INPUT'
                                    ? `Da un valor de x para el punto ${labels[state.activeSlot]}`
                                    : state.phase === 'SUBSTITUTING'
                                        ? isSubActiveHere
                                            ? 'Multiplica con Siguiente'
                                            : 'Arrastra las fichas para obtener y'
                                        : bothPointsDone
                                            ? 'Recta trazada en el plano'
                                            : `Punto ${labels[state.activeSlot]} listo`}
                        </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                        {hasLine && (
                            <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                    isLightMode ? 'bg-emerald-100 text-emerald-800' : 'bg-emerald-950/80 text-emerald-300'
                                }`}
                            >
                                <CheckCircle2 className="w-3 h-3" /> Recta lista
                            </span>
                        )}
                        {state.savedIsolatedEq && (
                            <button
                                type="button"
                                onClick={e => {
                                    e.stopPropagation();
                                    handleBackToEditIsolation(eqId);
                                }}
                                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                                    isLightMode
                                        ? 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                                        : 'bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700'
                                }`}
                                title="Volver a editar el despeje de y"
                            >
                                <Pencil className="w-3 h-3" />
                                <span className="hidden sm:inline">Despeje</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* ALWAYS show the REAL 3D chips EquationRow! */}
                {renderEquationRow?.(eqId)}

                {/* Hint when -y is isolated */}
                {negY && (
                    <div
                        className={`mt-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border ${
                            isLightMode
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                        }`}
                    >
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                            Te quedó <b>-y</b>. Multiplica o divide entre <b>-1</b> para dejar <b>y</b> positiva.
                        </span>
                    </div>
                )}

                {/* Live coordinate chips once y is isolated */}
                {state.phase !== 'ISOLATING' && (
                    <div className="mt-2.5 flex flex-col gap-2">
                        <div className="grid grid-cols-2 gap-2.5">
                            {([0, 1] as const).map(slot => {
                                const pt = state.records[slot];
                                const isActiveSlot = state.activeSlot === slot;
                                const isFilled = Boolean(pt);
                                return (
                                    <button
                                        key={slot}
                                        type="button"
                                        onClick={e => {
                                            e.stopPropagation();
                                            if (pt || state.phase !== 'SUBSTITUTING') {
                                                handlePrepareNextPoint(eqId, slot);
                                            }
                                        }}
                                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border-2 text-left transition-all shadow-sm ${
                                            isFilled
                                                ? isEq1
                                                    ? isLightMode
                                                        ? 'border-cyan-600 bg-cyan-50 shadow-[0_3px_12px_rgba(8,145,178,0.18)]'
                                                        : 'border-cyan-400 bg-cyan-950/60 shadow-[0_0_16px_rgba(6,182,212,0.22)]'
                                                    : isLightMode
                                                        ? 'border-pink-600 bg-pink-50 shadow-[0_3px_12px_rgba(219,39,119,0.18)]'
                                                        : 'border-pink-400 bg-pink-950/60 shadow-[0_0_16px_rgba(236,72,153,0.22)]'
                                                : isActiveSlot
                                                    ? isEq1
                                                        ? isLightMode
                                                            ? 'border-cyan-500 bg-cyan-50/40'
                                                            : 'border-cyan-400/80 bg-cyan-950/30'
                                                        : isLightMode
                                                            ? 'border-pink-500 bg-pink-50/40'
                                                            : 'border-pink-400/80 bg-pink-950/30'
                                                    : isLightMode
                                                        ? 'border-slate-300 bg-slate-50'
                                                        : 'border-slate-700 bg-slate-800/50'
                                        }`}
                                        title={pt ? 'Toca para cambiar este punto' : 'Elegir valor para este punto'}
                                    >
                                        <span className="flex items-center gap-2.5 min-w-0">
                                            <span
                                                className={`w-8 h-8 md:w-9 md:h-9 shrink-0 rounded-full text-base md:text-lg font-black flex items-center justify-center text-white shadow-sm ${
                                                    isFilled
                                                        ? isEq1 ? 'bg-cyan-600' : 'bg-pink-600'
                                                        : isLightMode ? 'bg-slate-400' : 'bg-slate-600'
                                                }`}
                                            >
                                                {labels[slot]}
                                            </span>
                                            <span
                                                className={`font-mono text-base md:text-xl font-black tracking-tight truncate ${
                                                    isFilled
                                                        ? isEq1
                                                            ? isLightMode ? 'text-cyan-900' : 'text-cyan-200'
                                                            : isLightMode ? 'text-pink-900' : 'text-pink-200'
                                                        : isLightMode ? 'text-slate-400' : 'text-slate-500'
                                                }`}
                                            >
                                                {pt ? `(${formatCoord(pt.x)}, ${formatCoord(pt.y)})` : '( ? , ? )'}
                                            </span>
                                        </span>
                                        {pt && <CheckCircle2 className={`w-5 h-5 shrink-0 ${accentText}`} />}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Small input bar right below the 3D chips */}
                        {state.phase === 'READY_INPUT' && (
                            <div
                                onClick={e => e.stopPropagation()}
                                className={`flex flex-col gap-1.5 p-2.5 rounded-xl border ${
                                    isLightMode ? 'bg-slate-50 border-slate-300' : 'bg-slate-800/70 border-slate-700'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className={`text-[11px] font-black uppercase tracking-wider ${accentText}`}>
                                        Valor de x a sustituir (Punto {labels[state.activeSlot]})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => handlePickRandom(eqId)}
                                        className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                                            isLightMode
                                                ? 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                                                : 'bg-slate-900 border-slate-600 text-slate-300 hover:bg-slate-700'
                                        }`}
                                        title="Sugerir valor aleatorio"
                                    >
                                        <Dices className="w-3.5 h-3.5" />
                                        <span>Aleatorio</span>
                                    </button>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`font-serif italic font-black text-lg ${isLightMode ? 'text-slate-800' : 'text-white'}`}>
                                        x =
                                    </span>
                                    <input
                                        type="number"
                                        step="any"
                                        value={state.inputStr}
                                        onChange={e => {
                                            const v = e.target.value;
                                            const setter = isEq1 ? setEq1State : setEq2State;
                                            setter(prev => ({ ...prev, inputStr: v, error: null }));
                                        }}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') handleSubmitX(eqId);
                                        }}
                                        placeholder="Ej. 3, 0, -2"
                                        className={`flex-1 min-w-0 px-3 py-1.5 rounded-lg border-2 font-mono font-black text-base outline-none ${
                                            isLightMode
                                                ? 'bg-white border-slate-300 text-slate-900 focus:border-cyan-600'
                                                : 'bg-black/40 border-slate-600 text-white focus:border-cyan-400'
                                        }`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleSubmitX(eqId)}
                                        className={`px-3.5 py-2 rounded-lg font-black text-xs md:text-sm shadow transition-all active:scale-95 ${accentBtn}`}
                                    >
                                        Sustituir
                                    </button>
                                </div>
                                {state.error && <span className="text-[11px] font-bold text-amber-500">{state.error}</span>}
                            </div>
                        )}

                        {/* While dragging 3D chips to combine after removing parentheses */}
                        {state.phase === 'SUBSTITUTING' && !isSubActiveHere && (
                            <div
                                onClick={e => e.stopPropagation()}
                                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs font-bold ${
                                    isLightMode
                                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                                        : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                                }`}
                            >
                                <span>
                                    {isPostSubHere
                                        ? 'Arrastra las fichas de número para juntarlas y hallar y.'
                                        : 'Junta las fichas del lado derecho para obtener y.'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => handlePrepareNextPoint(eqId, state.activeSlot)}
                                    className={`shrink-0 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                        isLightMode
                                            ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                            : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                                    }`}
                                >
                                    Cambiar x
                                </button>
                            </div>
                        )}

                        {/* Once point is plotted on the Cartesian plane */}
                        {state.phase === 'POINT_PLOTTED' && (
                            <div
                                onClick={e => e.stopPropagation()}
                                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                                    isLightMode
                                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                        : 'bg-emerald-950/50 border-emerald-500/60 text-emerald-200'
                                }`}
                            >
                                <span className="flex items-center gap-2 text-sm md:text-base font-black font-mono">
                                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                                    {currentPlottedPt
                                        ? `Punto ${currentPlottedPt.label}(${formatCoord(currentPlottedPt.x)}, ${formatCoord(currentPlottedPt.y)}) graficado`
                                        : 'Punto graficado'}
                                </span>

                                {!bothPointsDone ? (
                                    <button
                                        type="button"
                                        onClick={() => handlePrepareNextPoint(eqId, nextMissingSlot)}
                                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-black text-xs shadow transition-all active:scale-95 ${accentBtn}`}
                                    >
                                        <span>Dar valor para {labels[nextMissingSlot]}</span>
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (state.savedIsolatedEq) {
                                                onRestoreEquation?.(eqId, cloneEq(state.savedIsolatedEq));
                                            }
                                            if (isEq1 && !eq2HasLine) {
                                                onSelectEquation?.(2);
                                            }
                                        }}
                                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-black text-xs shadow transition-all active:scale-95 bg-emerald-600 hover:bg-emerald-500 text-white`}
                                    >
                                        <span>{isEq1 && !eq2HasLine ? 'Ir a Ec. 2' : 'Ver ecuación'}</span>
                                        <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const stepPills = [
        { n: 1, label: 'Despejar y' },
        { n: 2, label: 'Ec. 1 (2 pts)' },
        { n: 3, label: 'Ec. 2 (2 pts)' },
        { n: 4, label: 'Cruce' },
    ];

    return (
        <div className={`w-full h-full flex flex-col md:flex-row overflow-hidden ${isLightMode ? 'bg-slate-100' : 'bg-slate-950'}`}>
            {/* Left Split Pane: REAL 3D Chips Equations + Inline Value Input */}
            <div
                className={`w-full md:w-[49%] md:min-w-[350px] md:max-w-[620px] h-[52%] md:h-full overflow-y-auto px-3 py-2.5 flex flex-col gap-2.5 shrink-0 ${
                    isLightMode ? 'bg-slate-100' : 'bg-slate-950'
                }`}
            >
                <div className="flex items-center gap-1 flex-wrap">
                    {stepPills.map(s => {
                        const active = currentStage === s.n;
                        const done = currentStage > s.n;
                        return (
                            <span
                                key={s.n}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wide border transition-colors ${
                                    done
                                        ? isLightMode
                                            ? 'bg-emerald-100 border-emerald-400 text-emerald-800'
                                            : 'bg-emerald-950/70 border-emerald-500/60 text-emerald-300'
                                        : active
                                            ? 'bg-cyan-600 border-cyan-400 text-white'
                                            : isLightMode
                                                ? 'bg-white border-slate-300 text-slate-400'
                                                : 'bg-slate-900 border-slate-700 text-slate-500'
                                }`}
                            >
                                {done ? '✓ ' : `${s.n}. `}
                                {s.label}
                            </span>
                        );
                    })}
                </div>

                {renderEquationCard(1)}
                {renderEquationCard(2)}

                {/* Solution Banner once both lines are drawn */}
                {eq1HasLine && eq2HasLine && (
                    <div
                        className={`rounded-2xl border-2 p-3 flex flex-col sm:flex-row items-center justify-between gap-2.5 animate-in zoom-in-95 duration-300 ${
                            intersectionInfo.status === 'unique'
                                ? isLightMode
                                    ? 'bg-emerald-50 border-emerald-500 shadow-[0_8px_24px_rgba(16,185,129,0.2)]'
                                    : 'bg-emerald-950/50 border-emerald-400 shadow-[0_0_28px_rgba(16,185,129,0.25)]'
                                : isLightMode
                                    ? 'bg-amber-50 border-amber-400'
                                    : 'bg-amber-950/40 border-amber-500/60'
                        }`}
                    >
                        <div className="flex items-center gap-2.5">
                            <Target
                                className={`w-7 h-7 shrink-0 ${
                                    intersectionInfo.status === 'unique'
                                        ? isLightMode ? 'text-emerald-700' : 'text-emerald-400'
                                        : 'text-amber-500'
                                }`}
                            />
                            <div>
                                <div
                                    className={`text-[10px] font-black uppercase tracking-wider ${
                                        intersectionInfo.status === 'unique'
                                            ? isLightMode ? 'text-emerald-700' : 'text-emerald-300'
                                            : 'text-amber-500'
                                    }`}
                                >
                                    {intersectionInfo.status === 'unique'
                                        ? '¡Intersección encontrada!'
                                        : intersectionInfo.status === 'parallel'
                                            ? 'Rectas paralelas'
                                            : 'Rectas coincidentes'}
                                </div>
                                {intersectionInfo.point ? (
                                    <div className={`font-mono font-black text-2xl md:text-3xl ${isLightMode ? 'text-emerald-950' : 'text-white'}`}>
                                        x = {formatCoord(intersectionInfo.point.x)}, y = {formatCoord(intersectionInfo.point.y)}
                                    </div>
                                ) : (
                                    <div className={`text-xs font-bold ${isLightMode ? 'text-amber-900' : 'text-amber-200'}`}>
                                        {intersectionInfo.status === 'parallel'
                                            ? 'No tienen punto de cruce.'
                                            : 'Comparten todos sus puntos.'}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                            {intersectionInfo.status === 'unique' && onComplete && (
                                <button
                                    type="button"
                                    onClick={onComplete}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs md:text-sm shadow transition-all hover:scale-105"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    <span>VALIDAR</span>
                                </button>
                            )}
                            {onNewProblem && (
                                <button
                                    type="button"
                                    onClick={onNewProblem}
                                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border font-bold text-xs transition-colors ${
                                        isLightMode
                                            ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                                            : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                                    }`}
                                >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>Nuevo</span>
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Right Split Pane: Always-Ready GeoGebra Cartesian Plane */}
            <div className="flex-1 min-w-[280px] h-[48%] md:h-full relative">
                <GeoGebraPlane
                    isLightMode={isLightMode}
                    eq1Points={eq1Points}
                    eq2Points={eq2Points}
                    eq1Line={eq1Line}
                    eq2Line={eq2Line}
                    eq1Label={formatEqLabel(eq1State.savedIsolatedEq)}
                    eq2Label={formatEqLabel(eq2State.savedIsolatedEq)}
                    intersection={intersectionInfo.point}
                    isFullscreen={planeFullscreen}
                    onToggleFullscreen={() => setPlaneFullscreen(prev => !prev)}
                    resetSignal={resetSignal}
                />
            </div>
        </div>
    );
};
