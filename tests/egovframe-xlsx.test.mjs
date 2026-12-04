// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { createAssignmentsWorkbook } from '../examples/egovframe/dist/assignments-workbook.js';
import { maxWorkbookBytes, openWorkbookPackage, writeWorkbookPackage } from '../examples/egovframe/dist/xlsx-package.js';

// A single deflated entry generated independently of the production compression reader.
function deflatedArchive(xml, declaredLength = Buffer.byteLength(xml)) {
  const name = Buffer.from('part.xml');
  const data = deflateRawSync(xml);
  const initial = Buffer.from(writeWorkbookPackage(new Map([['part.xml', xml]])));
  const index = initial.readUInt32LE(initial.length - 6);
  const local = initial.subarray(0, 30 + name.length);
  const directory = initial.subarray(index);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(declaredLength, 22);
  directory.writeUInt16LE(8, 10);
  directory.writeUInt32LE(data.length, 20);
  directory.writeUInt32LE(declaredLength, 24);
  directory.writeUInt32LE(local.length + data.length, directory.length - 6);
  const archive = Buffer.concat([local, data, directory]);
  return archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength);
}

test('assignment workbook exports actual OPC parts, exact textual keys and numeric hours', async () => {
  const book = createAssignmentsWorkbook([
    { id: 9007199254740991, taskName: ' =1+1 & <수정> _X0001_ \r\n끝 ', estimatedHours: 0, version: '9223372036854775807' },
    { id: 2, taskName: '빈 시간 _x0041_x0042_', estimatedHours: null, version: '0' },
  ]);
  const zip = openWorkbookPackage(book);
  assert.match(await zip.read('[Content_Types].xml'), /spreadsheetml\.sheet\.main\+xml/);
  assert.match(await zip.read('_rels/.rels'), /Target="xl\/workbook.xml"/);
  assert.match(await zip.read('xl/_rels/workbook.xml.rels'), /Target="worksheets\/sheet1.xml"/);
  assert.match(await zip.read('xl/workbook.xml'), /name="업무 배정표"/);
  const cells = await zip.read('xl/worksheets/sheet1.xml');
  assert.match(cells, /r="A2" t="inlineStr"><is><t xml:space="preserve">9007199254740991/);
  assert.match(cells, /r="B2" t="inlineStr"><is><t xml:space="preserve"> =1\+1 &amp; &lt;수정&gt; _x005F_X0001_ &#13;\n끝 /);
  assert.match(cells, /r="C2" t="n"><v>0<\/v>/);
  assert.match(cells, /r="D2" t="inlineStr"><is><t xml:space="preserve">9223372036854775807/);
  assert.match(cells, /빈 시간 _x005F_x0041_x005F_x0042_/);
  assert.doesNotMatch(cells, /r="C3"|<f[ >]/);
});

test('archive limits and checksum cover stored files and independently deflated data', async () => {
  const plain = writeWorkbookPackage(new Map([['part.xml', '<row>업무</row>']]));
  assert.equal(await openWorkbookPackage(plain).read('part.xml'), '<row>업무</row>');
  assert.equal(await openWorkbookPackage(plain).read('missing.xml'), undefined);
  assert.throws(() => openWorkbookPackage(new ArrayBuffer(maxWorkbookBytes + 1)), /damaged XLSX/);
  const based = 'test body \uD83D\uDE09'.repeat(10000);
  assert.equal(await openWorkbookPackage(deflatedArchive(based)).read('part.xml'), based);
  assert.throws(() => openWorkbookPackage(deflatedArchive('bounded', 2 * 1024 * 1024 + 1)), /damaged XLSX/);
  await assert.rejects(openWorkbookPackage(deflatedArchive(based, 32)).read('part.xml'), /damaged XLSX/);
  const bytes = new Uint8Array(plain);
  bytes[40] ^= 1;
  await assert.rejects(openWorkbookPackage(plain).read('part.xml'), /damaged XLSX/);
});

