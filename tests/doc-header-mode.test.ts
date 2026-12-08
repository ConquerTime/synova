import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDocHeaderMode } from '../src/lib/kb/doc-header-mode';

test('resolveDocHeaderMode 严格互斥：plan > route > standalone > none', () => {
  assert.equal(
    resolveDocHeaderMode({
      hasActivePlan: true,
      hasActiveRoute: true,
      isStandaloneEligible: true,
    }),
    'plan'
  );
  assert.equal(
    resolveDocHeaderMode({
      hasActivePlan: false,
      hasActiveRoute: true,
      isStandaloneEligible: true,
    }),
    'route'
  );
  assert.equal(
    resolveDocHeaderMode({
      hasActivePlan: false,
      hasActiveRoute: false,
      isStandaloneEligible: true,
    }),
    'standalone'
  );
  assert.equal(
    resolveDocHeaderMode({
      hasActivePlan: false,
      hasActiveRoute: false,
      isStandaloneEligible: false,
    }),
    'none'
  );
});

test('resolveDocHeaderMode 对旧数据/缺失字段 undefined 降级为 none', () => {
  assert.equal(resolveDocHeaderMode({} as any), 'none');
  assert.equal(resolveDocHeaderMode({ hasActivePlan: undefined, hasActiveRoute: null } as any), 'none');
});