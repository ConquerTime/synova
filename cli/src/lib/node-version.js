export const MIN_NODE_MAJOR = 24;

export function checkNodeVersion(version = process.versions.node) {
  const major = Number.parseInt(String(version).split('.')[0], 10);
  const ok = Number.isFinite(major) && major >= MIN_NODE_MAJOR;
  return {
    ok,
    version,
    major,
    message: ok
      ? `Node ${version}`
      : `Synova 需要 Node.js >= ${MIN_NODE_MAJOR}，当前为 ${version}。请升级 Node.js 后重试。`,
  };
}