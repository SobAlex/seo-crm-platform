const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { resolve } = require('node:path');

const seed = resolve(__dirname, '../prisma/seed.ts');
const targets = [
  {},
  { DATABASE_URL: 'postgresql://wrong_role:fake@127.0.0.1:1/stage6_fake' },
  { DATABASE_URL: 'postgresql://fixture:fake@127.0.0.1:1/seo_crm_acceptance' },
  { DATABASE_URL: 'postgresql://fixture:fake@example.invalid/stage6_fake' },
  { DATABASE_URL: 'postgresql://fixture:fake@127.0.0.1:1/stage6_fake', CRM_DEPLOYMENT: 'isolated-test', CRM_E2E_ISOLATED: '1' },
];
for (const [index, env] of targets.entries()) {
  for (const flag of ['', '--semantics-only', '--billing-only']) {
    test(`retired seed refuses target ${index + 1}, mode ${flag || 'default'}`, () => {
      const result = spawnSync(process.execPath, [seed, ...flag.split(' ').filter(Boolean)], {
        encoding: 'utf8', env, timeout: 3000,
      });
      assert.equal(result.error, undefined);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /^Демосид этапов 1–7 отключён\./);
      assert.doesNotMatch(result.stderr, /postgresql:|fake@/);
    });
  }
}
