import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.js';
import { ApiError } from './errors.js';

/**
 * AES-256-GCM encryption for merchant payment-gateway secrets at rest.
 * Envelope format: `v1:<iv b64>:<authTag b64>:<ciphertext b64>` — the
 * version prefix allows future key rotation / algorithm migration.
 * The master key comes from PAYMENT_ENCRYPTION_KEY (base64, 32 bytes,
 * validated at boot). Plaintext secrets are never logged or returned.
 */
function masterKey(): Buffer {
  if (!config.PAYMENT_ENCRYPTION_KEY) {
    throw new ApiError(
      503,
      'PAYMENTS_NOT_CONFIGURED',
      'Online payments are not configured on this platform (missing encryption key).',
    );
  }
  return Buffer.from(config.PAYMENT_ENCRYPTION_KEY, 'base64');
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decryptSecret(envelope: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new ApiError(500, 'INTERNAL_ERROR', 'Stored payment credential is unreadable.');
  }
  const [, ivB64, tagB64, dataB64] = parts as [string, string, string, string];
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** Masked display for key ids: never reveal more than the last 4 chars. */
export function maskKeyId(keyId: string): string {
  return keyId.length <= 4 ? '••••' : `••••${keyId.slice(-4)}`;
}
