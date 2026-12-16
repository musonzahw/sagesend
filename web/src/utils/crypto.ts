function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function generateSaltBase64(): string {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

export async function deriveAesGcmKey(passphrase: string, saltBase64: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltBase64),
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a plain file chunk into a self-framed AES-256-GCM block:
 * [4-byte uint32 BE cipherLength][12-byte IV][ciphertext + auth tag]
 */
export async function encryptChunkFrame(plainBytes: ArrayBuffer, key: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);

  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBytes
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const framed = new Uint8Array(new ArrayBuffer(4 + 12 + cipherBytes.length));
  const view = new DataView(framed.buffer);
  view.setUint32(0, cipherBytes.length, false);
  framed.set(iv, 4);
  framed.set(cipherBytes, 16);
  return framed;
}

/**
 * Decrypts a self-framed AES-256-GCM stream back into a plaintext Blob locally in the browser.
 */
export async function decryptFramedStream(
  encryptedBuffer: ArrayBuffer,
  passphrase: string,
  saltBase64: string,
  mimeType = 'application/octet-stream'
): Promise<Blob> {
  const key = await deriveAesGcmKey(passphrase, saltBase64);
  const bytes = new Uint8Array(encryptedBuffer);
  const view = new DataView(encryptedBuffer);
  const plainParts: ArrayBuffer[] = [];

  let offset = 0;
  while (offset + 16 <= bytes.length) {
    const cipherLen = view.getUint32(offset, false);
    const iv = bytes.slice(offset + 4, offset + 16);
    const cipherEnd = offset + 16 + cipherLen;
    if (cipherEnd > bytes.length) {
      throw new Error('Encrypted stream truncated or corrupted.');
    }
    const cipherSlice = bytes.slice(offset + 16, cipherEnd);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherSlice
    );
    plainParts.push(plain);
    offset = cipherEnd;
  }

  if (plainParts.length === 0) {
    throw new Error('No encrypted frames found.');
  }

  return new Blob(plainParts, { type: mimeType });
}
