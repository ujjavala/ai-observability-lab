import { cp, copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'dist');

await rm(output, { recursive: true, force: true });
await cp(join(root, 'dashboard', 'public'), output, { recursive: true });
await mkdir(join(output, 'docs'), { recursive: true });
await cp(join(root, 'experiments'), join(output, 'experiments'), { recursive: true });
await cp(join(root, 'results'), join(output, 'results'), { recursive: true });
await cp(join(root, 'screenshots'), join(output, 'screenshots'), { recursive: true });
await copyFile(join(root, 'docs', 'methodology.md'), join(output, 'docs', 'methodology.md'));
await copyFile(join(root, 'blog.md'), join(output, 'blog.md'));

console.log('Built static dashboard, methodology, and blog into dist/.');
