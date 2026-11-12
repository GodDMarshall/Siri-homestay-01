// Fetches and decodes a photograph for use as a WebGL texture without holding up the main thread.

export type DecodedImage = ImageBitmap | HTMLImageElement;

function loadWithImageElement(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const abort = () => {
      image.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    image.decoding = 'async';
    image.src = url;
    image
      .decode()
      .then(() => resolve(image))
      .catch(reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

/**
 * Loads `url` (a same-origin `/media/...` file) and decodes it. Where `createImageBitmap` exists
 * the decode happens off the main thread; otherwise an `<img>` is decoded asynchronously. Rejects
 * with an `AbortError` when `signal` fires.
 */
export async function loadDecodedImage(url: string, signal: AbortSignal): Promise<DecodedImage> {
  if (typeof createImageBitmap !== 'function') return loadWithImageElement(url, signal);
  const response = await fetch(url, { signal, credentials: 'same-origin' });
  if (!response.ok) throw new Error(`Could not load ${url}: HTTP ${response.status}`);
  const blob = await response.blob();
  return createImageBitmap(blob);
}

/** Frees the pixel memory of a decoded image once it has been uploaded to the GPU. */
export function releaseDecodedImage(image: DecodedImage): void {
  if ('close' in image) image.close();
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
