const alphabet = '0123456789abcdefghijkmnpqrstuvwxyz';

/** A short random ID: 18 characters from a 34-letter alphabet, about 91 bits. */
export function newId(): string {
  let id = '';
  while (id.length < 18) {
    for (const byte of crypto.getRandomValues(new Uint8Array(24))) {
      // 238 is the largest multiple of 34 below 256, so every letter is equally likely.
      if (byte < 238 && id.length < 18) id += alphabet[byte % 34];
    }
  }
  return id;
}

/** A longer secret for invitation links. */
export function newToken(): string {
  return newId() + newId();
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
