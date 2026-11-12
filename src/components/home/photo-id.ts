// Pure helpers shared by the homepage scenes: no React, no styles.
import { isMediaId, type MediaId } from '@/content/media';

/**
 * A catalogue id from src/content/scenes.ts as a typed photograph id. The scene data names
 * photographs as plain strings; one that is not in the manifest is a mistake in the data and stops
 * the page rather than showing a broken picture.
 */
export function scenePhotoId(id: string): MediaId {
  if (!isMediaId(id)) {
    throw new Error(`The homepage scenes name a photograph that is not in the manifest: "${id}".`);
  }
  return id;
}
