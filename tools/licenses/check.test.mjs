// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkLicenses } from './check.mjs';

const report = (license) => ({ [license]: [{ name: 'lib', versions: ['1.0.0', '2.0.0'], license }] });

test('允许已审核的双重许可并统计全部版本', () => {
  assert.equal(checkLicenses(report('Apache-2.0 OR MIT')), 2);
});

test('拒绝只允许 GPLv2、未知授权和未经审查的复合表达式', () => {
  for (const license of ['GPL-2.0-only', 'UNKNOWN', 'MIT AND LicenseRef-NC', 'MIT OR Proprietary']) {
    assert.throws(() => checkLicenses(report(license)), /lib/);
  }
});

test('空清单和不一致的分组均须阻止发布', () => {
  for (const input of [{}, { MIT: [] }, { MIT: report('UNKNOWN').UNKNOWN }, { MIT: [{}] }]) {
    assert.throws(() => checkLicenses(input));
  }
});
