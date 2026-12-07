export class CliError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'CliError';
    this.exitCode = options.exitCode ?? 1;
    this.hint = options.hint;
  }
}

export function formatCliError(err) {
  if (err instanceof CliError) {
    return err.hint ? `${err.message}\n提示：${err.hint}` : err.message;
  }
  return err instanceof Error ? err.message : String(err);
}