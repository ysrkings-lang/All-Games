// Teen Patti is switched OFF on the live site until the owner is ready: build with VITE_TEEN_PATTI=on to show it (local work: .env.development.local).
export const TEEN_PATTI_OPEN = import.meta.env['VITE_TEEN_PATTI'] === 'on';
