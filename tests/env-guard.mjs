/*
 * Garde-fou de sécurité chargé via `node --import` AVANT tout fichier de test
 * et avant le serveur de validation (`npm run test:server`).
 * Bloque immédiatement l'exécution si l'environnement ne cible pas
 * exclusivement la base PostgreSQL locale `saiway_test`.
 * Ne journalise jamais la valeur d'une variable sensible.
 */
import { fileURLToPath } from 'node:url';
import nextEnv from '@next/env';
import webpush from 'web-push';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const EXPECTED_DB_PATH = '/saiway_test';

function fail(message) {
  console.error(`[env-guard] BLOCAGE : ${message}`);
  process.exit(1);
}

if (process.env.NODE_ENV !== 'test') {
  fail('NODE_ENV doit valoir "test". Lancez les tests via "npm test".');
}

// En mode test, @next/env charge .env.test.local > .env.test > .env (jamais .env.local).
nextEnv.loadEnvConfig(fileURLToPath(new URL('../', import.meta.url)));

// Test-only push credentials: the fixture replaces real Web Push and Expo transports.
// Keeping these values in memory prevents secrets or placeholders from being persisted.
if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
  const vapid = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
}
process.env.VAPID_SUBJECT = 'mailto:test@saiway.invalid';
process.env.NATIVE_PUSH_ENABLED = 'true';
process.env.EXPO_PUSH_ACCESS_TOKEN = 'test-token';

function parseUrl(name, value) {
  try {
    return new URL(value);
  } catch {
    fail(`${name} n'est pas une URL valide.`);
  }
}

function assertLocalTestDatabase(name) {
  const value = process.env[name];
  if (!value) fail(`${name} est absente. Elle doit être définie dans .env.test.local.`);
  const url = parseUrl(name, value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    fail(`${name} doit utiliser le protocole postgresql://.`);
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    fail(`${name} doit pointer vers PostgreSQL local (127.0.0.1). Hôte distant refusé.`);
  }
  if (url.pathname !== EXPECTED_DB_PATH) {
    fail(`${name} doit cibler exactement la base "saiway_test".`);
  }
}

assertLocalTestDatabase('DATABASE_URL');
assertLocalTestDatabase('PRISMA_DATABASE_URL');

// Neutralise les URLs de connexion héritées de .env qui pourraient servir de fallback.
for (const name of ['POSTGRES_URL', 'DIRECT_URL']) {
  const value = process.env[name];
  if (!value) continue;
  let local = false;
  try {
    local = LOCAL_HOSTS.has(new URL(value).hostname) && new URL(value).pathname === EXPECTED_DB_PATH;
  } catch {
    local = false;
  }
  if (!local) {
    delete process.env[name];
    console.warn(`[env-guard] ${name} ne cible pas saiway_test en local : variable neutralisée.`);
  }
}

const validation = process.env.VALIDATION_URL;
if (!validation) fail('VALIDATION_URL est absente. Elle doit être définie dans .env.test.local.');
const validationUrl = parseUrl('VALIDATION_URL', validation);
if (validationUrl.protocol !== 'http:' || !LOCAL_HOSTS.has(validationUrl.hostname) || validationUrl.port !== '4370') {
  fail('VALIDATION_URL doit cibler le serveur de validation local http://127.0.0.1:4370.');
}
