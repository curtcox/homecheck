/** The two files: what was learned (network.json) and what could not be sent (state.json). */
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const directory = () => process.env.HOMECHECK_DIR || join(homedir(), '.config', 'homecheck');

export async function read(name) {
  try {
    return JSON.parse(await readFile(join(directory(), name), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`${join(directory(), name)} cannot be read: ${error.message}`);
  }
}

/** Written beside and renamed, so a crash never leaves half a file. */
export async function write(name, value) {
  const path = join(directory(), name);
  await mkdir(directory(), { recursive: true, mode: 0o700 });
  await writeFile(`${path}.new`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(`${path}.new`, 0o600);
  await rename(`${path}.new`, path);
}
