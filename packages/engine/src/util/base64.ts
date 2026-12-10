/**
 * Base64 for the binary core buffers. `atob`/`btoa` exist in browsers, workers
 * and Node >= 16, so the engine stays dependency-free and DOM-free.
 */
export function decodeBase64(input: string): Uint8Array {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
