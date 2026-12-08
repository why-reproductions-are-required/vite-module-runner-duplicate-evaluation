const state = globalThis as typeof globalThis & { evaluations?: number };
state.evaluations = (state.evaluations ?? 0) + 1;

export class Service {}
