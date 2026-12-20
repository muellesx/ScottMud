// Startup errors, kept where they can be read (window.__startupErrors) — an uncaught one stops the rest of startup,
// and the app's console isn't shown anywhere. Imported first, so it is listening before anything else runs.
const errs: string[] = [];
(window as unknown as { __startupErrors: string[] }).__startupErrors = errs;
window.addEventListener('error', e => { errs.push(`${e.message}\n${(e.error as Error | undefined)?.stack ?? `${e.filename}:${e.lineno}`}`); });
window.addEventListener('unhandledrejection', e => { const r = e.reason as Error | undefined; errs.push(`(promise) ${r?.message ?? String(e.reason)}\n${r?.stack ?? ''}`); });
export {};
