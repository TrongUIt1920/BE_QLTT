import { expect, it } from 'vitest';
import { fileIn } from '../../src/modules/library/backup.js';
import { publisherNumber } from '../../src/modules/library/catalog.js';
import { selectRows, totals } from '../../src/modules/library/reports.js';
import { daysLate } from '../../src/modules/library/common.js';
import { csv } from '../../src/modules/library/csv.js';
import { buildApp } from '../../src/app.js';
import { testConfig } from '../helpers/config.js';
it('uses only generated backup filenames in the configured directory', () => {
  const name = 'IE103_' + 'a'.repeat(32) + '.bak';
  expect(fileIn('/backup/', name)).toBe('/backup/' + name);
  for (const input of ['../' + name, name + '/x', name + '.sql', name + '\\x'])
    expect(() => fileIn('/backup', input)).toThrow();
});
it('requires canonical publisher ids', () => {
  expect(publisherNumber('NXB001')).toBe(1);
  for (const key of ['NXB000', 'NXB1', 'NXB0001', 'NXB2147483648'])
    expect(() => publisherNumber(key)).toThrow();
});
it('filters before top N and calculates full totals including empty data', () => {
  const rows = [
    { title: 'A', borrowed: 7 },
    { title: 'Sách', borrowed: 5 },
    { title: 'Sách B', borrowed: 3 },
  ];
  expect(totals(selectRows(rows, { q: 'sach', top: 1 }), ['borrowed'])).toEqual({ borrowed: 5 });
  expect(totals(selectRows(rows, {}), ['borrowed'])).toEqual({ borrowed: 15 });
  expect(totals([], ['borrowed'])).toEqual({ borrowed: 0 });
});
it('counts only days beyond due and escapes CSV values', () => {
  expect(daysLate('2026-12-31', '2026-12-31')).toBe(0);
  expect(daysLate('2026-12-31', '2027-01-01')).toBe(1);
  expect(csv([['=1', 'a"b']])).toBe('\uFEFF"\'=1","a""b"');
});
it('exports only library contracts and restricts data operations', async () => {
  const app = await buildApp({
    config: testConfig(),
    database: { probe: async () => {}, close: async () => {} },
  });
  try {
    const paths = app.swagger().paths ?? {};
    expect(paths).not.toHaveProperty('/api/v1/tasks');
    expect(paths).not.toHaveProperty('/api/v1/users/me');
    expect(paths['/api/v1/catalog']?.get?.security).toEqual([]);
    for (const path of [
      'backups',
      'backups/restore',
      'reports/popular/export',
      'reports/circulation/export',
    ]) {
      expect(Object.values(paths['/api/v1/' + path] ?? {})[0]).toMatchObject({
        'x-roles': ['ADMIN'],
      });
    }
  } finally {
    await app.close();
  }
});
