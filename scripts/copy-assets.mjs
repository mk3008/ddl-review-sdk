import { copyFile, readFile, writeFile } from 'node:fs/promises';

const file = path => new URL('../' + path, import.meta.url);
await copyFile(file('src/index.d.ts'), file('dist-sdk/index.d.ts'));

const packages = ['rawsql-ts', '@dagrejs/dagre', '@dagrejs/graphlib', 'lucide-static'];
const licenses = await Promise.all(packages.map(async name =>
  name + '\n\n' + await readFile(file('node_modules/' + name + '/LICENSE'), 'utf8'),
));
licenses.unshift('DDL Review SDK\n\n' + await readFile(file('LICENSE'), 'utf8'));
licenses.push('GitHub mark from Primer Octicons\n\n' + await readFile(file('licenses/primer-octicons.txt'), 'utf8'));
await writeFile(file('dist-sdk/THIRD-PARTY-NOTICES.txt'), licenses.join('\n\n'));

if (process.argv.includes('--pages')) {
  await copyFile(file('LICENSE'), file('dist/LICENSE'));
  await copyFile(file('dist-sdk/THIRD-PARTY-NOTICES.txt'), file('dist/THIRD-PARTY-NOTICES.txt'));
}
