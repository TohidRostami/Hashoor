/**
 * Proof-of-work SOLVER — runs in the visitor's browser (and is re-used by
 * the tests). Pure JavaScript, no Node or DOM dependencies.
 *
 * Why not crypto.subtle? It is async per call and 5–10x slower for the
 * millions of tiny hashes a solver needs. This is a plain SHA-256 whose
 * output is checked against Node's crypto in the test-suite.
 *
 * The scheme (hashcash-style): the server signs a random challenge string;
 * the client must find an integer `counter` such that
 *     SHA-256(challenge + ":" + counter)
 * starts with `bits` zero bits. Verification (lib/security/pow.ts) costs
 * the server one hash; solving costs the client ~2^bits hashes.
 */

const K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const H_INIT = Uint32Array.from([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
]);

const W = new Uint32Array(64);

function ror(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** One 64-byte block of the SHA-256 compression function. */
function compress(H: Uint32Array, buf: Uint8Array, offset: number): void {
  for (let i = 0; i < 16; i++) {
    const j = offset + i * 4;
    W[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3];
  }
  for (let i = 16; i < 64; i++) {
    const w15 = W[i - 15];
    const w2 = W[i - 2];
    const s0 = ror(w15, 7) ^ ror(w15, 18) ^ (w15 >>> 3);
    const s1 = ror(w2, 17) ^ ror(w2, 19) ^ (w2 >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
  let a = H[0] | 0,
    b = H[1] | 0,
    c = H[2] | 0,
    d = H[3] | 0,
    e = H[4] | 0,
    f = H[5] | 0,
    g = H[6] | 0,
    h = H[7] | 0;
  for (let i = 0; i < 64; i++) {
    const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
    const ch = (e & f) ^ (~e & g);
    const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
    const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  H[0] = (H[0] + a) | 0;
  H[1] = (H[1] + b) | 0;
  H[2] = (H[2] + c) | 0;
  H[3] = (H[3] + d) | 0;
  H[4] = (H[4] + e) | 0;
  H[5] = (H[5] + f) | 0;
  H[6] = (H[6] + g) | 0;
  H[7] = (H[7] + h) | 0;
}

function writePadding(buf: Uint8Array, messageLength: number): void {
  buf[messageLength] = 0x80;
  const bitLength = messageLength * 8;
  const end = buf.length;
  // High 32 bits of the 64-bit length (messages here are tiny, but be correct).
  const hi = Math.floor(bitLength / 0x100000000);
  const lo = bitLength >>> 0;
  buf[end - 8] = (hi >>> 24) & 0xff;
  buf[end - 7] = (hi >>> 16) & 0xff;
  buf[end - 6] = (hi >>> 8) & 0xff;
  buf[end - 5] = hi & 0xff;
  buf[end - 4] = (lo >>> 24) & 0xff;
  buf[end - 3] = (lo >>> 16) & 0xff;
  buf[end - 2] = (lo >>> 8) & 0xff;
  buf[end - 1] = lo & 0xff;
}

/** One-shot SHA-256 of arbitrary bytes. */
export function sha256(data: Uint8Array): Uint8Array {
  const paddedLength = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLength);
  buf.set(data);
  writePadding(buf, data.length);
  const H = Uint32Array.from(H_INIT);
  for (let off = 0; off < paddedLength; off += 64) compress(H, buf, off);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = (H[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff;
    out[i * 4 + 3] = H[i] & 0xff;
  }
  return out;
}

/** Number of leading zero BITS in a byte array. */
export function leadingZeroBits(bytes: ArrayLike<number>): number {
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte === 0) {
      bits += 8;
      continue;
    }
    bits += Math.clz32(byte) - 24;
    break;
  }
  return bits;
}

const encoder = new TextEncoder();
export const MAX_POW_BITS = 28;
const MAX_COUNTER = 0xffffffff;

/** Same predicate the server evaluates, for a single counter. */
export function checkPow(challenge: string, counter: number, bits: number): boolean {
  const digest = sha256(encoder.encode(`${challenge}:${counter}`));
  return leadingZeroBits(digest) >= bits;
}

export type PowSolveOptions = {
  signal?: AbortSignal;
  /** Iterations between yields to the event loop (keeps the UI responsive). */
  yieldEvery?: number;
};

/**
 * Find a counter whose hash has `bits` leading zero bits. Yields to the
 * event loop periodically so the page never freezes.
 */
export async function solvePow(
  challenge: string,
  bits: number,
  options: PowSolveOptions = {},
): Promise<number> {
  if (!Number.isInteger(bits) || bits < 0 || bits > MAX_POW_BITS) {
    throw new Error("Invalid proof-of-work difficulty");
  }
  const yieldEvery = options.yieldEvery ?? 20000;
  const prefix = encoder.encode(`${challenge}:`);

  // Every full 64-byte block that lies entirely inside the constant prefix
  // is hashed once up-front (the "midstate"); each attempt then only
  // compresses the remaining block(s).
  const constantBlocks = Math.floor(prefix.length / 64);
  const midstate = Uint32Array.from(H_INIT);
  for (let i = 0; i < constantBlocks; i++) compress(midstate, prefix, i * 64);
  const H = new Uint32Array(8);

  let digits = 0;
  let buf = new Uint8Array(0);
  let messageLength = 0;
  const zeroWords = Math.floor(bits / 32);
  const remainderBits = bits % 32;

  for (let counter = 0; counter <= MAX_COUNTER; counter++) {
    const text = String(counter);
    if (text.length !== digits) {
      // Digit count changed → re-layout the padded message.
      digits = text.length;
      messageLength = prefix.length + digits;
      buf = new Uint8Array(Math.ceil((messageLength + 9) / 64) * 64);
      buf.set(prefix);
      writePadding(buf, messageLength);
    }
    for (let i = 0; i < digits; i++) buf[prefix.length + i] = text.charCodeAt(i);

    H.set(midstate);
    for (let off = constantBlocks * 64; off < buf.length; off += 64) {
      compress(H, buf, off);
    }

    let ok = true;
    for (let i = 0; i < zeroWords; i++) {
      if (H[i] !== 0) {
        ok = false;
        break;
      }
    }
    if (ok && remainderBits > 0 && H[zeroWords] >>> (32 - remainderBits) !== 0) {
      ok = false;
    }
    if (ok) return counter;

    if (counter % yieldEvery === yieldEvery - 1) {
      if (options.signal?.aborted) throw new Error("aborted");
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  throw new Error("Proof-of-work search space exhausted");
}
