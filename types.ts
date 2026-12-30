import type { ReactNode } from 'react';

export type TermType = 'x' | 'y' | 'c';

export interface Term {
    id: string;
    type: TermType;
    value: number; // Coefficient or constant value
    fraction?: { n: number, d: number }; // Stores numerator and denominator for display
    isDeleting?: boolean; // For animation purposes
    isNew?: boolean; // For highlighting new terms
}

export interface EquationState {
    id: number;
    lhs: Term[]; // Left Hand Side terms
    rhs: Term[]; // Right Hand Side terms
}

export interface SystemState {
    eq1: EquationState;
    eq2: EquationState;
}

// Keep the old types for Gemini compatibility if needed, or adapt
export interface GenAIEquation {
    a: number;
    b: number;
    c: number;
    id: number;
}

export interface GenAISystem {
    eq1: GenAIEquation;
    eq2: GenAIEquation;
}

export enum Method {
    SUBSTITUTION = 'Sustitución',
    EQUALIZATION = 'Igualación',
    ELIMINATION = 'Eliminación',
    GRAPHING = 'Gráfica'
}

export interface ChatMessage {
    role: 'user' | 'model';
    text: string;
}

export type DragSourceType = 'tray' | 'board' | 'substitution_source';

export interface GraphViewProps {
    system: SystemState;
    isLightMode?: boolean;
    resetSignal?: number;
    selectedEquationId?: number | null;
    inlineSubTargetEqId?: number | null;
    postSubTargetEqId?: number | null;
    onSelectEquation?: (eqId: 1 | 2) => void;
    onSubstituteX?: (eqId: 1 | 2, xVal: number) => void;
    onRestoreEquation?: (eqId: 1 | 2, eqSnapshot: EquationState) => void;
    onClearPostSub?: (eqId: 1 | 2) => void;
    renderEquationRow?: (eqId: 1 | 2) => ReactNode;
    onComplete?: () => void;
    onNewProblem?: () => void;
}
