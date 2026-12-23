import { createLogger } from '@aivelo/logger';
import { isEmailAllowed, normalizeEmail, parseAllowedEmails } from '../config/allowlist.js';
import { DEFAULT_USER_TIMEZONE, initAuth } from '../config/auth.js';
import {
  connectDatabase,
  disconnectDatabase,
  getDatabase,
  getMongoClient,
} from '../config/database.js';
import { apiEnv, validateAuthStartupEnv } from '../config/env.js';

function getArg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1 || index + 1 >= process.argv.length) {
    return undefined;
  }
  return process.argv[index + 1];
}

/**
 * Controlled internal provisioning script for Aivelo Phase 1 approved users.
 * Public signup is disabled; run this operator script instead.
 *
 * Usage:
 *   PROVISION_USER_PASSWORD="<strong-password>" \
 *   pnpm --filter @aivelo/api exec tsx src/scripts/provision-user.ts --email creator@example.com --name "Creator"
 */
async function provisionUser(): Promise<void> {
  const logger = createLogger({ service: '@aivelo/api:provision' });
  validateAuthStartupEnv(apiEnv);

  const rawEmail = getArg('email') ?? process.env.PROVISION_USER_EMAIL;
  const name = (getArg('name') ?? process.env.PROVISION_USER_NAME ?? '').trim();
  const password = process.env.PROVISION_USER_PASSWORD ?? '';
  const timezone = (getArg('timezone') ?? process.env.PROVISION_USER_TIMEZONE ?? DEFAULT_USER_TIMEZONE).trim();

  if (!rawEmail || !name || !password) {
    throw new Error(
      'Missing required inputs. Provide --email, --name, and PROVISION_USER_PASSWORD environment variable.',
    );
  }

  if (password.length < 8 || password.length > 128) {
    throw new Error('PROVISION_USER_PASSWORD must be between 8 and 128 characters.');
  }

  const email = normalizeEmail(rawEmail);
  const allowedEmails = parseAllowedEmails(apiEnv.AIVELO_ALLOWED_EMAILS);
  if (!isEmailAllowed(email, allowedEmails)) {
    throw new Error(
      `Email "${email}" is not in AIVELO_ALLOWED_EMAILS. Add it to server config before provisioning.`,
    );
  }

  await connectDatabase(logger);

  try {
    const auth = initAuth({
      db: getDatabase(),
      client: getMongoClient(),
      allowedEmails,
      logger,
    });

    const ctx = await auth.$context;
    const existing = await ctx.internalAdapter.findUserByEmail(email);
    if (existing?.user) {
      logger.info({ userId: existing.user.id }, 'Approved user already exists; no changes made.');
      return;
    }

    const passwordHash = await ctx.password.hash(password);
    const createdUser = await ctx.internalAdapter.createUser(
      {
        email,
        name,
        emailVerified: true,
        defaultVoicePresetId: null,
        timezone,
      },
      { method: 'admin' },
    );

    await ctx.internalAdapter.linkAccount({
      accountId: createdUser.id,
      providerId: 'credential',
      userId: createdUser.id,
      password: passwordHash,
    });

    logger.info({ userId: createdUser.id }, 'Approved internal user provisioned successfully.');
  } finally {
    await disconnectDatabase(logger);
  }
}

provisionUser().catch((error) => {
  const message = error instanceof Error ? error.message : 'Provisioning failed.';
  console.error(message);
  process.exit(1);
});
