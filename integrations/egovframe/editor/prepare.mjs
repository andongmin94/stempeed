// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const [upstream, output, ...extra] = process.argv.slice(2);
if (!upstream || !output || extra.length) {
  throw new Error('Usage: node integrations/egovframe/editor/prepare.mjs <pinned-checkout> <new-build-directory>');
}
const editor = fileURLToPath(new URL('.', import.meta.url));
const pin = JSON.parse(readFileSync(new URL('../upstream.json', import.meta.url), 'utf8'));
const source = realpathSync(upstream);
const resolved = resolve(output);
const destination = join(realpathSync(dirname(resolved)), basename(resolved));
const target = relative(source, destination);
if (!target || !(isAbsolute(target) || target === '..' || target.startsWith('..' + sep))) {
  throw new Error('The new build directory must be outside the pinned checkout');
}
const revision = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (revision !== pin.commit) throw new Error('The checkout must be at the reviewed upstream revision');

mkdirSync(destination);
const archive = join(destination, 'upstream.tar');
execFileSync('git', ['-C', source, 'archive', '--format=tar', '--output=' + archive, revision]);
execFileSync('tar', ['-xf', archive, '-C', destination]);
rmSync(archive);

for (const file of [
  'src/main/java/egovframework/stempeed/editor/StempeedArticleEditor.java',
  'src/main/java/egovframework/stempeed/editor/StempeedArticleStore.java',
  'src/main/java/egovframework/stempeed/editor/StempeedAssignments.java',
  'src/test/java/egovframework/stempeed/editor/StempeedArticleEditorTest.java',
  'src/test/java/egovframework/stempeed/editor/StempeedAssignmentsTest.java',
]) {
  const targetFile = join(destination, file);
  mkdirSync(dirname(targetFile), { recursive: true });
  copyFileSync(join(editor, file), targetFile, constants.COPYFILE_EXCL);
}
const testResources = join(destination, 'src/test/resources');
mkdirSync(testResources, { recursive: true });
copyFileSync(join(editor, 'migration.sql'), join(testResources, 'stempeed-article-editor-migration.sql'), constants.COPYFILE_EXCL);
copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/egovframe-assignment-seed.sql', import.meta.url)),
  join(testResources, 'stempeed-assignment-seed.sql'), constants.COPYFILE_EXCL);
copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/egovframe-assignment-load-seed.sql', import.meta.url)),
  join(testResources, 'stempeed-assignment-load-seed.sql'), constants.COPYFILE_EXCL);
console.log(destination);
