const PREFIX = 'SAFE1.';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function deflate(text: string): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return new TextEncoder().encode(text);
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<string> {
  const raw = () => new TextDecoder().decode(bytes);
  if (typeof DecompressionStream === 'undefined') return raw();
  try {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  } catch {
    // Older phones may send an uncompressed code. Accept that too.
    return raw();
  }
}

export async function packSignal(description: RTCSessionDescriptionInit): Promise<string> {
  const compact = JSON.stringify({ t: description.type, s: description.sdp ?? '' });
  const packed = bytesToBase64Url(await deflate(compact));
  return `${PREFIX}${packed}`;
}

export async function unpackSignal(code: string): Promise<RTCSessionDescriptionInit> {
  const trimmed = code.trim().replace(/\s+/g, '');
  if (!trimmed.startsWith(PREFIX)) throw new Error('That code is not a duel signal.');
  const json = await inflate(base64UrlToBytes(trimmed.slice(PREFIX.length)));
  const parsed = JSON.parse(json) as { t?: string; s?: string };
  if ((parsed.t !== 'offer' && parsed.t !== 'answer') || !parsed.s) throw new Error('That code is incomplete.');
  return { type: parsed.t, sdp: parsed.s };
}
