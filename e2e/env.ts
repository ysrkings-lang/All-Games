// Loads .env.local into process.env for the Playwright process (never prints anything).
// Existing environment variables win, so E2E_ADMIN_USER / E2E_ADMIN_PASS can also be set in the shell.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.cwd(), '.env.local');
if (existsSync(file)) {
  try {
    process.loadEnvFile(file);
  } catch {
    /* ignore: tests report missing variables themselves */
  }
}
