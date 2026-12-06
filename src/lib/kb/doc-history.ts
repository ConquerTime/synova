export function pushDocHistory(
  stack: readonly string[],
  currentDocId: string | null,
  nextDocId: string
): string[] {
  if (!currentDocId || currentDocId === nextDocId) {
    return stack.slice();
  }
  return [...stack, currentDocId];
}

export function popDocHistory(stack: readonly string[]): {
  stack: string[];
  previous: string | null;
} {
  if (stack.length === 0) {
    return { stack: [], previous: null };
  }
  return {
    stack: stack.slice(0, -1),
    previous: stack[stack.length - 1],
  };
}

export function resetDocHistory(): string[] {
  return [];
}