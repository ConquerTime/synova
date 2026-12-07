import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const packagePath = fileURLToPath(new URL('../../package.json', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));

export const CLI_VERSION = pkg.version;
export const CLI_PACKAGE_NAME = pkg.name;