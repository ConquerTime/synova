export function createUi({ stdout = process.stdout, stderr = process.stderr } = {}) {
  const write = (message) => stdout.write(`${message}\n`);
  return {
    print: write,
    info(message) {
      write(`[info] ${message}`);
    },
    ok(message) {
      write(`[ok] ${message}`);
    },
    warn(message) {
      stderr.write(`[warn] ${message}\n`);
    },
    error(message) {
      stderr.write(`[error] ${message}\n`);
    },
    blank() {
      write('');
    },
  };
}

export const ui = createUi();