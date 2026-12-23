import argon2 from 'argon2';

// Argon2id per OWASP minimums (KB Part 3): m=19 MiB, t=2, p=1.
const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string): Promise<string> => argon2.hash(password, options);

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

// Precomputed hash verified against when the email does not exist, so login
// timing does not reveal whether an account exists.
export const DUMMY_HASH_PROMISE = hashPassword('dummy-password-for-timing-equalization');
