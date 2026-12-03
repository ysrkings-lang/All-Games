// Roulette is switched OFF on the live site until the owner is ready: build with VITE_ROULETTE=on to show it (local work: .env.development.local).
export const ROULETTE_OPEN = import.meta.env['VITE_ROULETTE'] === 'on';
