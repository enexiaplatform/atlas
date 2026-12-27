// Server adapters share the same limits even when an upstream omits or
// underreports Content-Length. Bound the decoded stream before JSON parsing.
export async function readJson(response, limit = 16384) {
  const reject = () => { throw Error('Invalid integration response'); };
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 524288) reject();
  const reader = response.body?.getReader();
  if (!reader) reject();
  try {
    if (response.status !== 200 || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || ''))
      reject();
    const length = response.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) reject();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let raw = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) reject();
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } catch {
    reject();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
