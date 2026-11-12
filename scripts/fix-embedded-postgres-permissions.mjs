// npm can drop the executable bit from the embedded-postgres binaries (used only for
// local development and tests). Restore it so `npm run db:start` works out of the box.
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.cwd(), 'node_modules', '@embedded-postgres');
if (existsSync(root)) {
  for (const platform of readdirSync(root)) {
    const bin = join(root, platform, 'native', 'bin');
    if (!existsSync(bin)) continue;
    for (const file of readdirSync(bin)) {
      try {
        chmodSync(join(bin, file), 0o755);
      } catch {
        // Best effort only: a read-only install simply keeps the original mode.
      }
    }
  }
}
