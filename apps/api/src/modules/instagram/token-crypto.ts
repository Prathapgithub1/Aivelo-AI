import crypto from 'node:crypto';
import { apiEnv } from '../../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_LENGTH = 32;

function resolveEncryptionKey(explicitSecret?: string): Buffer {
  const raw =
    explicitSecret?.trim() ||
    apiEnv.TOKEN_ENCRYPTION_KEY?.trim() ||
    apiEnv.META_TOKEN_ENCRYPTION_KEY?.trim() ||
    '';
  if (raw) {
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    const base64Buf = Buffer.from(raw, 'base64');
    if (base64Buf.length === KEY_LENGTH) {
      return base64Buf;
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }

  if (apiEnv.NODE_ENV === 'production') {
    throw new Error('TOKEN_ENCRYPTION_KEY must be configured in production.');
  }

  const devFallback = apiEnv.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-token-key';
  return crypto.createHash('sha256').update(`ig-token:${devFallback}`, 'utf8').digest();
}

export function encryptOAuthToken(plaintext: string, explicitSecret?: string): string {
  const key = resolveEncryptionKey(explicitSecret);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptOAuthToken(ciphertext: string, explicitSecret?: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted token format.');
  }
  const key = resolveEncryptionKey(explicitSecret);
  const iv = Buffer.from(parts[1]!, 'base64url');
  const tag = Buffer.from(parts[2]!, 'base64url');
  const data = Buffer.from(parts[3]!, 'base64url');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
