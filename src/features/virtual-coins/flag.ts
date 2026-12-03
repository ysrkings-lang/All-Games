// Chip tables are switched OFF on the live site until the owner is ready. Turn on with VITE_CHIP_TABLES=on when building (or in .env.development.local for local work).
export const CHIP_TABLES_OPEN = import.meta.env['VITE_CHIP_TABLES'] === 'on';
