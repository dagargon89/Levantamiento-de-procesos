import fs from 'node:fs';
import path from 'node:path';

// Loads variables from the project's .env (e.g. ANTHROPIC_API_KEY) before any other
// module reads process.env. Variables already set in the environment take precedence.
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
