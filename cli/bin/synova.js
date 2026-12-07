#!/usr/bin/env node
import { checkNodeVersion } from '../src/lib/node-version.js';

const node = checkNodeVersion();
if (!node.ok) {
  console.error(node.message);
  process.exit(1);
}

const { main } = await import('../src/main.js');
process.exitCode = await main(process.argv.slice(2));