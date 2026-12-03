// Aviator is switched OFF on the live site until the owner is ready: build with VITE_AVIATOR=on to show it (local work: .env.development.local).
export const AVIATOR_OPEN = import.meta.env['VITE_AVIATOR'] === 'on';
