import { GenAISystem, Method, EquationState, Term } from "../types";

// --- BUFFER SYSTEM ---
const BUFFER_SIZE = 3;
let problemBuffer: Array<{ eq1: EquationState; eq2: EquationState }> = [];
let isRefilling = false;

// Helper to convert GenAI simple format to our flexible Term format
const convertToState = (genSys: GenAISystem): { eq1: EquationState; eq2: EquationState } => {
    const createTerms = (a: number, b: number, c: number): { lhs: Term[]; rhs: Term[] } => {
        const lhs: Term[] = [];
        // Only add terms if coefficient is not 0
        if (a !== 0) lhs.push({ id: Math.random().toString(36).substr(2, 9), type: 'x', value: a });
        if (b !== 0) lhs.push({ id: Math.random().toString(36).substr(2, 9), type: 'y', value: b });

        const rhs: Term[] = c !== 0
            ? [{ id: Math.random().toString(36).substr(2, 9), type: 'c', value: c }]
            : [];
        return { lhs, rhs };
    };

    const eq1State = createTerms(genSys.eq1.a, genSys.eq1.b, genSys.eq1.c);
    const eq2State = createTerms(genSys.eq2.a, genSys.eq2.b, genSys.eq2.c);

    return {
        eq1: { id: 1, ...eq1State },
        eq2: { id: 2, ...eq2State }
    };
};

// Helper for local generation
const randomInt = (min: number, max: number) => {
    const val = Math.floor(Math.random() * (max - min + 1)) + min;
    return val === 0 ? 1 : val;
};

// Generador Local (Rápido y Robusto para Sustitución)
const generateLocalProblem = (): { eq1: EquationState; eq2: EquationState } => {
    // 1. Definir solución entera
    const x = randomInt(-8, 8);
    const y = randomInt(-8, 8);

    // LOGICA: Estrategia de Múltiplos
    // Garantizamos que se pueda dividir para simplificar sin decimales inmediatos
    const createDivisibleEquation = (id: number) => {
        const divisor = randomInt(2, 5);
        const multiple = randomInt(1, 3) * (Math.random() > 0.5 ? 1 : -1);
        const isXBase = Math.random() > 0.5;

        const a = isXBase ? divisor : (divisor * multiple);
        const b = isXBase ? (divisor * multiple) : divisor;
        const c = a * x + b * y;

        return { a, b, c, id };
    };

    let eq1 = createDivisibleEquation(1);
    let eq2 = createDivisibleEquation(2);

    // Evitar ecuaciones paralelas (al invertir el signo de b2 con a1,b1,a2,b2 != 0,
    // el determinante pasa a ser -2*a1*b2 != 0 y garantiza solución entera única)
    if (eq1.a * eq2.b === eq1.b * eq2.a) {
        eq2.b = -eq2.b;
        eq2.c = eq2.a * x + eq2.b * y;
    }

    const genSys = { eq1, eq2 };
    return convertToState(genSys);
};

// Generador IA (Más lento, mejor variedad) vía servidor
const generateAIProblem = async (): Promise<{ eq1: EquationState; eq2: EquationState } | null> => {
    try {
        const response = await fetch("/api/gemini/problem", {
            method: "POST",
            headers: { "Content-Type": "application/json" }
        });

        if (!response.ok) {
            console.warn("Server Gemini generation failed, fallback to local");
            return null;
        }

        const data = (await response.json()) as GenAISystem;
        return convertToState(data);
    } catch (e) {
        console.warn("Gemini generation failed, fallback to local");
    }
    return null;
};

// --- BACKGROUND LOADER ---
const refillBuffer = async () => {
    if (isRefilling) return;
    isRefilling = true;

    while (problemBuffer.length < BUFFER_SIZE) {
        // Intentamos usar IA para variedad, pero si tarda mucho o falla, usamos local
        // Para velocidad, alternamos: 1 Local, 1 IA
        const useAI = Math.random() > 0.3; // 70% chance AI

        let newProblem;
        if (useAI) {
            newProblem = await generateAIProblem();
        }

        // Fallback si falla IA o decidimos usar local
        if (!newProblem) {
            newProblem = generateLocalProblem();
        }

        problemBuffer.push(newProblem);
    }
    isRefilling = false;
};

// --- PUBLIC API ---

// Inicializar cola al arrancar la app
export const initProblemSystem = () => {
    // Llenamos inmediatamente con 1 local para que arranque ya
    if (problemBuffer.length === 0) {
        problemBuffer.push(generateLocalProblem());
    }
    // Disparamos la carga asíncrona del resto
    refillBuffer();
};

export const getNextProblem = async (): Promise<{ eq1: EquationState; eq2: EquationState }> => {
    // Si la cola tiene problemas, devolvemos el primero inmediatamente
    if (problemBuffer.length > 0) {
        const problem = problemBuffer.shift();
        // Disparamos recarga en background sin esperar (fire and forget)
        refillBuffer();
        return problem!;
    }

    // Si la cola está vacía (raro), generamos localmente al instante
    const immediate = generateLocalProblem();
    refillBuffer();
    return immediate;
};

export const getTutorHelp = async (method: Method, query: string): Promise<string> => {
    try {
        const response = await fetch("/api/gemini/tutor", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ method, query })
        });

        const data = (await response.json().catch(() => null)) as { text?: string; error?: string } | null;

        if (!response.ok) {
            console.warn("Tutor request failed:", data?.error || response.statusText);
            return "Busca el número que divide a toda la ecuación para simplificarla.";
        }

        return data?.text || "Intenta mover las fichas para aislar una variable.";
    } catch (e) {
        return "Busca el número que divide a toda la ecuación para simplificarla.";
    }
};