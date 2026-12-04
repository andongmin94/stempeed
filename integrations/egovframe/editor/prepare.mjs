// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const [upstream, output, ...extra] = process.argv.slice(2);
const fileHsql = extra.length === 1 && extra[0] === '--file-hsql';
if (!upstream || !output || (extra.length && !fileHsql)) {
  throw new Error('Usage: node integrations/egovframe/editor/prepare.mjs <pinned-checkout> <new-build-directory> [--file-hsql]');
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

const extensionFiles = [
  'src/main/java/egovframework/stempeed/editor/StempeedBoardList.java',
  'src/main/java/egovframework/stempeed/editor/StempeedCatalogVersions.java',
  'src/main/java/egovframework/stempeed/editor/StempeedArticleEditor.java',
  'src/main/java/egovframework/stempeed/editor/StempeedArticleStore.java',
  'src/main/java/egovframework/stempeed/editor/StempeedAssignments.java',
  'src/test/java/egovframework/stempeed/editor/StempeedArticleEditorTest.java',
  'src/test/java/egovframework/stempeed/editor/StempeedAssignmentsTest.java',
];
if (fileHsql) {
  const configFile = join(destination, 'src/main/java/egovframework/com/config/EgovConfigAppDatasource.java');
  const config = readFileSync(configFile, 'utf8');
  const embeddedBranch = 'if ("hsql".equals(dbType)) {';
  const urlProperty = 'url = env.getProperty(prefix + "Url");';
  if (config.split(embeddedBranch).length !== 3 || config.split(urlProperty).length !== 2) {
    throw new Error('Unexpected HSQL data source layout at the reviewed upstream revision');
  }
  // Retain the HSQL mappers and reuse upstream's configurable Hikari data source.
  const patched = config
    .replaceAll(embeddedBranch,
      'if ("hsql".equals(dbType) && !env.getProperty("stempeed.recovery.file", Boolean.class, false)) {')
    .replace(urlProperty, `${urlProperty}
        String filePrefix = "jdbc:hsqldb:file:";
        if ("hsql".equals(dbType) && (!"org.hsqldb.jdbc.JDBCDriver".equals(className)
                || url == null || !url.startsWith(filePrefix)
                || !java.nio.file.Path.of(url.substring(filePrefix.length()).split(";", 2)[0]).isAbsolute())) {
            throw new IllegalStateException("File HSQL requires Globals.hsql.DriverClassName=org.hsqldb.jdbc.JDBCDriver"
                    + " and Globals.hsql.Url=jdbc:hsqldb:file:<absolute catalog path>");
        }
        if ("hsql".equals(dbType) && env.getProperty("stempeed.editor.enabled", Boolean.class, false)) {
            egovframework.stempeed.editor.StempeedCatalogVersions.requireFileGeneration(
                    env.getProperty("stempeed.recovery.generation", ""));
        }`);
  writeFileSync(configFile, '// Modified by Stempeed for opt-in file HSQL recovery tests.\n' + patched);
  extensionFiles.push('src/test/java/egovframework/com/config/StempeedFileHsqlConfigTest.java');
}

for (const file of extensionFiles) {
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
