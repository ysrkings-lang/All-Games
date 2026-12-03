/** The PUBLIC health answer: nothing but "ok" and the build version. No counts, no names, no settings, no environment. */
export function healthPayload(version: string): { ok: true; version: string } { return { ok: true, version }; }
export const BUILD_VERSION = (): string => (typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'dev');
declare const __BUILD_TIME__: string | undefined;
