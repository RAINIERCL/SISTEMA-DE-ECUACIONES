
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { EquationState, Term, Method, ChatMessage, TermType, SystemState, DragSourceType } from './types';
import { getNextProblem, initProblemSystem, getTutorHelp } from './services/geminiService';
import { TermToken, TrayIcon } from './components/VisualAssets';
import { GraphView } from './components/GraphView';
import { DrawingOverlay } from './components/DrawingOverlay';
import { InlineSubstitutionBlock, InlineSubstitutionState, SubstitutionFlightOverlay, formatTermLabel, formatMultiplierLabel } from './components/InlineSubstitutionBlock';
import { RefreshCw, MessageCircle, Send, Layers, Divide, Minus, Plus, X, Smartphone, Zap, CheckCircle2, ArrowRightLeft, Combine, Split, BookOpen, Scale, Pencil, Link2, HelpCircle, MousePointerClick, Trophy, Trash2, ArrowRight, ArrowLeft, Star, Sparkles, Target, Youtube, Maximize2, Minimize2, Sun, Moon, PenTool } from 'lucide-react';

const SUCCESS_PHRASES = [
    "¡EXCELENTE!",
    "¡IMPARABLE!",
    "¡GENIO!",
    "¡INCREÍBLE!",
    "¡ASÍ SE HACE!",
    "¡MAESTRO!",
    "¡PERFECTO!"
];

const METHOD_LABELS: Record<Method, string> = {
    [Method.SUBSTITUTION]: "SUSTITUCIÓN",
    [Method.EQUALIZATION]: "IGUALACIÓN",
    [Method.ELIMINATION]: "ELIMINACIÓN",
    [Method.GRAPHING]: "GRÁFICA"
};

