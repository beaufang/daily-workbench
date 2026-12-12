import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const json = (file: string) => JSON.parse(readFileSync(resolve(__dirname, '..', file), 'utf8'));

it('keeps the community plugin identity and compatibility map in sync', () => {
 const manifest = json('manifest.json');
 expect(manifest.id).toBe('daily-workbench');
 expect(manifest.name).toBe('Daily Workbench');
 expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
 expect(json('versions.json')[manifest.version]).toBe(manifest.minAppVersion);
 for (const pkg of [json('package.json'), json('package-lock.json').packages['']]) {
  expect(pkg).toMatchObject({name: manifest.id, version: manifest.version, license: 'MIT'});
 }
});