const App: React.FC = () => {
    // ---- STATE MANAGEMENT ----
    
    // Core Problem State
    const [baseSystem, setBaseSystem] = useState<SystemState | null>(null); 
    const [system, setSystem] = useState<SystemState | null>(null); 
    
    // Method Isolation State
    const [methodProgress, setMethodProgress] = useState<Partial<Record<Method, SystemState>>>({});
    
    const [selectedMethod, setSelectedMethod] = useState<Method>(Method.SUBSTITUTION);
    const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
    const [userQuery, setUserQuery] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    
    // Solution & Feedback State
    const [isProblemSolved, setIsProblemSolved] = useState(false);
    const [showFeedback, setShowFeedback] = useState(false);
    const [feedbackPhrase, setFeedbackPhrase] = useState("");
    
    // Inputs
    const [trayQuantityStr, setTrayQuantityStr] = useState("1"); 
    const [trayQuantity, setTrayQuantity] = useState(1);
    const [globalDivisor, setGlobalDivisor] = useState<string>('');
    const [globalMultiplier, setGlobalMultiplier] = useState<string>('');

    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isMobileChatOpen, setIsMobileChatOpen] = useState(false);
    const [isPortrait, setIsPortrait] = useState(false);
    const [isGuideOpen, setIsGuideOpen] = useState(false); 
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [isDrawingOpen, setIsDrawingOpen] = useState(false);
    const [clearDrawingSignal, setClearDrawingSignal] = useState(0);
    const [isLightMode, setIsLightMode] = useState<boolean>(() => {
        try {
            return localStorage.getItem('alglab-theme') === 'light';
        } catch {
            return false;
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem('alglab-theme', isLightMode ? 'light' : 'dark');
        } catch {
            // Ignore storage restrictions
        }
    }, [isLightMode]);

    // Interaction State
    const [selectedEquationId, setSelectedEquationId] = useState<number | null>(null);
    const [draggedType, setDraggedType] = useState<TermType | null>(null); 
    const [draggedEqId, setDraggedEqId] = useState<number | null>(null);
    
    // Editor State
    const [isEditorOpen, setIsEditorOpen] = useState(false);
    const [customValues, setCustomValues] = useState({
        eq1a: '', eq1b: '', eq1c: '',
        eq2a: '', eq2b: '', eq2c: ''
    });

    // Advanced Methods
    const [combinedEquation, setCombinedEquation] = useState<EquationState | null>(null);
    const [equalizationStep, setEqualizationStep] = useState<'ISOLATING' | 'SOLVING_COMBINED' | 'CHOOSING_SUBSTITUTION' | 'SOLVING_FINAL'>('ISOLATING');
    const [eliminationStep, setEliminationStep] = useState<'PREPARING' | 'SOLVING_COMBINED' | 'CHOOSING_SUBSTITUTION' | 'SOLVING_FINAL'>('PREPARING');
    const [eq3ResultValue, setEq3ResultValue] = useState<{variable: string, value: number} | null>(null);
    const [eqIsoActiveId, setEqIsoActiveId] = useState<number | null>(null);
    const [eqIsoFirstDoneId, setEqIsoFirstDoneId] = useState<number | null>(null);
    const [graphResetSignal, setGraphResetSignal] = useState(0);
    const [inlineSub, setInlineSub] = useState<InlineSubstitutionState | null>(null);
    const [postSubReview, setPostSubReview] = useState<{
        targetEqId: number;
        snapshotSystem: SystemState;
        savedInlineSub: InlineSubstitutionState;
        hadDuplicatesInitially: boolean;
    } | null>(null);
    const subTimersRef = useRef<number[]>([]);
    const sideRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const subSlotRef = useRef<HTMLDivElement | null>(null);

    const clearSubTimers = useCallback(() => {
        subTimersRef.current.forEach(t => window.clearTimeout(t));
        subTimersRef.current = [];
    }, []);

    useEffect(() => {
        return () => clearSubTimers();
    }, [clearSubTimers]);

    const handleQuantityChange = (val: string) => {
        setTrayQuantityStr(val);
        const num = parseInt(val);
        if (!isNaN(num)) setTrayQuantity(num);
    };

    const adjustQuantity = (delta: number) => {
        const newVal = trayQuantity + delta;
        setTrayQuantity(newVal);
        setTrayQuantityStr(newVal.toString());
    };

    useEffect(() => {
        initProblemSystem();
        handleNewProblem();
        if (window.innerWidth > 1024) setIsGuideOpen(true);
    }, []);

    useEffect(() => {
        const handleFullscreenChange = () => {
            const doc = document as Document & { webkitFullscreenElement?: Element | null };
            setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
        };
        handleFullscreenChange();
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
        };
    }, []);

    const toggleFullscreen = async () => {
        const doc = document as Document & {
            webkitFullscreenElement?: Element | null;
            webkitExitFullscreen?: () => Promise<void> | void;
        };
        const rootEl = document.documentElement as HTMLElement & {
            webkitRequestFullscreen?: () => Promise<void> | void;
        };
        try {
            if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
                if (rootEl.requestFullscreen) {
                    await rootEl.requestFullscreen();
                } else if (rootEl.webkitRequestFullscreen) {
                    await rootEl.webkitRequestFullscreen();
                } else {
                    setErrorMsg("Tu navegador no admite modo pantalla completa.");
                }
            } else {
                if (document.exitFullscreen) {
                    await document.exitFullscreen();
                } else if (doc.webkitExitFullscreen) {
                    await doc.webkitExitFullscreen();
                }
            }
        } catch {
            setErrorMsg("No se pudo activar el modo pantalla completa.");
        }
    };

    useEffect(() => {
        const handleResize = () => {
            setIsPortrait(window.innerHeight > window.innerWidth);
        };
        handleResize();
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        if (errorMsg) {
            const timer = setTimeout(() => setErrorMsg(null), 4000);
            return () => clearTimeout(timer);
        }
    }, [errorMsg]);

    const handleMethodSwitch = (newMethod: Method) => {
        if (newMethod === selectedMethod) return;
        if (system) {
            setMethodProgress(prev => ({ ...prev, [selectedMethod]: system }));
        }
        setCombinedEquation(null);
        setEqualizationStep('ISOLATING');
        setEliminationStep('PREPARING');
        setEq3ResultValue(null);
        setEqIsoActiveId(null);
        setEqIsoFirstDoneId(null);
        clearSubTimers();
        setInlineSub(null);
        setPostSubReview(null);
        setIsProblemSolved(false);
        
        if (methodProgress[newMethod]) {
            setSystem(methodProgress[newMethod]!);
        } else if (baseSystem) {
            setSystem(JSON.parse(JSON.stringify(baseSystem)));
        }
        setSelectedMethod(newMethod);
        
        if (newMethod === Method.GRAPHING) {
            setIsGuideOpen(false);
        } else {
            if (window.innerWidth > 1024) setIsGuideOpen(true);
        }
    };

    const insertGrouped = useCallback((terms: Term[], newTerm: Term) => {
        const newTermsList = [...terms];
        let insertIndex = -1;
        for (let i = terms.length - 1; i >= 0; i--) {
            if (terms[i].type === newTerm.type) {
                insertIndex = i;
                break;
            }
        }
        if (insertIndex !== -1) newTermsList.splice(insertIndex + 1, 0, newTerm);
        else newTermsList.push(newTerm);
        return newTermsList;
    }, []);

    const getIsolationState = useCallback((eq: EquationState) => {
        const check = (list: Term[], otherList: Term[]) => list.length === 1 && list[0].type !== 'c' && Math.abs(list[0].value) === 1 && otherList.length > 0;
        if (check(eq.lhs, eq.rhs)) return { isolated: true, variable: eq.lhs[0].type, side: 'lhs' };
        if (check(eq.rhs, eq.lhs)) return { isolated: true, variable: eq.rhs[0].type, side: 'rhs' };
        return { isolated: false };
    }, []);

    const getEquationStatus = useCallback((eq: EquationState) => {
        const allTerms = [...eq.lhs, ...eq.rhs];
        const types = new Set(allTerms.map(t => t.type));
        types.delete('c');
        const hasDuplicates = (list: Term[]) => {
            const seen = new Set();
            return list.some(t => seen.has(t.type) ? true : (seen.add(t.type), false));
        };
        const needsGrouping = hasDuplicates(eq.lhs) || hasDuplicates(eq.rhs);
        const hasZeroPairs = (list: Term[]) => {
             if (!hasDuplicates(list)) return false;
             const byType: Record<string, number[]> = {};
             list.forEach(t => { if (!byType[t.type]) byType[t.type] = []; byType[t.type].push(t.value); });
             return Object.values(byType).some(vals => vals.some(v => v > 0) && vals.some(v => v < 0));
        };
        const needsCancellation = hasZeroPairs(eq.lhs) || hasZeroPairs(eq.rhs);
        const isMixed = (list: Term[]) => {
            const hasVar = list.some(t => t.type !== 'c');
            const hasConst = list.some(t => t.type === 'c');
            const varTypes = new Set(list.filter(t => t.type !== 'c').map(t => t.type));
            return (hasVar && hasConst) || varTypes.size > 1;
        };
        const needsMoving = isMixed(eq.lhs) || isMixed(eq.rhs);
        const varTerm = allTerms.find(t => t.type !== 'c');
        const needsDivision = !needsGrouping && !needsMoving && types.size === 1 && allTerms.some(t => t.type !== 'c' && Math.abs(t.value) !== 1);
        const needsMultiplication = allTerms.some(t => t.fraction !== undefined && t.fraction.d !== 1);
        return { types, needsGrouping, needsCancellation, needsMoving, needsDivision, needsMultiplication, varCoefficient: varTerm ? varTerm.value : 1, solved: types.size === 1 && !needsGrouping && !needsMoving && !needsDivision };
    }, []);

    useEffect(() => {
        if (!system) return;
        const st1 = getEquationStatus(system.eq1);
        const st2 = getEquationStatus(system.eq2);
        let isSolved = st1.solved && st2.solved && [...st1.types][0] !== [...st2.types][0];

        const isAdvancedMethod = selectedMethod === Method.EQUALIZATION || selectedMethod === Method.ELIMINATION;
        const currentStep = selectedMethod === Method.EQUALIZATION ? equalizationStep : eliminationStep;
        
        if (isAdvancedMethod && eq3ResultValue && currentStep === 'SOLVING_FINAL') {
             const firstVar = eq3ResultValue.variable;
             const isEq1SolvedForOther = st1.solved && [...st1.types][0] !== firstVar;
             const isEq2SolvedForOther = st2.solved && [...st2.types][0] !== firstVar;
             if (isEq1SolvedForOther || isEq2SolvedForOther) isSolved = true;
        }

        if (isSolved && !isProblemSolved) setIsProblemSolved(true);
        else if (!isSolved && isProblemSolved) setIsProblemSolved(false);
    }, [system, getEquationStatus, isProblemSolved, combinedEquation, selectedMethod, eq3ResultValue, equalizationStep, eliminationStep, selectedEquationId]);
    
    useEffect(() => {
        const isAdvancedMethod = selectedMethod === Method.EQUALIZATION || selectedMethod === Method.ELIMINATION;
        const currentStep = selectedMethod === Method.EQUALIZATION ? equalizationStep : eliminationStep;
        if (isAdvancedMethod && combinedEquation && currentStep === 'SOLVING_COMBINED') {
            const st3 = getEquationStatus(combinedEquation);
            if (st3.solved) {
                const term = combinedEquation.lhs.concat(combinedEquation.rhs).find(t => t.type === 'c');
                const val = term ? term.value : 0;
                const varTerm = combinedEquation.lhs.concat(combinedEquation.rhs).find(t => t.type !== 'c');
                const varName = varTerm ? varTerm.type : 'x';
                setEq3ResultValue({ variable: varName, value: val });
                if (selectedMethod === Method.EQUALIZATION) setEqualizationStep('CHOOSING_SUBSTITUTION');
                if (selectedMethod === Method.ELIMINATION) setEliminationStep('CHOOSING_SUBSTITUTION');
            }
        }
    }, [combinedEquation, getEquationStatus, equalizationStep, eliminationStep, selectedMethod]);

    // Auto-hide the post-substitution Atrás/Siguiente bar once the user finishes reducing like terms
    useEffect(() => {
        if (!postSubReview || !system) return;
        const targetEq = postSubReview.targetEqId === 1 ? system.eq1 : system.eq2;
        const st = getEquationStatus(targetEq);
        if (postSubReview.hadDuplicatesInitially && !st.needsGrouping) {
            setPostSubReview(null);
        }
    }, [system, postSubReview, getEquationStatus]);

    // In Equalization, once one equation is isolated, automatically lock it and switch focus to the other
    useEffect(() => {
        if (selectedMethod !== Method.EQUALIZATION || equalizationStep !== 'ISOLATING' || combinedEquation || !system) return;
        const iso1 = getIsolationState(system.eq1);
        const iso2 = getIsolationState(system.eq2);
        if (iso1.isolated && !iso2.isolated) {
            setEqIsoFirstDoneId(prev => prev ?? 1);
            setSelectedEquationId(2);
        } else if (iso2.isolated && !iso1.isolated) {
            setEqIsoFirstDoneId(prev => prev ?? 2);
            setSelectedEquationId(1);
        } else if (!iso1.isolated && !iso2.isolated && eqIsoFirstDoneId !== null) {
            setEqIsoFirstDoneId(null);
        }
    }, [system, selectedMethod, equalizationStep, combinedEquation, getIsolationState, eqIsoFirstDoneId]);

    const markEqIsoStarted = (eqId: number) => {
        if (selectedMethod === Method.EQUALIZATION && equalizationStep === 'ISOLATING' && !combinedEquation && (eqId === 1 || eqId === 2)) {
            setEqIsoActiveId(prev => prev ?? eqId);
        }
    };

    const isZeroTerm = (t: Term) =>
        Math.abs(t.value) < 0.0001 || (t.fraction !== undefined && t.fraction.n === 0);

    const removeZeroTerms = (list: Term[]) => list.filter(t => !isZeroTerm(t));

    const toFraction = (val: number, existing?: {n: number, d: number}) => {
        if (existing) return existing;
        if (Math.abs(val) < 1e-6) return { n: 0, d: 1 };
        if (Number.isInteger(val)) return { n: val, d: 1 };
        const sign = val < 0 ? -1 : 1;
        const absVal = Math.abs(val);
        const tolerance = 1.0E-6;
        let h1 = 1, h2 = 0, k1 = 0, k2 = 1;
        let b = absVal;
        let guard = 0;
        do {
            let a = Math.floor(b);
            let aux = h1; h1 = a * h1 + h2; h2 = aux;
            aux = k1; k1 = a * k1 + k2; k2 = aux;
            if (Math.abs(b - a) < 1e-10) break;
            b = 1 / (b - a);
            guard++;
        } while (Math.abs(absVal - h1 / k1) > absVal * tolerance && guard < 30);
        return { n: sign * h1, d: k1 };
    };

    const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
    const simplifyFraction = (n: number, d: number) => {
        const safeN = Math.round(n);
        const safeD = Math.round(d);
        if (safeN === 0 || safeD === 0) return { n: 0, d: 1 };
        const common = Math.abs(gcd(safeN, safeD));
        let newN = safeN / common;
        let newD = safeD / common;
        if (newD < 0) { newN = -newN; newD = -newD; }
        return { n: newN, d: newD };
    };

    const handleNewProblem = async () => {
        setIsLoading(true);
        setSystem(null);
        setBaseSystem(null);
        setMethodProgress({});
        setChatHistory([]);
        setErrorMsg(null);
        setSelectedEquationId(null);
        setIsProblemSolved(false);
        setTrayQuantity(1);
        setTrayQuantityStr("1");
        setGlobalDivisor('');
        setGlobalMultiplier('');
        clearSubTimers();
        setInlineSub(null);
        setPostSubReview(null);
        setCombinedEquation(null);
        setEqualizationStep('ISOLATING');
        setEliminationStep('PREPARING');
        setEq3ResultValue(null);
        setEqIsoActiveId(null);
        setEqIsoFirstDoneId(null);
        setGraphResetSignal(n => n + 1);

        const newSystem = await getNextProblem();
        setBaseSystem(JSON.parse(JSON.stringify(newSystem)));
        setSystem(newSystem);
        setIsLoading(false);
        setTimeout(() => setSelectedEquationId(1), 500);
    };

    const handleValidation = () => {
        setFeedbackPhrase(SUCCESS_PHRASES[Math.floor(Math.random() * SUCCESS_PHRASES.length)]);
        setShowFeedback(true);
        setTimeout(() => {
            setShowFeedback(false);
            handleNewProblem();
        }, 2500);
    };

    const handleCustomSystem = () => { 
        const parseInput = (val: string) => { const n = parseFloat(val); return isNaN(n) ? 0 : n; };
        const eq1a = parseInput(customValues.eq1a); const eq1b = parseInput(customValues.eq1b); const eq1c = parseInput(customValues.eq1c);
        const eq2a = parseInput(customValues.eq2a); const eq2b = parseInput(customValues.eq2b); const eq2c = parseInput(customValues.eq2c);
        if (eq1a === 0 && eq1b === 0 && eq1c === 0 && eq2a === 0 && eq2b === 0 && eq2c === 0) { setErrorMsg("Introduce al menos una ecuación válida."); return; }
        const createTerms = (a: number, b: number, c: number): { lhs: Term[], rhs: Term[] } => {
            const lhs: Term[] = [];
            if (a !== 0) lhs.push({ id: Math.random().toString(36).substr(2, 9), type: 'x', value: a });
            if (b !== 0) lhs.push({ id: Math.random().toString(36).substr(2, 9), type: 'y', value: b });
            const rhs: Term[] = c !== 0 ? [{ id: Math.random().toString(36).substr(2, 9), type: 'c', value: c }] : [];
            return { lhs, rhs };
        };
        const eq1State = createTerms(eq1a, eq1b, eq1c);
        const eq2State = createTerms(eq2a, eq2b, eq2c);
        const customSys = { eq1: { id: 1, ...eq1State }, eq2: { id: 2, ...eq2State } };
        setBaseSystem(JSON.parse(JSON.stringify(customSys)));
        setSystem(customSys);
        setMethodProgress({});
        setEqIsoActiveId(null);
        setEqIsoFirstDoneId(null);
        setGraphResetSignal(n => n + 1);
        setInlineSub(null);
        setPostSubReview(null);
        setCombinedEquation(null);
        setEqualizationStep('ISOLATING');
        setEliminationStep('PREPARING');
        setEq3ResultValue(null);
        setIsEditorOpen(false);
        setSelectedEquationId(1);
        setErrorMsg(null);
        setIsProblemSolved(false);
    };

    const handleSendMessage = async () => { 
        if (!userQuery.trim()) return;
        const newMsg: ChatMessage = { role: 'user', text: userQuery };
        setChatHistory(prev => [...prev, newMsg]);
        setUserQuery('');
        const response = await getTutorHelp(selectedMethod, userQuery);
        setChatHistory(prev => [...prev, { role: 'model', text: response }]);
    };
    
    const addToBothSides = (eqId: number, type: TermType, unitValue: number) => { 
        const totalValue = unitValue * trayQuantity;
        if (Math.abs(totalValue) < 0.0001) return;
        if (eqId === 3 && combinedEquation) {
             const createTerm = (val: number): Term => ({ id: Math.random().toString(36).substr(2, 9), type, value: val, isNew: true });
            setCombinedEquation(prev => { if(!prev) return null; return { ...prev, lhs: removeZeroTerms(insertGrouped(prev.lhs, createTerm(totalValue))), rhs: removeZeroTerms(insertGrouped(prev.rhs, createTerm(totalValue))) }; });
            setTimeout(() => { setCombinedEquation(prev => { if (!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); return { ...prev, lhs: removeZeroTerms(prev.lhs).map(removeNew), rhs: removeZeroTerms(prev.rhs).map(removeNew) }; }); }, 1000);
            return;
        }
        if (!system) return;
        markEqIsoStarted(eqId);
        const createTerm = (val: number): Term => ({ id: Math.random().toString(36).substr(2, 9), type, value: val, isNew: true });
        const updateEquation = (eq: EquationState) => { if (eq.id !== eqId) return eq; return { ...eq, lhs: removeZeroTerms(insertGrouped(eq.lhs, createTerm(totalValue))), rhs: removeZeroTerms(insertGrouped(eq.rhs, createTerm(totalValue))) }; };
        setSystem({ eq1: updateEquation(system.eq1), eq2: updateEquation(system.eq2) });
        setTimeout(() => { setSystem(prev => { if (!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); return { eq1: { ...prev.eq1, lhs: removeZeroTerms(prev.eq1.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq1.rhs).map(removeNew) }, eq2: { ...prev.eq2, lhs: removeZeroTerms(prev.eq2.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq2.rhs).map(removeNew) } }; }); }, 1000);
    };
    
    const combineTerms = (eqId: number, side: 'lhs' | 'rhs', targetId: string, sourceId: string) => { 
        const processCombination = (eq: EquationState) => {
            const terms = side === 'lhs' ? [...eq.lhs] : [...eq.rhs];
            const targetIdx = terms.findIndex(t => t.id === targetId);
            const sourceIdx = terms.findIndex(t => t.id === sourceId);
            if (targetIdx === -1 || sourceIdx === -1 || targetIdx === sourceIdx) return eq;
            const target = terms[targetIdx];
            const source = terms[sourceIdx];
            if (target.type !== source.type) { setErrorMsg("¡Solo términos semejantes! (x con x, y con y)"); return eq; }
            const f1 = toFraction(target.value, target.fraction);
            const f2 = toFraction(source.value, source.fraction);
            const commonN = (f1.n * f2.d) + (f2.n * f1.d);
            const commonD = f1.d * f2.d;
            const finalFraction = simplifyFraction(commonN, commonD);
            const newValue = finalFraction.n / finalFraction.d;
            terms.splice(sourceIdx, 1);
            const newTargetIdx = terms.findIndex(t => t.id === targetId);
            if (newTargetIdx !== -1) {
                if (Math.abs(newValue) < 0.0001 || finalFraction.n === 0) {
                    terms.splice(newTargetIdx, 1);
                } else {
                    terms[newTargetIdx] = { ...terms[newTargetIdx], value: newValue, isNew: true, fraction: finalFraction.d !== 1 ? finalFraction : undefined };
                }
            }
            const cleaned = removeZeroTerms(terms);
            return {
                ...eq,
                lhs: side === 'lhs' ? cleaned : removeZeroTerms(eq.lhs),
                rhs: side === 'rhs' ? cleaned : removeZeroTerms(eq.rhs),
            };
        };
        if (eqId === 3 && combinedEquation) {
             setCombinedEquation(prev => (prev ? processCombination(prev) : null));
             setTimeout(() => { setCombinedEquation(prev => { if(!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); return { ...prev, lhs: removeZeroTerms(prev.lhs).map(removeNew), rhs: removeZeroTerms(prev.rhs).map(removeNew) }; }); }, 900);
             return;
        }
        if (!system) return;
        markEqIsoStarted(eqId);
        setSystem(prev => {
            if (!prev) return null;
            const updateEquation = (eq: EquationState) => (eq.id === eqId ? processCombination(eq) : eq);
            return { eq1: updateEquation(prev.eq1), eq2: updateEquation(prev.eq2) };
        });
        setTimeout(() => { setSystem(prev => { if(!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); const cleanEq = (e: EquationState) => { if (e.id !== eqId) return e; return { ...e, lhs: removeZeroTerms(e.lhs).map(removeNew), rhs: removeZeroTerms(e.rhs).map(removeNew) }; }; return { eq1: cleanEq(prev.eq1), eq2: cleanEq(prev.eq2) }; }); }, 900);
    };

    const moveTermToSide = (eqId: number, termId: string, fromSide: 'lhs' | 'rhs') => { 
        const processMove = (eq: EquationState) => {
            const fromTerms = fromSide === 'lhs' ? [...eq.lhs] : [...eq.rhs];
            const toTerms = fromSide === 'lhs' ? [...eq.rhs] : [...eq.lhs];
            const termIdx = fromTerms.findIndex(t => t.id === termId);
            if (termIdx === -1) return eq;
            const term = fromTerms[termIdx];
            fromTerms.splice(termIdx, 1);
            const newVal = term.value * -1;
            const newFraction = term.fraction ? { n: -term.fraction.n, d: term.fraction.d } : undefined;
            const newToTerms = Math.abs(newVal) < 0.0001
                ? toTerms
                : insertGrouped(toTerms, { ...term, value: newVal, fraction: newFraction, isNew: true });
            return {
                ...eq,
                lhs: removeZeroTerms(fromSide === 'lhs' ? fromTerms : newToTerms),
                rhs: removeZeroTerms(fromSide === 'rhs' ? fromTerms : newToTerms),
            };
        };
        if (eqId === 3 && combinedEquation) {
            setCombinedEquation(processMove(combinedEquation));
            setTimeout(() => { setCombinedEquation(prev => { if (!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); return { ...prev, lhs: removeZeroTerms(prev.lhs).map(removeNew), rhs: removeZeroTerms(prev.rhs).map(removeNew) }; }); }, 1000);
            return;
        }
        if (!system) return;
        markEqIsoStarted(eqId);
        if (postSubReview && postSubReview.targetEqId === eqId && !postSubReview.hadDuplicatesInitially) setPostSubReview(null);
        const updateEquation = (eq: EquationState) => { if (eq.id !== eqId) return eq; return processMove(eq); };
        setSystem({ eq1: updateEquation(system.eq1), eq2: updateEquation(system.eq2) });
        setTimeout(() => { setSystem(prev => { if (!prev) return null; const removeNew = (t: Term) => ({ ...t, isNew: false }); return { eq1: { ...prev.eq1, lhs: removeZeroTerms(prev.eq1.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq1.rhs).map(removeNew) }, eq2: { ...prev.eq2, lhs: removeZeroTerms(prev.eq2.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq2.rhs).map(removeNew) } }; }); }, 1000);
    };

    const handleDivision = () => { 
        if (!system || selectedEquationId === null) { setErrorMsg("Selecciona una mesa."); return; }
        const divisor = parseInt(globalDivisor);
        if (isNaN(divisor) || divisor === 0) { setErrorMsg("Divisor inválido."); return; }
        const divideTerm = (t: Term): Term => {
            const f = toFraction(t.value, t.fraction); const rawD = f.d * divisor; const fractionObj = simplifyFraction(f.n, rawD); const newValue = fractionObj.n / fractionObj.d;
            return { ...t, value: newValue, fraction: fractionObj.d !== 1 ? fractionObj : undefined, isNew: true };
        };
        if (selectedEquationId === 3) { setCombinedEquation(prev => { if (!prev) return null; return { ...prev, lhs: removeZeroTerms(prev.lhs.map(divideTerm)), rhs: removeZeroTerms(prev.rhs.map(divideTerm)) }; }); setGlobalDivisor(''); return; }
        const eqId = selectedEquationId;
        markEqIsoStarted(eqId);
        if (postSubReview && postSubReview.targetEqId === eqId && !postSubReview.hadDuplicatesInitially) setPostSubReview(null);
        setSystem(prev => { if (!prev) return null; const targetEq = eqId === 1 ? prev.eq1 : prev.eq2; const updatedEq = { ...targetEq, lhs: removeZeroTerms(targetEq.lhs.map(divideTerm)), rhs: removeZeroTerms(targetEq.rhs.map(divideTerm)) }; return { ...prev, [eqId === 1 ? 'eq1' : 'eq2']: updatedEq }; });
        setGlobalDivisor('');
    };

    const handleMultiplication = () => { 
        if (!system || selectedEquationId === null) { setErrorMsg("Selecciona una mesa."); return; }
        const multiplier = parseInt(globalMultiplier);
        if (isNaN(multiplier) || multiplier === 0) { setErrorMsg("Multiplicador inválido."); return; }
        const multiplyTerm = (t: Term): Term => {
            const f = toFraction(t.value, t.fraction); const rawN = f.n * multiplier; const fractionObj = simplifyFraction(rawN, f.d); const newValue = fractionObj.n / fractionObj.d;
            return { ...t, value: newValue, fraction: fractionObj.d !== 1 ? fractionObj : undefined, isNew: true };
        };
        if (selectedEquationId === 3) { setCombinedEquation(prev => { if (!prev) return null; return { ...prev, lhs: removeZeroTerms(prev.lhs.map(multiplyTerm)), rhs: removeZeroTerms(prev.rhs.map(multiplyTerm)) }; }); setGlobalMultiplier(''); return; }
        const eqId = selectedEquationId;
        markEqIsoStarted(eqId);
        if (postSubReview && postSubReview.targetEqId === eqId && !postSubReview.hadDuplicatesInitially) setPostSubReview(null);
        setSystem(prev => { if (!prev) return null; const targetEq = eqId === 1 ? prev.eq1 : prev.eq2; const updatedEq = { ...targetEq, lhs: removeZeroTerms(targetEq.lhs.map(multiplyTerm)), rhs: removeZeroTerms(targetEq.rhs.map(multiplyTerm)) }; return { ...prev, [eqId === 1 ? 'eq1' : 'eq2']: updatedEq }; });
        setGlobalMultiplier('');
    };

    const handleEliminationExecution = () => { 
        if (!system) return;
        const sourceEq = system.eq1; const targetEq = system.eq2;
        const sumTerms = (listA: Term[], listB: Term[]) => { let result = [...listB]; listA.forEach(termA => { result = insertGrouped(result, { ...termA, id: Math.random().toString(36).substr(2, 9), isNew: true }); }); return removeZeroTerms(result); };
        const newLhs = sumTerms(sourceEq.lhs, targetEq.lhs); const newRhs = sumTerms(sourceEq.rhs, targetEq.rhs);
        const combinedEq: EquationState = { id: 3, lhs: newLhs, rhs: newRhs };
        setCombinedEquation(combinedEq); setEliminationStep('SOLVING_COMBINED'); setSelectedEquationId(3);
    };

    const handleAutoSubstitution = (sourceEqId: number) => {
        if (!system) return;
        const sourceEq = sourceEqId === 1 ? system.eq1 : system.eq2;
        const targetEqId = sourceEqId === 1 ? 2 : 1;
        const targetEq = sourceEqId === 1 ? system.eq2 : system.eq1;
        const isolation = getIsolationState(sourceEq);
        if (!isolation.isolated || !isolation.variable || !isolation.side) return;
        const targetTerms = [...targetEq.lhs, ...targetEq.rhs];
        const targetTerm = targetTerms.find(t => t.type === isolation.variable);
        if (!targetTerm) { setErrorMsg(`Variable no encontrada en Ec. ${targetEqId}`); return; }
        const sourceSide: 'lhs' | 'rhs' = isolation.side === 'lhs' ? 'rhs' : 'lhs';
        const expression = removeZeroTerms(sourceSide === 'rhs' ? sourceEq.rhs : sourceEq.lhs);
        const multFrac = toFraction(targetTerm.value, targetTerm.fraction);
        const computedTerms: Term[] = expression.map(t => {
            const termFrac = toFraction(t.value, t.fraction);
            const rawN = termFrac.n * multFrac.n;
            const rawD = termFrac.d * multFrac.d;
            const frac = simplifyFraction(rawN, rawD);
            return {
                id: Math.random().toString(36).substr(2, 9),
                type: t.type,
                value: frac.n / frac.d,
                isNew: true,
                fraction: frac.d !== 1 ? frac : undefined,
            };
        });
        clearSubTimers();
        setPostSubReview(null);
        setSelectedEquationId(targetEqId);
        setInlineSub({
            sourceEqId,
            sourceSide,
            targetEqId,
            targetTermId: targetTerm.id,
            variable: isolation.variable,
            multiplier: targetTerm.value,
            multiplierFraction: targetTerm.fraction,
            expression,
            computedTerms,
            phase: 'READY_TO_FLY',
            appliedCount: 0,
            activeTermIndex: 0,
        });
    };

    const handleCancelInlineSub = () => {
        clearSubTimers();
        setInlineSub(null);
        setPostSubReview(null);
    };

    const handleFlightComplete = useCallback(() => {
        setInlineSub(prev => (prev && prev.phase === 'FLYING' ? { ...prev, phase: 'INSIDE_PARENS', appliedCount: 0, activeTermIndex: 0 } : prev));
    }, []);

    const handleTermMultiplyComplete = useCallback(() => {
        setInlineSub(prev => {
            if (!prev || prev.phase !== 'TERM_MULTIPLYING') return prev;
            return {
                ...prev,
                phase: 'TERM_DONE',
                appliedCount: Math.min(prev.expression.length, prev.activeTermIndex + 1),
            };
        });
    }, []);

    const handleStepBackInlineSub = () => {
        clearSubTimers();
        // Stepping back while reducing like terms restores the multiplied parentheses view
        if (!inlineSub && postSubReview) {
            setSystem(JSON.parse(JSON.stringify(postSubReview.snapshotSystem)));
            setInlineSub(postSubReview.savedInlineSub);
            setSelectedEquationId(postSubReview.targetEqId);
            if (postSubReview.savedInlineSub.sourceEqId === 3) {
                if (selectedMethod === Method.EQUALIZATION) setEqualizationStep('CHOOSING_SUBSTITUTION');
                if (selectedMethod === Method.ELIMINATION) setEliminationStep('CHOOSING_SUBSTITUTION');
            }
            setPostSubReview(null);
            return;
        }
        if (!inlineSub) return;
        if (inlineSub.phase === 'READY_TO_FLY') {
            const sourceId = inlineSub.sourceEqId;
            setInlineSub(null);
            setSelectedEquationId(sourceId);
            return;
        }
        if (inlineSub.phase === 'INSIDE_PARENS') {
            if (inlineSub.sourceEqId === 0) {
                setInlineSub(null);
                return;
            }
            setInlineSub({ ...inlineSub, phase: 'READY_TO_FLY', appliedCount: 0, activeTermIndex: 0 });
            return;
        }
        if (inlineSub.phase === 'TERM_DONE') {
            if (inlineSub.appliedCount > 1) {
                const nextCount = inlineSub.appliedCount - 1;
                setInlineSub({
                    ...inlineSub,
                    phase: 'TERM_DONE',
                    appliedCount: nextCount,
                    activeTermIndex: Math.max(0, nextCount - 1),
                });
            } else {
                setInlineSub({
                    ...inlineSub,
                    phase: 'INSIDE_PARENS',
                    appliedCount: 0,
                    activeTermIndex: 0,
                });
            }
        }
    };

    const applyMultipliedTermsToBoard = (currentSub: InlineSubstitutionState) => {
        if (!system) return;
        const snapshotSystem: SystemState = JSON.parse(JSON.stringify(system));
        const { targetEqId, targetTermId, computedTerms } = currentSub;
        const nonZeroComputed = removeZeroTerms(computedTerms);
        const targetEq = targetEqId === 1 ? system.eq1 : system.eq2;
        const replaceInList = (list: Term[]) => {
            const idx = list.findIndex(t => t.id === targetTermId);
            if (idx === -1) return removeZeroTerms(list);
            let newList = [...list];
            newList.splice(idx, 1);
            nonZeroComputed.forEach(nt => { newList = insertGrouped(newList, nt); });
            return removeZeroTerms(newList);
        };
        const updatedTarget: EquationState = {
            ...targetEq,
            lhs: replaceInList(targetEq.lhs),
            rhs: replaceInList(targetEq.rhs),
        };
        const hadDuplicatesInitially = getEquationStatus(updatedTarget).needsGrouping;
        setSystem({ ...system, [targetEqId === 1 ? 'eq1' : 'eq2']: updatedTarget });
        setInlineSub(null);
        setSelectedEquationId(targetEqId);
        if (currentSub.sourceEqId === 3) {
            if (selectedMethod === Method.EQUALIZATION) setEqualizationStep('SOLVING_FINAL');
            if (selectedMethod === Method.ELIMINATION) setEliminationStep('SOLVING_FINAL');
        }
        setPostSubReview({
            targetEqId,
            snapshotSystem,
            savedInlineSub: { ...currentSub, phase: 'TERM_DONE', appliedCount: currentSub.expression.length },
            hadDuplicatesInitially,
        });
        subTimersRef.current.push(
            window.setTimeout(() => {
                setSystem(prev => {
                    if (!prev) return null;
                    const removeNew = (t: Term) => ({ ...t, isNew: false });
                    return {
                        eq1: { ...prev.eq1, lhs: removeZeroTerms(prev.eq1.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq1.rhs).map(removeNew) },
                        eq2: { ...prev.eq2, lhs: removeZeroTerms(prev.eq2.lhs).map(removeNew), rhs: removeZeroTerms(prev.eq2.rhs).map(removeNew) },
                    };
                });
            }, 1200)
        );
    };

    const handleAdvanceInlineSub = () => {
        if (!system || !inlineSub) return;
        if (inlineSub.phase === 'READY_TO_FLY') {
            clearSubTimers();
            setInlineSub({ ...inlineSub, phase: 'FLYING' });
            return;
        }
        if (inlineSub.phase === 'INSIDE_PARENS') {
            clearSubTimers();
            if (inlineSub.expression.length === 0) {
                applyMultipliedTermsToBoard(inlineSub);
                return;
            }
            setInlineSub({
                ...inlineSub,
                phase: 'TERM_MULTIPLYING',
                appliedCount: 0,
                activeTermIndex: 0,
            });
            return;
        }
        if (inlineSub.phase === 'TERM_DONE') {
            clearSubTimers();
            if (inlineSub.appliedCount < inlineSub.expression.length) {
                setInlineSub({
                    ...inlineSub,
                    phase: 'TERM_MULTIPLYING',
                    activeTermIndex: inlineSub.appliedCount,
                });
                return;
            }
            applyMultipliedTermsToBoard(inlineSub);
        }
    };

    const handleEqualize = () => { 
        if (!system) return;
        const iso1 = getIsolationState(system.eq1); const iso2 = getIsolationState(system.eq2);
        if (!iso1.isolated || !iso2.isolated || iso1.variable !== iso2.variable) { setErrorMsg("Debes despejar la MISMA variable en ambas ecuaciones."); return; }
        const expr1 = iso1.side === 'lhs' ? system.eq1.rhs : system.eq1.lhs;
        const expr2 = iso2.side === 'lhs' ? system.eq2.rhs : system.eq2.lhs;
        const cloneTerms = (terms: Term[]) => removeZeroTerms(terms).map(t => ({...t, id: Math.random().toString(36).substr(2, 9), isNew: true}));
        const combinedEq: EquationState = { id: 3, lhs: cloneTerms(expr1), rhs: cloneTerms(expr2) };
        setCombinedEquation(combinedEq); setEqualizationStep('SOLVING_COMBINED'); setSelectedEquationId(3);
    };

    const handleSelectEquationForSubstitution = (targetEqId: number) => { 
        if (!system || !eq3ResultValue) return;
        const variableToReplace = eq3ResultValue.variable as TermType; 
        const targetEq = targetEqId === 1 ? system.eq1 : system.eq2;
        const targetTerm = targetEq.lhs.concat(targetEq.rhs).find(t => t.type === variableToReplace);
        if (!targetTerm) { setErrorMsg(`Esa ecuación no tiene la variable ${variableToReplace}`); return; }

        // In Equalization and Elimination, reuse the exact same step-by-step inline substitution from Ec. 3
        if ((selectedMethod === Method.EQUALIZATION || selectedMethod === Method.ELIMINATION) && combinedEquation) {
            const sourceSide: 'lhs' | 'rhs' = combinedEquation.lhs.some(t => t.type === variableToReplace) ? 'rhs' : 'lhs';
            const expression = removeZeroTerms(sourceSide === 'rhs' ? combinedEquation.rhs : combinedEquation.lhs);
            const multFrac = toFraction(targetTerm.value, targetTerm.fraction);
            const computedTerms: Term[] = expression.map(t => {
                const termFrac = toFraction(t.value, t.fraction);
                const rawN = termFrac.n * multFrac.n;
                const rawD = termFrac.d * multFrac.d;
                const frac = simplifyFraction(rawN, rawD);
                return {
                    id: Math.random().toString(36).substr(2, 9),
                    type: t.type,
                    value: frac.n / frac.d,
                    isNew: true,
                    fraction: frac.d !== 1 ? frac : undefined,
                };
            });
            clearSubTimers();
            setPostSubReview(null);
            setSelectedEquationId(targetEqId);
            setInlineSub({
                sourceEqId: 3,
                sourceSide,
                targetEqId,
                targetTermId: targetTerm.id,
                variable: variableToReplace,
                multiplier: targetTerm.value,
                multiplierFraction: targetTerm.fraction,
                expression,
                computedTerms,
                phase: 'READY_TO_FLY',
                appliedCount: 0,
                activeTermIndex: 0,
            });
            return;
        }

        handleEqualizationSubstitution(targetEqId, variableToReplace, eq3ResultValue.value);
        if (selectedMethod === Method.EQUALIZATION) setEqualizationStep('SOLVING_FINAL');
        if (selectedMethod === Method.ELIMINATION) setEliminationStep('SOLVING_FINAL');
    };

    const handleEqualizationSubstitution = (eqId: number, variableType: string, valueToSub: number) => { 
        if (!system) return;
        const targetEq = eqId === 1 ? system.eq1 : system.eq2;
        const updateEq = (eq: EquationState) => {
             const replaceInList = (list: Term[]) => {
                 const newList = list.map(term => {
                     if (term.type !== variableType) return term;
                     const mult = term.value; const finalVal = mult * valueToSub;
                     return { id: Math.random().toString(36).substr(2, 9), type: 'c' as TermType, value: finalVal, isNew: true };
                 });
                 return removeZeroTerms(newList);
             };
             return { ...eq, lhs: replaceInList(eq.lhs), rhs: replaceInList(eq.rhs) };
        };
        setSystem(prev => prev ? { ...prev, [eqId === 1 ? 'eq1' : 'eq2']: updateEq(targetEq) } : null);
        setSelectedEquationId(eqId);
    };

    const handleGraphSubstituteX = (eqId: 1 | 2, xVal: number) => {
        if (!system) return;
        const targetEq = eqId === 1 ? system.eq1 : system.eq2;
        const targetTerm = targetEq.lhs.concat(targetEq.rhs).find(t => t.type === 'x');
        if (!targetTerm) return;
        const xFrac = toFraction(xVal);
        const xTerm: Term = {
            id: Math.random().toString(36).substr(2, 9),
            type: 'c',
            value: xVal,
            isNew: true,
            fraction: xFrac.d !== 1 ? xFrac : undefined,
        };
        const multFrac = toFraction(targetTerm.value, targetTerm.fraction);
        const prodFrac = simplifyFraction(xFrac.n * multFrac.n, xFrac.d * multFrac.d);
        const computedTerm: Term = {
            id: Math.random().toString(36).substr(2, 9),
            type: 'c',
            value: prodFrac.n / prodFrac.d,
            isNew: true,
            fraction: prodFrac.d !== 1 ? prodFrac : undefined,
        };
        clearSubTimers();
        setPostSubReview(null);
        setSelectedEquationId(eqId);
        setInlineSub({
            sourceEqId: 0,
            sourceSide: 'rhs',
            targetEqId: eqId,
            targetTermId: targetTerm.id,
            variable: 'x',
            multiplier: targetTerm.value,
            multiplierFraction: targetTerm.fraction,
            expression: [xTerm],
            computedTerms: [computedTerm],
            phase: 'INSIDE_PARENS',
            appliedCount: 0,
            activeTermIndex: 0,
        });
    };

    const handleGraphRestoreEquation = (eqId: 1 | 2, eqSnapshot: EquationState) => {
        clearSubTimers();
        if (inlineSub?.targetEqId === eqId) setInlineSub(null);
        if (postSubReview?.targetEqId === eqId) setPostSubReview(null);
        setSystem(prev => (prev ? { ...prev, [eqId === 1 ? 'eq1' : 'eq2']: eqSnapshot } : null));
    };

    const handleDragStart = (e: React.DragEvent, data: { source: DragSourceType, termType?: TermType, unitVal?: number, termId?: string, eqId?: number }) => {
        e.stopPropagation();
        e.dataTransfer.setData('application/json', JSON.stringify(data));
        e.dataTransfer.effectAllowed = 'move';
        if (data.termType) setDraggedType(data.termType);
        if (data.eqId) setDraggedEqId(data.eqId);
    };

    const handleDragEnd = () => {
        setDraggedType(null);
        setDraggedEqId(null);
    };

    const canDivide = selectedEquationId !== null && globalDivisor !== '' && !isNaN(parseFloat(globalDivisor)) && parseFloat(globalDivisor) !== 0;
    const canMultiply = selectedEquationId !== null && globalMultiplier !== '' && !isNaN(parseFloat(globalMultiplier)) && parseFloat(globalMultiplier) !== 0;

    const EquationRow = ({ eq, isLocked, isChoiceTarget, isSolvedResult, compact }: { eq: EquationState, isLocked?: boolean, isChoiceTarget?: boolean, isSolvedResult?: boolean, compact?: boolean }) => {
        const isSelected = selectedEquationId === eq.id;
        const isolation = getIsolationState(eq);
        
        const onDropSide = (e: React.DragEvent, side: 'lhs' | 'rhs') => {
             e.preventDefault();
             if(isLocked) return;
             try {
                const data = JSON.parse(e.dataTransfer.getData('application/json'));
                if (data.source === 'tray' && isSelected) {
                    addToBothSides(eq.id, data.termType, data.unitVal);
                } else if (data.source === 'board' && data.eqId === eq.id) {
                    const currentSide = eq.lhs.some(t => t.id === data.termId) ? 'lhs' : 'rhs';
                    if (currentSide !== side) {
                        moveTermToSide(eq.id, data.termId, currentSide);
                    }
                }
             } catch(err) {}
        };

        const onDropTerm = (e: React.DragEvent, targetTerm: Term, side: 'lhs' | 'rhs') => {
            e.preventDefault();
            e.stopPropagation();
            if(isLocked) return;
            try {
                 const data = JSON.parse(e.dataTransfer.getData('application/json'));
                 if (data.source === 'board' && data.eqId === eq.id && data.termId !== targetTerm.id) {
                     combineTerms(eq.id, side, targetTerm.id, data.termId);
                 }
            } catch(err) {}
        };

        const isSubTarget = inlineSub?.targetEqId === eq.id;
        const isMultiplyingHere = isSubTarget && inlineSub?.phase === 'TERM_MULTIPLYING';
        const isPostSubReviewHere = !inlineSub && postSubReview?.targetEqId === eq.id;
        const isWaitingNextHere =
            (isSubTarget &&
                (inlineSub?.phase === 'READY_TO_FLY' ||
                    inlineSub?.phase === 'INSIDE_PARENS' ||
                    inlineSub?.phase === 'TERM_DONE')) ||
            isPostSubReviewHere;
        const isSubSource = inlineSub?.sourceEqId === eq.id;
        const isSourceSideLhs = isSubSource && inlineSub?.sourceSide === 'lhs';
        const isSourceSideRhs = isSubSource && inlineSub?.sourceSide === 'rhs';
        const sourceSideHighlight = (isSrc: boolean) => {
            if (!isSrc || !inlineSub) return '';
            if (inlineSub.phase === 'READY_TO_FLY') {
                return isLightMode
                    ? 'border-purple-600 bg-purple-100/90 ring-4 ring-purple-400/50 shadow-[0_0_24px_rgba(147,51,234,0.28)]'
                    : 'border-fuchsia-400 bg-purple-900/50 ring-4 ring-fuchsia-500/40 shadow-[0_0_26px_rgba(232,121,249,0.35)]';
            }
            if (inlineSub.phase === 'FLYING') {
                return isLightMode
                    ? 'border-purple-500 bg-purple-50/70 opacity-45'
                    : 'border-fuchsia-400/70 bg-purple-950/30 opacity-45';
            }
            return '';
        };
        const hasSubTargetTerm = (list: Term[]) => isSubTarget && !!inlineSub && list.some(t => t.id === inlineSub.targetTermId);

        return (
            <div className={`relative w-full max-w-4xl flex flex-col items-center ${isSubTarget ? 'z-30' : ''}`}>
                <div 
                    onClick={() => {
                        if (isSubTarget) return;
                        if (isChoiceTarget) handleSelectEquationForSubstitution(eq.id);
                        else if (!isLocked && !inlineSub) setSelectedEquationId(eq.id);
                    }}
                    className={`
                        relative w-full flex items-center justify-center transition-all duration-300
                        ${compact
                            ? `gap-1.5 px-1.5 rounded-xl border-2 ${isMultiplyingHere ? 'pt-12 pb-2' : 'py-2'}`
                            : `gap-2.5 md:gap-6 px-3 md:px-6 rounded-2xl md:rounded-3xl border-4 ${isMultiplyingHere ? 'pt-14 md:pt-16 pb-4 md:pb-6' : (combinedEquation ? 'py-2.5 md:py-3.5' : 'py-3 md:py-5')}`
                        }
                        ${isChoiceTarget ? 'border-yellow-400 bg-yellow-500/15 cursor-pointer animate-pulse scale-[1.02]' : ''}
                        ${isSubTarget
                            ? (isLightMode ? 'border-purple-600 bg-white shadow-[0_12px_40px_rgba(147,51,234,0.22)] z-30' : 'border-purple-400 bg-slate-800/80 shadow-[0_0_40px_rgba(168,85,247,0.3)] z-30')
                            : isSolvedResult
                                ? (isLightMode ? 'border-emerald-500 bg-emerald-50/80 shadow-[0_10px_32px_rgba(16,185,129,0.25)] z-20' : 'border-emerald-400 bg-emerald-950/35 shadow-[0_0_32px_rgba(16,185,129,0.3)] z-20')
                                : isSelected
                                    ? (compact
                                        ? (isLightMode ? 'border-cyan-500/70 bg-cyan-50/40' : 'border-cyan-400/70 bg-slate-800/40')
                                        : (isLightMode ? 'border-cyan-600 bg-white shadow-[0_8px_30px_rgba(8,145,178,0.2)] z-20' : 'border-cyan-500 bg-slate-800/50 shadow-[0_0_30px_rgba(6,182,212,0.2)] z-20'))
                                    : (isLightMode ? 'border-slate-300 bg-white/80 hover:bg-white hover:border-slate-400' : 'border-slate-700/60 bg-slate-900/40 opacity-90 hover:opacity-100 hover:bg-slate-800/40 hover:border-slate-500/80')
                        }
                        ${isSubSource ? 'ring-2 ring-purple-400/70' : ''}
                        ${isSolvedResult ? 'pointer-events-none' : (isLocked || (inlineSub && !isSubTarget && !isSubSource) ? 'opacity-50 pointer-events-none grayscale' : '')}
                    `}
                >
                    {!compact && (
                        <span
                            className={`absolute top-2 left-3 px-2 py-0.5 rounded-md text-[10px] md:text-xs font-black uppercase tracking-wider pointer-events-none ${
                                isLightMode
                                    ? 'bg-slate-200 text-slate-700'
                                    : 'bg-slate-800/90 text-slate-300'
                            }`}
                        >
                            {eq.id === 3 ? 'Ec. 3' : `Ec. ${eq.id}`}
                        </span>
                    )}
                    {isSolvedResult ? (
                        <span
                            className={`absolute top-2 right-3 px-2.5 py-0.5 rounded-md text-[10px] md:text-xs font-black uppercase tracking-wider pointer-events-none ${
                                isLightMode
                                    ? 'bg-emerald-600 text-white shadow-sm'
                                    : 'bg-emerald-500/90 text-slate-950 shadow-sm'
                            }`}
                        >
                            ✓ Solución
                        </span>
                    ) : selectedMethod === Method.EQUALIZATION && equalizationStep === 'ISOLATING' && !combinedEquation && isolation.isolated && eq.id !== 3 && (
                        <span
                            className={`absolute top-2 right-3 px-2 py-0.5 rounded-md text-[10px] md:text-xs font-black uppercase tracking-wider pointer-events-none ${
                                isLightMode
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    : 'bg-emerald-900/70 text-emerald-300 border border-emerald-500/40'
                            }`}
                        >
                            ✓ Despejada
                        </span>
                    )}
                    {!isLocked && !inlineSub && selectedMethod === Method.SUBSTITUTION && isolation.isolated && !combinedEquation && (
                        <div className="absolute -left-3 md:-left-8 top-1/2 -translate-y-1/2 z-30 animate-in zoom-in">
                            <button 
                                onClick={(e) => { e.stopPropagation(); handleAutoSubstitution(eq.id); }}
                                className="bg-purple-600 hover:bg-purple-500 text-white p-2.5 md:p-3.5 rounded-full shadow-[0_0_20px_rgba(147,51,234,0.6)] border-2 border-white transition-transform hover:scale-110 flex flex-col items-center"
                                title="Sustituir en la otra ecuación"
                            >
                                <Zap className="w-5 h-5 md:w-7 md:h-7 fill-current" />
                                <span className="text-[9px] font-bold uppercase mt-0.5">Sustituir</span>
                            </button>
                        </div>
                    )}
                    
                    <div 
                        ref={el => { sideRefs.current[`${eq.id}-lhs`] = el; }}
                        className={`flex-1 ${compact ? 'min-w-[82px] min-h-[76px] gap-1 p-1.5 rounded-xl' : `${hasSubTargetTerm(eq.lhs) ? 'max-w-none' : 'max-w-[380px]'} min-w-[110px] md:min-w-[160px] ${combinedEquation ? 'min-h-[84px] md:min-h-[96px]' : 'min-h-[92px] md:min-h-[112px]'} gap-2 md:gap-4 p-2 md:p-3 rounded-2xl`} flex flex-wrap items-center justify-center border-2 border-dashed transition-all duration-300 ${
                            isSourceSideLhs
                                ? sourceSideHighlight(true)
                                : isLightMode
                                    ? 'border-slate-400 bg-slate-100/80 hover:bg-slate-200/70 hover:border-slate-500'
                                    : 'border-slate-700 bg-black/20 hover:bg-black/40 hover:border-slate-600'
                        }`}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => onDropSide(e, 'lhs')}
                    >
                        {eq.lhs.map(t => (
                            isSubTarget && inlineSub && t.id === inlineSub.targetTermId ? (
                                <InlineSubstitutionBlock
                                    key={`sub-${t.id}`}
                                    state={inlineSub}
                                    isLightMode={isLightMode}
                                    slotRef={el => { subSlotRef.current = el; }}
                                    onTermMultiplyComplete={handleTermMultiplyComplete}
                                />
                            ) : (
                                <TermToken 
                                    key={t.id} term={t} 
                                    onDragStart={(e) => handleDragStart(e, { source: 'board', eqId: eq.id, termId: t.id, termType: t.type })}
                                    onDragEnd={handleDragEnd}
                                    onDrop={(e) => onDropTerm(e, t, 'lhs')}
                                    draggedType={draggedType}
                                />
                            )
                        ))}
                        {eq.lhs.length === 0 && <span className={`font-bold text-2xl opacity-50 ${isLightMode ? 'text-slate-500' : 'text-slate-600'}`}>0</span>}
                    </div>

                    <div className={`${compact ? 'text-2xl md:text-3xl' : 'text-3xl md:text-6xl'} font-black ${isLightMode ? 'text-slate-700' : 'text-slate-500'}`}>=</div>

                    <div 
                        ref={el => { sideRefs.current[`${eq.id}-rhs`] = el; }}
                        className={`flex-1 ${compact ? 'min-w-[82px] min-h-[76px] gap-1 p-1.5 rounded-xl' : `${hasSubTargetTerm(eq.rhs) ? 'max-w-none' : 'max-w-[380px]'} min-w-[110px] md:min-w-[160px] ${combinedEquation ? 'min-h-[84px] md:min-h-[96px]' : 'min-h-[92px] md:min-h-[112px]'} gap-2 md:gap-4 p-2 md:p-3 rounded-2xl`} flex flex-wrap items-center justify-center border-2 border-dashed transition-all duration-300 ${
                            isSourceSideRhs
                                ? sourceSideHighlight(true)
                                : isLightMode
                                    ? 'border-slate-400 bg-slate-100/80 hover:bg-slate-200/70 hover:border-slate-500'
                                    : 'border-slate-700 bg-black/20 hover:bg-black/40 hover:border-slate-600'
                        }`}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => onDropSide(e, 'rhs')}
                    >
                        {eq.rhs.map(t => (
                            isSubTarget && inlineSub && t.id === inlineSub.targetTermId ? (
                                <InlineSubstitutionBlock
                                    key={`sub-${t.id}`}
                                    state={inlineSub}
                                    isLightMode={isLightMode}
                                    slotRef={el => { subSlotRef.current = el; }}
                                    onTermMultiplyComplete={handleTermMultiplyComplete}
                                />
                            ) : (
                                <TermToken 
                                    key={t.id} term={t} 
                                    onDragStart={(e) => handleDragStart(e, { source: 'board', eqId: eq.id, termId: t.id, termType: t.type })}
                                    onDragEnd={handleDragEnd}
                                    onDrop={(e) => onDropTerm(e, t, 'rhs')}
                                    draggedType={draggedType}
                                />
                            )
                        ))}
                        {eq.rhs.length === 0 && <span className={`font-bold text-2xl opacity-50 ${isLightMode ? 'text-slate-500' : 'text-slate-600'}`}>0</span>}
                    </div>
                </div>

                {isWaitingNextHere && (inlineSub || isPostSubReviewHere) && (() => {
                    const caption = (() => {
                        if (isPostSubReviewHere) {
                            return 'Reduce los términos semejantes (arrastra las fichas iguales)';
                        }
                        if (!inlineSub) return '';
                        const multTxt = formatMultiplierLabel(inlineSub.multiplier, inlineSub.multiplierFraction);
                        if (inlineSub.phase === 'READY_TO_FLY') {
                            return 'Meter el despeje en el paréntesis';
                        }
                        if (inlineSub.phase === 'INSIDE_PARENS') {
                            const firstTerm = inlineSub.expression[0];
                            return firstTerm ? `Multiplicar ${multTxt} por (${formatTermLabel(firstTerm, true)})` : 'Quitar paréntesis';
                        }
                        if (inlineSub.appliedCount < inlineSub.expression.length) {
                            const nextTerm = inlineSub.expression[inlineSub.appliedCount];
                            return `Multiplicar ${multTxt} por (${formatTermLabel(nextTerm, true)})`;
                        }
                        return 'Quitar paréntesis para reducir términos semejantes';
                    })();
                    const isNextDisabled = isPostSubReviewHere;

                    return (
                        <div className="mt-3 flex flex-col items-center gap-1.5 z-40 animate-in slide-in-from-top-2 fade-in duration-300">
                            <div className="flex items-center justify-center gap-2.5">
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleStepBackInlineSub();
                                    }}
                                    className={`flex items-center gap-1.5 font-extrabold rounded-full border-2 shadow transition-all hover:scale-105 ${
                                        isFullscreen ? 'px-6 py-3.5 text-lg md:text-xl' : 'px-4 py-2.5 text-sm md:text-base'
                                    } ${
                                        isLightMode
                                            ? 'bg-white border-purple-400 text-purple-700 hover:bg-purple-50'
                                            : 'bg-slate-800 border-purple-400/80 text-purple-200 hover:bg-slate-700'
                                    }`}
                                    title="Regresar al paso anterior"
                                >
                                    <ArrowLeft className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                                    <span>Atrás</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={isNextDisabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleAdvanceInlineSub();
                                    }}
                                    className={`flex items-center gap-2 font-black rounded-full border-2 shadow transition-all ${
                                        isFullscreen ? 'px-8 py-3.5 text-lg md:text-xl' : 'px-6 py-2.5 text-sm md:text-base'
                                    } ${
                                        isNextDisabled
                                            ? isLightMode
                                                ? 'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed opacity-70'
                                                : 'bg-slate-800/60 border-slate-700 text-slate-500 cursor-not-allowed opacity-70'
                                            : 'bg-purple-600 hover:bg-purple-500 text-white border-white shadow-[0_8px_28px_rgba(147,51,234,0.55)] hover:scale-105'
                                    }`}
                                >
                                    <span>Siguiente</span>
                                    <ArrowRight className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} />
                                </button>
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleCancelInlineSub();
                                    }}
                                    title={isPostSubReviewHere ? 'Ocultar controles' : 'Cancelar sustitución'}
                                    aria-label={isPostSubReviewHere ? 'Ocultar controles' : 'Cancelar sustitución'}
                                    className={`p-2.5 rounded-full border shadow transition-colors ${
                                        isLightMode
                                            ? 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                            : 'bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700 hover:text-white'
                                    }`}
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <span className={`text-[11px] md:text-xs font-bold tracking-wide ${isLightMode ? 'text-purple-700' : 'text-purple-300'}`}>
                                {caption}
                            </span>
                        </div>
                    );
                })()}
            </div>
        );
    };

    const getStepInfo = () => {
        if (!system) return { title: "CARGANDO", instruction: "Preparando laboratorio...", icon: RefreshCw, color: "text-slate-400" };
        if (selectedMethod === Method.GRAPHING) return { title: "MÉTODO GRÁFICO", instruction: "Tabula puntos y encuentra el cruce.", icon: Target, color: "text-cyan-400" };
        
        const st1 = getEquationStatus(system.eq1); 
        const st2 = getEquationStatus(system.eq2);
        const iso1 = getIsolationState(system.eq1); 
        const iso2 = getIsolationState(system.eq2);
        const st3 = combinedEquation ? getEquationStatus(combinedEquation) : null;

        if (isProblemSolved) return { title: "¡SISTEMA COMPLETADO!", instruction: "Has encontrado ambas variables. Toca el botón VALIDAR abajo para continuar.", color: "text-emerald-400", icon: Trophy };

        if (selectedMethod === Method.SUBSTITUTION) {
            if (inlineSub) {
                const multTxt = formatMultiplierLabel(inlineSub.multiplier, inlineSub.multiplierFraction);
                if (inlineSub.phase === 'READY_TO_FLY' || inlineSub.phase === 'FLYING') {
                    return { title: "SUSTITUYENDO", instruction: `Presiona 'Siguiente' para meter el despeje al paréntesis, o 'Atrás' para volver.`, icon: ArrowRight, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'INSIDE_PARENS') {
                    return { title: "DISTRIBUTIVA", instruction: `Presiona 'Siguiente' para que el ${multTxt} se mueva sobre el primer término y lo multiplique.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'TERM_MULTIPLYING') {
                    return { title: "MULTIPLICANDO", instruction: `Observa cómo el ${multTxt} multiplica al término marcado.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.appliedCount < inlineSub.expression.length) {
                    const nextTerm = inlineSub.expression[inlineSub.appliedCount];
                    return { title: "DISTRIBUTIVA", instruction: `Presiona 'Siguiente' para multiplicar ${multTxt} por (${formatTermLabel(nextTerm, true)}), o 'Atrás' para repetir.`, icon: Zap, color: "text-purple-400" };
                }
                return { title: "PARÉNTESIS LISTOS", instruction: `Presiona 'Siguiente' para quitar los paréntesis y reducir términos semejantes.`, icon: Zap, color: "text-emerald-400" };
            }
            if (postSubReview) {
                return { title: "REDUCIR TÉRMINOS", instruction: `Arrastra las fichas iguales para reducir términos semejantes en la Ec. ${postSubReview.targetEqId}. Usa 'Atrás' si quieres repetir la multiplicación.`, icon: Combine, color: "text-yellow-400" };
            }
            if (!iso1.isolated && !iso2.isolated) {
                return { title: "PASO 1: DESPEJE", instruction: "Elige una ecuación y deja una variable sola moviendo las fichas.", icon: Split, color: "text-yellow-400" };
            }
            const isolatedEqId = iso1.isolated ? 1 : 2;
            const isolation = iso1.isolated ? iso1 : iso2;
            const targetEq = isolatedEqId === 1 ? system.eq2 : system.eq1;
            const targetHasVar = targetEq.lhs.concat(targetEq.rhs).some(t => t.type === isolation.variable);

            if (targetHasVar) {
                return { title: "PASO 2: INFILTRACIÓN", instruction: `Toca el botón 'Sustituir' en la Ec. ${isolatedEqId} para usarla en la otra.`, icon: Zap, color: "text-purple-400" };
            }
            return { title: "PASO 3: RESOLUCIÓN", instruction: `Resuelve la ecuación simplificando y moviendo fichas.`, icon: RefreshCw, color: "text-cyan-400" };
        }

        if (selectedMethod === Method.ELIMINATION) {
            if (inlineSub) {
                const multTxt = formatMultiplierLabel(inlineSub.multiplier, inlineSub.multiplierFraction);
                if (inlineSub.phase === 'READY_TO_FLY' || inlineSub.phase === 'FLYING') {
                    return { title: "SUSTITUYENDO", instruction: `Presiona 'Siguiente' para meter el valor de la Ec. 3 al paréntesis, o 'Atrás' para elegir otra ecuación.`, icon: ArrowRight, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'INSIDE_PARENS') {
                    return { title: "MULTIPLICAR", instruction: `Presiona 'Siguiente' para que el ${multTxt} se mueva sobre el valor dentro del paréntesis.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'TERM_MULTIPLYING') {
                    return { title: "MULTIPLICANDO", instruction: `Observa cómo el ${multTxt} multiplica al término dentro del paréntesis.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.appliedCount < inlineSub.expression.length) {
                    const nextTerm = inlineSub.expression[inlineSub.appliedCount];
                    return { title: "MULTIPLICAR", instruction: `Presiona 'Siguiente' para multiplicar ${multTxt} por (${formatTermLabel(nextTerm, true)}), o 'Atrás' para repetir.`, icon: Zap, color: "text-purple-400" };
                }
                return { title: "PARÉNTESIS LISTOS", instruction: `Presiona 'Siguiente' para quitar los paréntesis y despejar la segunda variable.`, icon: Zap, color: "text-emerald-400" };
            }
            if (postSubReview) {
                return { title: "REDUCIR TÉRMINOS", instruction: `Arrastra las fichas iguales en la Ec. ${postSubReview.targetEqId} para continuar. Usa 'Atrás' si quieres repetir la sustitución.`, icon: Combine, color: "text-yellow-400" };
            }
            if (eliminationStep === 'SOLVING_COMBINED' && combinedEquation && st3) return { title: "RESOLVIENDO COMBINADA", instruction: "Simplifica la nueva ecuación para hallar la primera variable.", color: "text-pink-400", icon: Combine };
            if (eliminationStep === 'CHOOSING_SUBSTITUTION' && eq3ResultValue) return { title: "ELIGE DÓNDE SUSTITUIR", instruction: `Toca la Ecuación 1 o 2 para sustituir el valor encontrado paso a paso.`, color: "text-yellow-400", icon: MousePointerClick };
            if (eliminationStep === 'SOLVING_FINAL') return { title: "ENCUENTRA LA SEGUNDA", instruction: "Resuelve para encontrar la última variable.", color: "text-purple-400", icon: Zap };
            return { title: "PREPARA ELIMINACIÓN", instruction: "Busca coeficientes opuestos usando el multiplicador.", color: "text-cyan-400", icon: X };
        }

        if (selectedMethod === Method.EQUALIZATION) {
            if (inlineSub) {
                const multTxt = formatMultiplierLabel(inlineSub.multiplier, inlineSub.multiplierFraction);
                if (inlineSub.phase === 'READY_TO_FLY' || inlineSub.phase === 'FLYING') {
                    return { title: "SUSTITUYENDO", instruction: `Presiona 'Siguiente' para meter el valor de la Ec. 3 al paréntesis, o 'Atrás' para elegir otra ecuación.`, icon: ArrowRight, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'INSIDE_PARENS') {
                    return { title: "MULTIPLICAR", instruction: `Presiona 'Siguiente' para que el ${multTxt} se mueva sobre el valor dentro del paréntesis.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.phase === 'TERM_MULTIPLYING') {
                    return { title: "MULTIPLICANDO", instruction: `Observa cómo el ${multTxt} multiplica al término dentro del paréntesis.`, icon: Zap, color: "text-purple-400" };
                }
                if (inlineSub.appliedCount < inlineSub.expression.length) {
                    const nextTerm = inlineSub.expression[inlineSub.appliedCount];
                    return { title: "MULTIPLICAR", instruction: `Presiona 'Siguiente' para multiplicar ${multTxt} por (${formatTermLabel(nextTerm, true)}), o 'Atrás' para repetir.`, icon: Zap, color: "text-purple-400" };
                }
                return { title: "PARÉNTESIS LISTOS", instruction: `Presiona 'Siguiente' para quitar los paréntesis y despejar la segunda variable.`, icon: Zap, color: "text-emerald-400" };
            }
            if (postSubReview) {
                return { title: "REDUCIR TÉRMINOS", instruction: `Arrastra las fichas iguales en la Ec. ${postSubReview.targetEqId} para continuar. Usa 'Atrás' si quieres repetir la sustitución.`, icon: Combine, color: "text-yellow-400" };
            }
            if (equalizationStep === 'SOLVING_COMBINED' && combinedEquation && st3) return { title: "RESOLVIENDO COMBINADA", instruction: "Resuelve la nueva ecuación.", color: "text-pink-400", icon: Combine };
            if (equalizationStep === 'CHOOSING_SUBSTITUTION' && eq3ResultValue) return { title: "ELIGE DÓNDE SUSTITUIR", instruction: `Toca la Ecuación 1 o 2 para sustituir el valor encontrado paso a paso.`, color: "text-yellow-400", icon: MousePointerClick };
            if (equalizationStep === 'SOLVING_FINAL') return { title: "ENCUENTRA LA SEGUNDA", instruction: "Resuelve la ecuación para encontrar la última variable.", color: "text-purple-400", icon: Zap };
            if (iso1.isolated && iso2.isolated && iso1.variable === iso2.variable) return { title: "LISTO PARA IGUALAR", instruction: "Toca el botón 'IGUALAR' para fusionarlas.", color: "text-pink-400", icon: Link2 };
            if (iso1.isolated && iso2.isolated && iso1.variable !== iso2.variable) {
                const firstVar = eqIsoFirstDoneId === 2 ? iso2.variable : iso1.variable;
                return { title: "MISMA VARIABLE", instruction: `Despejaste variables distintas. Despeja '${firstVar}' en la ecuación habilitada.`, color: "text-orange-400", icon: Split };
            }
            if (iso1.isolated && !iso2.isolated) {
                return { title: "DESPEJA EC. 2", instruction: `Ec. 1 lista (${iso1.variable} despejada). Ahora despeja '${iso1.variable}' en la Ec. 2.`, color: "text-yellow-400", icon: Split };
            }
            if (iso2.isolated && !iso1.isolated) {
                return { title: "DESPEJA EC. 1", instruction: `Ec. 2 lista (${iso2.variable} despejada). Ahora despeja '${iso2.variable}' en la Ec. 1.`, color: "text-yellow-400", icon: Split };
            }
            if (eqIsoActiveId !== null) {
                return { title: `DESPEJA EC. ${eqIsoActiveId}`, instruction: `Termina de despejar una variable en la Ec. ${eqIsoActiveId}. La otra se habilitará al terminar.`, color: "text-yellow-400", icon: Split };
            }
            return { title: "PASO 1: DESPEJAR", instruction: "Elige una ecuación y despeja una variable. La otra se bloqueará mientras terminas.", color: "text-yellow-400", icon: Split };
        }

        const targetId = selectedEquationId || (st1.solved ? 2 : 1);
        const targetSt = targetId === 3 && combinedEquation ? st3! : (targetId === 1 ? st1 : st2);
        if (targetSt.needsGrouping) return { title: "SIMPLIFICAR", instruction: `Une las fichas iguales arrastrándolas.`, color: "text-yellow-400", icon: Combine };
        if (targetSt.needsMoving) return { title: `EQUILIBRAR`, instruction: "Mueve términos al otro lado para aislar la variable.", color: "text-cyan-400", icon: Scale };
        if (targetSt.needsDivision) return { title: `DIVIDIR`, instruction: `Divide ambos lados entre el coeficiente.`, color: "text-orange-400", icon: Split };
        return { title: "ANALIZANDO...", instruction: "Selecciona una mesa para trabajar.", color: "text-slate-400", icon: RefreshCw };
    };

    const stepInfo = getStepInfo();
    const StepIcon = stepInfo.icon;
    const LIGHT_COLOR_MAP: Record<string, string> = {
        'text-yellow-400': 'text-amber-700',
        'text-cyan-400': 'text-cyan-700',
        'text-emerald-400': 'text-emerald-700',
        'text-purple-400': 'text-purple-700',
        'text-pink-400': 'text-pink-700',
        'text-orange-400': 'text-orange-700',
        'text-slate-400': 'text-slate-700',
    };
    const stepColor = isLightMode ? (LIGHT_COLOR_MAP[stepInfo.color] || 'text-slate-800') : stepInfo.color;
    const iso1 = system ? getIsolationState(system.eq1) : { isolated: false, variable: '' };
    const iso2 = system ? getIsolationState(system.eq2) : { isolated: false, variable: '' };
    const isEqLockedForIsolation = (eqId: 1 | 2): boolean => {
        if (selectedMethod !== Method.EQUALIZATION || equalizationStep !== 'ISOLATING' || !!combinedEquation) return false;
        if (iso1.isolated && iso2.isolated) {
            if (iso1.variable === iso2.variable) return true;
            const firstDone = eqIsoFirstDoneId ?? 1;
            return eqId === firstDone;
        }
        if (iso1.isolated) return eqId === 1;
        if (iso2.isolated) return eqId === 2;
        if (eqIsoActiveId !== null) return eqId !== eqIsoActiveId;
        return false;
    };
    const canEqualize = selectedMethod === Method.EQUALIZATION && iso1.isolated && iso2.isolated && iso1.variable === iso2.variable && !combinedEquation && equalizationStep === 'ISOLATING';
    const getVisualSum = (type: string) => { if (!system) return 999; const sumInEq = (eq: EquationState) => eq.lhs.filter(t => t.type === type).reduce((a, b) => a + b.value, 0) - eq.rhs.filter(t => t.type === type).reduce((a, b) => a + b.value, 0); return sumInEq(system.eq1) + sumInEq(system.eq2); };
    const canEliminate = selectedMethod === Method.ELIMINATION && !combinedEquation && eliminationStep === 'PREPARING' && (Math.abs(getVisualSum('x')) < 0.01 || Math.abs(getVisualSum('y')) < 0.01);
    const st1Info = system ? getEquationStatus(system.eq1) : null;
    const st2Info = system ? getEquationStatus(system.eq2) : null;
    const isAdvMethod = selectedMethod === Method.EQUALIZATION || selectedMethod === Method.ELIMINATION;
    const eq1IsSolvedResult = Boolean(
        isProblemSolved &&
        st1Info?.solved &&
        (!isAdvMethod || !eq3ResultValue || [...st1Info.types][0] !== eq3ResultValue.variable)
    );
    const eq2IsSolvedResult = Boolean(
        isProblemSolved &&
        st2Info?.solved &&
        (!isAdvMethod || !eq3ResultValue || [...st2Info.types][0] !== eq3ResultValue.variable)
    );
    const eq3IsSolvedResult = Boolean(isProblemSolved && isAdvMethod && eq3ResultValue && combinedEquation);
    
    if (isPortrait) return <div className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center p-8 text-center animate-in fade-in"> <Smartphone className="w-20 h-20 text-cyan-500 animate-pulse mb-6 rotate-90" /> <h1 className="text-2xl font-black text-white mb-2 uppercase">Gira tu celular</h1> <p className="text-slate-400 text-sm">Usa modo horizontal.</p> </div>;

    return (
        <div className={`h-full w-full flex flex-col overflow-hidden font-sans select-none relative transition-colors duration-200 ${isLightMode ? 'bg-slate-100 text-slate-900' : 'bg-slate-950 text-slate-100'}`}>
            
            {showFeedback && (
                <div className="absolute inset-0 z-[200] flex flex-col items-center justify-center bg-black/80 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="relative animate-bounce">
                        <Star className="w-32 h-32 text-yellow-400 fill-yellow-400 drop-shadow-[0_0_50px_rgba(250,204,21,0.8)]" />
                        <Sparkles className="absolute top-0 right-0 w-12 h-12 text-white animate-pulse" />
                    </div>
                    <h1 className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-yellow-300 via-orange-400 to-red-500 mt-6 animate-in zoom-in duration-500">
                        {feedbackPhrase}
                    </h1>
                </div>
            )}

            <header className={`${isFullscreen ? 'h-16 md:h-20 px-5' : 'h-14 md:h-16 px-4'} shrink-0 border-b flex justify-between items-center z-50 relative transition-all ${isLightMode ? 'bg-white/95 border-slate-300 shadow-sm' : 'bg-slate-900/90 border-white/5 shadow-lg'}`}>
                <div className="flex items-center gap-2"> <Layers className={`${isLightMode ? 'text-cyan-600' : 'text-cyan-400'} ${isFullscreen ? 'w-6 h-6 md:w-7 md:h-7' : 'w-5 h-5'}`} /> <h1 className={`${isFullscreen ? 'text-xl md:text-2xl' : 'text-lg'} font-black tracking-tighter`}>ALG<span className={isLightMode ? 'text-cyan-600' : 'text-cyan-400'}>LAB</span></h1> </div>
                <div className={`flex rounded-lg p-0.5 overflow-hidden ${isLightMode ? 'bg-slate-200' : 'bg-black/30'}`}> 
                    {[Method.SUBSTITUTION, Method.EQUALIZATION, Method.ELIMINATION, Method.GRAPHING].map(m => ( 
                        <button key={m} onClick={() => handleMethodSwitch(m)} className={`px-2 md:px-3.5 ${isFullscreen ? 'py-2 text-xs md:text-sm' : 'py-1.5 text-[10px] md:text-xs'} font-bold rounded transition-all duration-200 ${selectedMethod === m ? 'bg-cyan-600 text-white shadow-lg scale-105' : (isLightMode ? 'text-slate-600 hover:text-slate-900 hover:bg-white/70' : 'text-slate-400 hover:text-white hover:bg-slate-800')}`}> 
                            {METHOD_LABELS[m]} 
                        </button> 
                    ))} 
                </div>
                <div className="flex gap-1.5 md:gap-2 items-center"> 
                    <button onClick={() => setIsMobileChatOpen(true)} className={`p-2 rounded md:hidden ${isLightMode ? 'bg-slate-200 text-cyan-700' : 'bg-slate-800 text-cyan-400'}`}><MessageCircle className="w-4 h-4" /></button> 
                    <button
                        onClick={() => setIsDrawingOpen(prev => !prev)}
                        className={`flex items-center gap-1.5 ${isFullscreen ? 'px-3 py-2.5 text-sm' : 'px-2.5 py-1.5 text-xs md:text-sm'} rounded-lg font-bold shadow transition-colors ${isDrawingOpen ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 ring-2 ring-amber-300' : (isLightMode ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-slate-700 hover:bg-slate-600 text-white')}`}
                        title={isDrawingOpen ? "Desactivar plumones" : "Activar plumones para anotar"}
                        aria-label="Plumones"
                    >
                        <PenTool className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} />
                        <span className="hidden xl:inline">PLUMONES</span>
                    </button>
                    <button
                        onClick={() => setIsLightMode(prev => !prev)}
                        className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-lg shadow transition-colors ${isLightMode ? 'bg-slate-200 hover:bg-slate-300 text-amber-600' : 'bg-slate-700 hover:bg-slate-600 text-amber-300'}`}
                        title={isLightMode ? "Cambiar a modo oscuro" : "Cambiar a modo claro"}
                        aria-label={isLightMode ? "Cambiar a modo oscuro" : "Cambiar a modo claro"}
                    >
                        {isLightMode ? <Moon className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} /> : <Sun className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} />}
                    </button>
                    <button onClick={() => setIsEditorOpen(true)} className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-lg shadow transition-colors ${isLightMode ? 'bg-slate-200 hover:bg-slate-300 text-slate-800' : 'bg-slate-700 hover:bg-slate-600 text-white'}`} title="Crear tu propia ecuación"> <Pencil className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} /> </button> 
                    <button onClick={() => { setClearDrawingSignal(n => n + 1); handleNewProblem(); }} className={`flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 ${isFullscreen ? 'px-4 py-2.5 text-sm md:text-base' : 'px-3 py-1.5 text-xs md:text-sm'} rounded-lg font-extrabold text-white shadow-lg transition-all hover:scale-105`} title="Generar un nuevo sistema con soluciones enteras"> <RefreshCw className={`${isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} ${isLoading ? 'animate-spin' : ''}`} /> <span className="hidden sm:inline md:hidden">NUEVO</span> <span className="hidden md:inline">NUEVO EJERCICIO</span> </button> 
                    <button onClick={() => window.open('https://youtu.be/0ZN2G1f7KG0', '_blank')} className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-lg bg-red-600 hover:bg-red-500 text-white shadow-lg transition-transform hover:scale-105`} title="Tutorial"> <Youtube className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} /> </button>
                    <button
                        onClick={toggleFullscreen}
                        className={`flex items-center gap-1.5 ${isFullscreen ? 'px-3.5 py-2.5 text-sm md:text-base' : 'px-2.5 py-1.5 text-xs md:text-sm'} rounded-lg font-bold text-white shadow transition-colors ${isFullscreen ? 'bg-cyan-600 hover:bg-cyan-500' : 'bg-indigo-600 hover:bg-indigo-500'}`}
                        title={isFullscreen ? "Salir de pantalla completa" : "Proyectar en pantalla completa"}
                        aria-label={isFullscreen ? "Salir de pantalla completa" : "Proyectar en pantalla completa"}
                    >
                        {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-4 h-4" />}
                        <span className="hidden lg:inline">{isFullscreen ? 'SALIR' : 'PROYECTAR'}</span>
                    </button>
                    {selectedMethod !== Method.GRAPHING && (
                        <button onClick={() => setIsGuideOpen(!isGuideOpen)} className={`${isFullscreen ? 'p-2.5' : 'p-2'} rounded-lg transition-colors ${isGuideOpen ? 'bg-cyan-600 text-white' : (isLightMode ? 'bg-slate-200 text-slate-600 hover:text-slate-900' : 'bg-slate-800 text-slate-400 hover:text-white')}`} title="Mostrar u ocultar guía"> <BookOpen className={isFullscreen ? 'w-5 h-5' : 'w-4 h-4'} /> </button> 
                    )}
                </div>
            </header>

            <div className="flex-1 flex overflow-hidden relative">
                <DrawingOverlay
                    isActive={isDrawingOpen}
                    onClose={() => setIsDrawingOpen(false)}
                    isLightMode={isLightMode}
                    isFullscreen={isFullscreen}
                    clearSignal={clearDrawingSignal}
                />
                <aside className={`${
                    selectedMethod === Method.GRAPHING
                        ? (isFullscreen ? 'w-36 md:w-44 py-3 gap-3' : 'w-32 md:w-40 py-2.5 gap-2.5')
                        : (isFullscreen ? 'w-44 md:w-52 xl:w-56 py-4 gap-5' : 'w-32 md:w-44 py-3 md:py-4 gap-4')
                } border-r flex flex-col items-center overflow-y-auto no-scrollbar z-30 shadow-2xl shrink-0 transition-all ${isLightMode ? 'bg-white border-slate-300' : 'bg-slate-900 border-slate-700/50'}`}>
                        <div className="flex flex-col items-center gap-2 w-full px-2">
                            <span className={`${isFullscreen ? 'text-xs md:text-sm' : 'text-[10px] md:text-xs'} uppercase font-extrabold tracking-wider ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>CANTIDAD</span>
                            <div className={`flex rounded-xl ${isFullscreen ? 'p-1.5 gap-2' : 'p-1 gap-1.5'} items-center border shadow-inner ${isLightMode ? 'bg-slate-100 border-slate-300' : 'bg-slate-800 border-slate-600'}`}>
                                <button onClick={() => adjustQuantity(-1)} className={`${isFullscreen ? 'p-2' : 'p-1.5'} rounded-lg transition-colors ${isLightMode ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-200' : 'text-slate-200 hover:text-white hover:bg-slate-700'}`} aria-label="Disminuir cantidad"><Minus className={isFullscreen ? 'w-5 h-5 md:w-6 md:h-6' : 'w-4 h-4 md:w-5 md:h-5'} /></button>
                                <input type="number" className={`${isFullscreen ? 'w-12 md:w-14 text-2xl md:text-3xl' : 'w-10 md:w-12 text-lg md:text-2xl'} bg-transparent text-center font-black outline-none appearance-none ${isLightMode ? 'text-cyan-700' : 'text-cyan-400'}`} value={trayQuantityStr} onChange={(e) => handleQuantityChange(e.target.value)} onBlur={() => setTrayQuantityStr(trayQuantity.toString())} />
                                <button onClick={() => adjustQuantity(1)} className={`${isFullscreen ? 'p-2' : 'p-1.5'} rounded-lg transition-colors ${isLightMode ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-200' : 'text-slate-200 hover:text-white hover:bg-slate-700'}`} aria-label="Aumentar cantidad"><Plus className={isFullscreen ? 'w-5 h-5 md:w-6 md:h-6' : 'w-4 h-4 md:w-5 md:h-5'} /></button>
                            </div>
                        </div>
                        <div className={`w-3/4 h-px ${isLightMode ? 'bg-slate-300' : 'bg-slate-700/70'}`}></div>
                        <div className={`flex flex-col ${isFullscreen ? 'gap-4' : 'gap-2.5 md:gap-3.5'} w-full px-2 flex-1 items-center justify-center`}>
                            <div className={`flex ${isFullscreen ? 'gap-3.5' : 'gap-2.5'} justify-center w-full`}>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'x', unitVal: 1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'x', 1)}> <TrayIcon type="x" val={1} label={`+${trayQuantity}x`} large={isFullscreen} /> </div>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'x', unitVal: -1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'x', -1)}> <TrayIcon type="x" val={-1} label={`-${trayQuantity}x`} large={isFullscreen} /> </div>
                            </div>
                            <div className={`flex ${isFullscreen ? 'gap-3.5' : 'gap-2.5'} justify-center w-full`}>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'y', unitVal: 1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'y', 1)}> <TrayIcon type="y" val={1} label={`+${trayQuantity}y`} large={isFullscreen} /> </div>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'y', unitVal: -1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'y', -1)}> <TrayIcon type="y" val={-1} label={`-${trayQuantity}y`} large={isFullscreen} /> </div>
                            </div>
                            <div className={`flex ${isFullscreen ? 'gap-3.5' : 'gap-2.5'} justify-center w-full`}>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'c', unitVal: 1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'c', 1)}> <TrayIcon type="c" val={1} label={`+${trayQuantity}`} large={isFullscreen} /> </div>
                                <div draggable onDragStart={(e) => handleDragStart(e, { source: 'tray', termType: 'c', unitVal: -1 })} onDragEnd={handleDragEnd} onClick={() => selectedEquationId && addToBothSides(selectedEquationId, 'c', -1)}> <TrayIcon type="c" val={-1} label={`-${trayQuantity}`} large={isFullscreen} /> </div>
                            </div>
                        </div>
                        <div className={`w-3/4 h-px ${isLightMode ? 'bg-slate-300' : 'bg-slate-700/70'}`}></div>
                        <div className="flex flex-col items-center gap-2 w-full px-2">
                            <span className={`${isFullscreen ? 'text-xs md:text-sm' : 'text-[10px] md:text-xs'} uppercase font-extrabold tracking-wider ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>DIVISIÓN</span>
                            <div className="flex items-center gap-2 w-full justify-center">
                                <input type="number" placeholder="÷" className={`${isFullscreen ? 'w-16 md:w-20 h-14 text-2xl' : 'w-12 md:w-16 h-10 md:h-11 text-lg md:text-xl'} rounded-lg border-2 text-center font-black outline-none ${isLightMode ? 'bg-slate-100 border-slate-400 text-cyan-700' : 'bg-black/40 border-slate-600 text-cyan-400'}`} value={globalDivisor} onChange={(e) => setGlobalDivisor(e.target.value)} />
                                <button onClick={() => handleDivision()} disabled={!canDivide} className={`${isFullscreen ? 'w-14 h-14 rounded-xl' : 'w-10 h-10 md:w-11 md:h-11 rounded-lg'} flex items-center justify-center transition-all shadow ${canDivide ? 'bg-orange-600 hover:bg-orange-500 text-white' : (isLightMode ? 'bg-slate-300 text-slate-500' : 'bg-slate-700 opacity-50')}`} aria-label="Dividir ecuación"> <Divide className={isFullscreen ? 'w-7 h-7' : 'w-5 h-5 md:w-6 md:h-6'} /> </button>
                            </div>
                        </div>
                        <div className={`w-3/4 h-px ${isLightMode ? 'bg-slate-300' : 'bg-slate-700/70'}`}></div>
                        <div className="flex flex-col items-center gap-2 w-full px-2 pb-2">
                            <span className={`${isFullscreen ? 'text-xs md:text-sm' : 'text-[10px] md:text-xs'} uppercase font-extrabold tracking-wider ${isLightMode ? 'text-slate-700' : 'text-slate-300'}`}>MULTIPLICAR</span>
                            <div className="flex items-center gap-2 w-full justify-center">
                                <input type="number" placeholder="×" className={`${isFullscreen ? 'w-16 md:w-20 h-14 text-2xl' : 'w-12 md:w-16 h-10 md:h-11 text-lg md:text-xl'} rounded-lg border-2 text-center font-black outline-none ${isLightMode ? 'bg-slate-100 border-slate-400 text-emerald-700' : 'bg-black/40 border-slate-600 text-emerald-400'}`} value={globalMultiplier} onChange={(e) => setGlobalMultiplier(e.target.value)} />
                                <button onClick={() => handleMultiplication()} disabled={!canMultiply} className={`${isFullscreen ? 'w-14 h-14 rounded-xl' : 'w-10 h-10 md:w-11 md:h-11 rounded-lg'} flex items-center justify-center transition-all shadow ${canMultiply ? 'bg-emerald-700 hover:bg-emerald-600 text-white' : (isLightMode ? 'bg-slate-300 text-slate-500' : 'bg-slate-700 opacity-50')}`} aria-label="Multiplicar ecuación"> <X className={isFullscreen ? 'w-7 h-7' : 'w-5 h-5 md:w-6 md:h-6'} /> </button>
                            </div>
                        </div>
                    </aside>
                
                <div className={`flex-1 relative flex items-center justify-center overflow-hidden transition-all duration-300 ${isLightMode ? 'bg-slate-100' : 'bg-slate-950'} ${isGuideOpen && selectedMethod !== Method.GRAPHING ? (isFullscreen ? 'lg:pr-80 xl:pr-96' : 'lg:pr-80') : ''}`}>
                    <div className={`absolute inset-0 z-0 bg-[size:40px_40px] pointer-events-none ${isLightMode ? 'bg-[linear-gradient(rgba(8,145,178,0.12)_1px,transparent_1px),linear-gradient(90deg,rgba(8,145,178,0.12)_1px,transparent_1px)] opacity-70' : 'bg-[linear-gradient(rgba(6,182,212,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(6,182,212,0.05)_1px,transparent_1px)] opacity-50'}`}></div>
                    {selectedMethod === Method.GRAPHING && system ? (
                        <div className={`w-full h-full relative z-10 flex flex-col ${isLightMode ? 'bg-slate-100' : 'bg-slate-950'}`}>
                            <GraphView
                                system={system}
                                isLightMode={isLightMode}
                                resetSignal={graphResetSignal}
                                selectedEquationId={selectedEquationId}
                                inlineSubTargetEqId={inlineSub?.targetEqId ?? null}
                                postSubTargetEqId={postSubReview?.targetEqId ?? null}
                                onSelectEquation={(eqId) => setSelectedEquationId(eqId)}
                                onSubstituteX={handleGraphSubstituteX}
                                onRestoreEquation={handleGraphRestoreEquation}
                                onClearPostSub={(eqId) => {
                                    setPostSubReview(prev => (prev && prev.targetEqId === eqId ? null : prev));
                                }}
                                renderEquationRow={(eqId) => (
                                    <EquationRow
                                        eq={eqId === 1 ? system.eq1 : system.eq2}
                                        compact={true}
                                    />
                                )}
                                onComplete={handleValidation}
                                onNewProblem={() => {
                                    setClearDrawingSignal(n => n + 1);
                                    handleNewProblem();
                                }}
                            />
                        </div>
                    ) : (
                        <div className={`relative z-10 w-full h-full overflow-y-auto overflow-x-hidden flex flex-col items-center px-4 sm:px-6 md:px-10 ${isProblemSolved ? 'pt-4 pb-24' : 'py-4'}`}>
                            {system ? (
                                <div className={`relative my-auto w-full flex flex-col items-center justify-center transition-all duration-500 ${combinedEquation ? 'gap-2.5 md:gap-3' : 'gap-4 md:gap-6'}`}>
                                    <EquationRow
                                        eq={system.eq1}
                                        isSolvedResult={eq1IsSolvedResult}
                                        isLocked={
                                            (isProblemSolved && !eq1IsSolvedResult) ||
                                            isEqLockedForIsolation(1) ||
                                            (!!combinedEquation && (selectedMethod === Method.EQUALIZATION ? equalizationStep !== 'SOLVING_FINAL' && equalizationStep !== 'CHOOSING_SUBSTITUTION' : eliminationStep !== 'SOLVING_FINAL' && eliminationStep !== 'CHOOSING_SUBSTITUTION'))
                                        }
                                        isChoiceTarget={!inlineSub && ((selectedMethod === Method.EQUALIZATION && equalizationStep === 'CHOOSING_SUBSTITUTION') || (selectedMethod === Method.ELIMINATION && eliminationStep === 'CHOOSING_SUBSTITUTION'))}
                                    />
                                    <EquationRow
                                        eq={system.eq2}
                                        isSolvedResult={eq2IsSolvedResult}
                                        isLocked={
                                            (isProblemSolved && !eq2IsSolvedResult) ||
                                            isEqLockedForIsolation(2) ||
                                            (!!combinedEquation && (selectedMethod === Method.EQUALIZATION ? equalizationStep !== 'SOLVING_FINAL' && equalizationStep !== 'CHOOSING_SUBSTITUTION' : eliminationStep !== 'SOLVING_FINAL' && eliminationStep !== 'CHOOSING_SUBSTITUTION'))
                                        }
                                        isChoiceTarget={!inlineSub && ((selectedMethod === Method.EQUALIZATION && equalizationStep === 'CHOOSING_SUBSTITUTION') || (selectedMethod === Method.ELIMINATION && eliminationStep === 'CHOOSING_SUBSTITUTION'))}
                                    />

                                    {canEqualize && ( <div className="fixed md:absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 animate-bounce"> <button onClick={handleEqualize} className="flex items-center gap-2 bg-pink-600 hover:bg-pink-500 text-white font-black text-xl px-8 py-4 rounded-full border-4 border-pink-400 shadow-2xl"> <ArrowRightLeft className="w-8 h-8" /> IGUALAR </button> </div> )}
                                    {canEliminate && ( <div className="fixed md:absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 animate-bounce"> <button onClick={handleEliminationExecution} className="flex items-center gap-2 bg-green-600 hover:bg-green-500 text-white font-black text-xl px-8 py-4 rounded-full border-4 border-green-400 shadow-2xl"> <Trash2 className="w-8 h-8" /> ELIMINAR </button> </div> )}
                                    
                                    {combinedEquation && (
                                        <>
                                            <div className="flex justify-center items-center py-0.5"> <div className="h-px w-20 bg-pink-500/50"></div> <div className={`px-3 py-1 rounded-full text-xs font-bold border ${isLightMode ? 'bg-pink-100 text-pink-700 border-pink-400/50' : 'bg-pink-900/40 text-pink-300 border-pink-500/30'}`}> COMBINADA </div> <div className="h-px w-20 bg-pink-500/50"></div> </div>
                                            <div className={`w-full flex justify-center animate-in slide-in-from-bottom-10 fade-in duration-500 ${(selectedMethod === Method.EQUALIZATION ? equalizationStep : eliminationStep) === 'SOLVING_FINAL' && !eq3IsSolvedResult ? 'opacity-80 scale-95' : ''}`}>
                                                <EquationRow
                                                    eq={combinedEquation}
                                                    isSolvedResult={eq3IsSolvedResult}
                                                    isLocked={(selectedMethod === Method.EQUALIZATION ? equalizationStep : eliminationStep) === 'SOLVING_FINAL'}
                                                />
                                            </div>
                                        </>
                                    )}
                                </div>
                            ) : ( <div className={`text-center font-mono animate-pulse ${isLightMode ? 'text-cyan-700' : 'text-cyan-500'}`}>CARGANDO...</div> )}
                        </div>
                    )}
                </div>

                {isGuideOpen && (
                    <div className={`absolute right-0 top-0 bottom-0 z-40 ${isFullscreen ? 'w-72 md:w-80 xl:w-96' : 'w-72 md:w-80'} backdrop-blur-xl border-l flex flex-col shadow-2xl animate-in slide-in-from-right duration-300 transition-all ${isLightMode ? 'bg-white/95 border-slate-300' : 'bg-slate-900/95 border-cyan-500/30'}`}>
                        <div className={`${isFullscreen ? 'p-5' : 'p-4'} border-b flex justify-between items-center ${isLightMode ? 'border-slate-200 bg-slate-50' : 'border-cyan-500/20 bg-slate-900/50'}`}>
                            <div className="flex items-center gap-2.5"> <HelpCircle className={`${isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} ${isLightMode ? 'text-cyan-600' : 'text-cyan-400'}`} /> <h2 className={`${isFullscreen ? 'text-base md:text-lg' : 'text-sm md:text-base'} font-extrabold uppercase tracking-widest ${isLightMode ? 'text-cyan-700' : 'text-cyan-400'}`}>Guía</h2> </div>
                            <button onClick={() => setIsGuideOpen(false)} className={`p-1 ${isLightMode ? 'text-slate-500 hover:text-slate-900' : 'text-slate-400 hover:text-white'}`} aria-label="Cerrar guía"> <X className={isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} /> </button>
                        </div>
                        <div className={`flex-1 ${isFullscreen ? 'p-6' : 'p-5'} overflow-y-auto flex flex-col justify-between gap-6`}>
                            <div className="relative pl-1">
                                <div className="absolute -left-4 top-0 bottom-0 w-1.5 bg-cyan-500 rounded-r"></div>
                                <div className="flex items-center gap-3 mb-3">
                                    {StepIcon && <StepIcon className={`${isFullscreen ? 'w-8 h-8' : 'w-6 h-6'} shrink-0 ${stepColor}`} />}
                                    <h2 className={`${isFullscreen ? 'text-2xl md:text-3xl' : 'text-lg md:text-xl'} font-black uppercase leading-tight ${stepColor || (isLightMode ? 'text-slate-900' : 'text-white')}`}> {stepInfo.title} </h2>
                                </div>
                                <p className={`${isFullscreen ? 'text-lg md:text-xl' : 'text-sm md:text-base'} leading-relaxed ${isLightMode ? 'text-slate-700' : 'text-slate-200'}`}> {stepInfo.instruction} </p>
                            </div>
                            <button
                                onClick={() => { setClearDrawingSignal(n => n + 1); handleNewProblem(); }}
                                className={`w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-xl shadow-lg transition-all hover:scale-[1.02] ${isFullscreen ? 'py-4 px-5 text-lg' : 'py-3 px-4 text-sm md:text-base'}`}
                            >
                                <RefreshCw className={`${isFullscreen ? 'w-6 h-6' : 'w-5 h-5'} ${isLoading ? 'animate-spin' : ''}`} />
                                <span>NUEVO EJERCICIO</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {inlineSub && inlineSub.sourceEqId !== 0 && (
                <SubstitutionFlightOverlay
                    state={inlineSub}
                    isLightMode={isLightMode}
                    getSourceElement={() => sideRefs.current[`${inlineSub.sourceEqId}-${inlineSub.sourceSide}`] || null}
                    getTargetSlotElement={() => subSlotRef.current}
                    onFlightComplete={handleFlightComplete}
                />
            )}

            {isProblemSolved && selectedMethod !== Method.GRAPHING && (
                <div className="absolute bottom-6 right-6 z-[60] animate-bounce">
                    <button onClick={handleValidation} className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-white font-black text-xl px-8 py-4 rounded-full border-4 border-white">
                        <CheckCircle2 className="w-8 h-8" />
                        <span>VALIDAR</span>
                    </button>
                </div>
            )}

            {isEditorOpen && (
                <div className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className={`border rounded-2xl w-full max-w-lg p-6 shadow-2xl ${isLightMode ? 'bg-white border-cyan-600/40 text-slate-900' : 'bg-slate-900 border-cyan-500/50 text-white'}`}>
                        <div className="flex justify-between items-center mb-6"> <div className="flex items-center gap-2"> <Pencil className={`w-6 h-6 ${isLightMode ? 'text-cyan-600' : 'text-cyan-400'}`} /> <h2 className="text-xl font-bold uppercase tracking-wider">Crear Sistema</h2> </div> <button onClick={() => setIsEditorOpen(false)} className={isLightMode ? 'text-slate-500 hover:text-slate-900' : 'text-slate-500 hover:text-white'}> <X className="w-6 h-6" /> </button> </div>
                        <div className="space-y-6">
                            <div className={`p-4 rounded-xl flex flex-col gap-2 ${isLightMode ? 'bg-slate-100' : 'bg-slate-800/50'}`}> <label className={`text-xs font-bold uppercase ${isLightMode ? 'text-cyan-700' : 'text-cyan-400'}`}>Ecuación 1</label> <div className="flex items-center gap-2 text-xl font-mono"> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="a" value={customValues.eq1a} onChange={e => setCustomValues({...customValues, eq1a: e.target.value})} /> <span>x +</span> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="b" value={customValues.eq1b} onChange={e => setCustomValues({...customValues, eq1b: e.target.value})} /> <span>y =</span> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="c" value={customValues.eq1c} onChange={e => setCustomValues({...customValues, eq1c: e.target.value})} /> </div> </div>
                            <div className={`p-4 rounded-xl flex flex-col gap-2 ${isLightMode ? 'bg-slate-100' : 'bg-slate-800/50'}`}> <label className={`text-xs font-bold uppercase ${isLightMode ? 'text-pink-700' : 'text-pink-400'}`}>Ecuación 2</label> <div className="flex items-center gap-2 text-xl font-mono"> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="a" value={customValues.eq2a} onChange={e => setCustomValues({...customValues, eq2a: e.target.value})} /> <span>x +</span> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="b" value={customValues.eq2b} onChange={e => setCustomValues({...customValues, eq2b: e.target.value})} /> <span>y =</span> <input type="number" className={`w-16 border rounded p-2 text-center ${isLightMode ? 'bg-white border-slate-300' : 'bg-black/40 border-slate-600'}`} placeholder="c" value={customValues.eq2c} onChange={e => setCustomValues({...customValues, eq2c: e.target.value})} /> </div> </div>
                        </div>
                        <div className="mt-8 flex justify-end"> <button onClick={handleCustomSystem} className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold py-3 px-6 rounded-lg"> Crear </button> </div>
                    </div>
                </div>
            )}

            {isMobileChatOpen && (
                <div className="fixed inset-0 z-[100] bg-black/80 flex justify-end">
                    <div className="w-80 bg-slate-900 h-full flex flex-col border-l border-slate-700">
                        <div className="p-4 border-b border-slate-700 flex justify-between items-center"> <h2 className="font-bold text-cyan-400">Tutor IA</h2> <button onClick={() => setIsMobileChatOpen(false)}><X className="w-5 h-5" /></button> </div>
                        <div className="flex-1 overflow-y-auto p-4 space-y-3"> {chatHistory.map((m, i) => ( <div key={i} className={`p-2 rounded text-sm ${m.role === 'user' ? 'bg-cyan-900' : 'bg-slate-800'}`}> {m.text} </div> ))} </div>
                        <div className="p-2 border-t border-slate-700 flex gap-2"> <input value={userQuery} onChange={e => setUserQuery(e.target.value)} className="flex-1 bg-slate-800 rounded px-2 text-sm" placeholder="Pregunta..." /> <button onClick={handleSendMessage} className="bg-cyan-600 p-2 rounded"><Send className="w-4 h-4" /></button> </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default App;
