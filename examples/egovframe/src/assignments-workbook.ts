// SPDX-License-Identifier: Apache-2.0
import { maxAssignmentRows, type AssignmentRow } from './assignments-client.js';
import { openWorkbookPackage, writeWorkbookPackage } from './xlsx-package.js';

const sheetName = '업무 배정표';
const headers = ['배정 ID', '업무명', '예상 시간', '버전'];
const columns = ['A', 'B', 'C', 'D'];
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const worksheetType = office + '/worksheet';
const stringType = office + '/sharedStrings';
const stylesType = office + '/styles';
const escapedSequence = /_x([0-9a-f]{4})_/gi;
const invalidText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const plainXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export interface WorkbookIssue { readonly cell: string; readonly message: string }
export interface WorkbookRow extends AssignmentRow { readonly sheetRow: number }
export interface ImportedWorkbook { readonly rows: readonly WorkbookRow[]; readonly issues: readonly WorkbookIssue[] }

const escapeXml = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const importText = (value: string): string =>
  value.replace(escapedSequence, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
const exportText = (value: string): string => escapeXml(value.replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
  .replace(invalidText, char => '_x' + char.charCodeAt(0).toString(16).padStart(4, '0') + '_'))
  .replaceAll('\r', '&#13;');

export function createAssignmentsWorkbook(rows: readonly AssignmentRow[]): ArrayBuffer {
  const textCell = (reference: string, text: string): string =>
    '<c r="' + reference + '" t="inlineStr"><is><t xml:space="preserve">' + exportText(text) + '</t></is></c>';
  const content = ['<row r="1">' + headers.map((text, i) => textCell(columns[i] + '1', text)).join('') + '</row>'];
  rows.forEach((row, i) => {
    const number = String(i + 2);
    content.push('<row r="' + number + '">' +
      textCell('A' + number, String(row.id)) + textCell('B' + number, row.taskName) +
      (row.estimatedHours === null ? '' : '<c r="C' + number + '" t="n"><v>' + row.estimatedHours + '</v></c>') +
      textCell('D' + number, row.version) + '</row>');
  });
  return writeWorkbookPackage(new Map([
    ['[Content_Types].xml', plainXml +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', plainXml + '<Relationships xmlns="' + relationships + '">' +
      '<Relationship Id="rId1" Type="' + office + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', plainXml + '<workbook xmlns="' + spreadsheet + '" xmlns:r="' + office + '"><sheets>' +
      '<sheet name="' + sheetName + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', plainXml + '<Relationships xmlns="' + relationships + '">' +
      '<Relationship Id="rId1" Type="' + worksheetType + '" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', plainXml + '<worksheet xmlns="' + spreadsheet + '"><sheetData>' + content.join('') +
      '</sheetData></worksheet>'],
  ]));
}

const children = (parent: Element, localName: string): Element[] => Array.from(parent.children)
  .filter(child => child.namespaceURI === parent.namespaceURI && child.localName === localName);
const child = (parent: Element, localName: string): Element | undefined => children(parent, localName)[0];
const requireXml = (source: string | undefined, namespace: string, tag: string): Element => {
  if (!source || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(source)) throw new Error('XLSX XML을 읽을 수 없습니다.');
  const root = new DOMParser().parseFromString(source, 'application/xml').documentElement;
  if (root.namespaceURI !== namespace || root.localName !== tag || root.getElementsByTagName('parsererror').length) {
    throw new Error('XLSX XML 구조가 올바르지 않습니다.');
  }
  return root;
};
const stringValue = (element: Element): string => Array.from(element.children).flatMap(node => {
  if (node.namespaceURI !== spreadsheet) return [];
  if (node.localName === 't') return [node];
  return node.localName === 'r' ? children(node, 't') : [];
}).map(text => importText(text.textContent ?? '')).join('');

type Cell = { type: 'blank' | 'text' | 'number' | 'invalid' | 'formula'; value: string };
function cellValue(cell: Element, shared: readonly string[]): Cell {
  const type = cell.getAttribute('t');
  const value = child(cell, 'v')?.textContent ?? '';
  const inline = child(cell, 'is');
  if (child(cell, 'f')) return { type: 'formula', value: '' };
  if (type === 'inlineStr' && inline) return { type: 'text', value: stringValue(inline) };
  const sharedText = type === 's' && /^\d{1,7}$/.test(value) ? shared[Number(value)] : undefined;
  if (sharedText !== undefined) return { type: 'text', value: sharedText };
  if (!value && !inline && (type === null || type === 'n' || type === 'inlineStr')) return { type: 'blank', value: '' };
  if ((type === null || type === 'n') && value) return { type: 'number', value };
  return { type: 'invalid', value: '' };
}

export async function parseAssignmentsWorkbook(buffer: ArrayBuffer): Promise<ImportedWorkbook> {
  const archive = openWorkbookPackage(buffer);
  const workbook = requireXml(await archive.read('xl/workbook.xml'), spreadsheet, 'workbook');
  const rels = requireXml(await archive.read('xl/_rels/workbook.xml.rels'), relationships, 'Relationships');
  const sheets = children(child(workbook, 'sheets') ?? workbook, 'sheet');
  const [sheetElement] = sheets;
  if (sheets.length !== 1 || !sheetElement || sheetElement.getAttribute('name') !== sheetName) {
    throw new Error('업무 배정표 시트 한 개가 있는 양식을 사용하세요.');
  }
  const entries = children(rels, 'Relationship');
  const sheetId = sheetElement.getAttributeNS(office, 'id');
  const sheetRel = sheetId ? entries.find(item => item.getAttribute('Id') === sheetId) : undefined;
  const target = sheetRel?.getAttribute('Target') ?? '';
  if (sheetRel?.getAttribute('TargetMode') === 'External' || sheetRel?.getAttribute('Type') !== worksheetType ||
      !/^(?:\/xl\/)?worksheets\/[a-z\d_.-]+\.xml$/i.test(target)) {
    throw new Error('업무 배정표 시트를 찾지 못했습니다.');
  }
  const sheet = requireXml(await archive.read(target.startsWith('/') ? target.slice(1) : 'xl/' + target), spreadsheet, 'worksheet');
  const sharedRel = entries.find(item => item.getAttribute('Type') === stringType);
  let shared: readonly string[] = [];
  if (sharedRel) {
    const target = sharedRel.getAttribute('Target') ?? '';
    if (sharedRel.getAttribute('TargetMode') === 'External' || !/^(?:\/xl\/)?sharedStrings\.xml$/i.test(target)) {
      throw new Error('문자열 표 구조가 올바르지 않습니다.');
    }
    shared = children(requireXml(await archive.read('xl/sharedStrings.xml'), spreadsheet, 'sst'), 'si').map(stringValue);
  }
  const styleRel = entries.find(item => item.getAttribute('Type') === stylesType);
  const hourFormatIssues = new Map<string, string>();
  if (styleRel) {
    const target = styleRel.getAttribute('Target') ?? '';
    if (styleRel.getAttribute('TargetMode') === 'External' || !/^(?:\/xl\/)?styles\.xml$/i.test(target)) {
      throw new Error('셀 서식 구조가 올바르지 않습니다.');
    }
    const styles = requireXml(await archive.read('xl/styles.xml'), spreadsheet, 'styleSheet');
    const percentFormats = new Set(['9', '10']);
    const dateTimeFormats = new Set(['14', '15', '16', '17', '18', '19', '20', '21', '22', '45', '46', '47']);
    for (const format of children(child(styles, 'numFmts') ?? styles, 'numFmt')) {
      const id = format.getAttribute('numFmtId');
      if (!id) continue;
      const code = (format.getAttribute('formatCode') ?? '').replace(/"[^"]*"|\\.|[_*]./g, '');
      const unbracketed = code.replace(/\[[^\]]*\]/g, '');
      if (unbracketed.includes('%')) percentFormats.add(id);
      if (/\[(?:h+|m+|s+)\]/i.test(code) || /[ymdhs]/i.test(unbracketed)) dateTimeFormats.add(id);
    }
    children(child(styles, 'cellXfs') ?? styles, 'xf').forEach((style, index) => {
      const id = style.getAttribute('numFmtId') ?? '0';
      if (percentFormats.has(id)) hourFormatIssues.set(String(index), '백분율 대신 0~999 사이의 정수 시간으로 입력하세요.');
      if (dateTimeFormats.has(id)) hourFormatIssues.set(String(index), '날짜·시각·기간 서식 대신 0~999 사이의 정수 시간으로 입력하세요.');
    });
  }
  const sheetData = child(sheet, 'sheetData');
  if (!sheetData) throw new Error('시트에 표 데이터가 없습니다.');
  const rowElements = children(sheetData, 'row');
  if (!rowElements.length) throw new Error('시트에 제목 행이 없습니다.');
  let dataRows = 0;
  const rows: WorkbookRow[] = [];
  const issues: WorkbookIssue[] = [];
  const issue = (cell: string, message: string): void => { issues.push({ cell, message }); };
  const ids = new Set<number>();
  const rowNumbers = new Set<number>();
  for (const row of rowElements) {
    const numberText = row.getAttribute('r') ?? '';
    const number = Number(numberText);
    if (!/^[1-9]\d{0,6}$/.test(numberText) || number > 1048576 || rowNumbers.has(number)) {
      throw new Error('시트 행 번호가 올바르지 않습니다.');
    }
    rowNumbers.add(number);
    const previousIssues = issues.length;
    const cells = new Map<string, Cell>();
    for (const cell of children(row, 'c')) {
      const reference = cell.getAttribute('r') ?? '';
      const address = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(reference);
      const column = address?.[1];
      if (!column || address?.[2] !== numberText || cells.has(column)) {
        issue('행 ' + numberText, '셀 주소가 잘못되었거나 중복되었습니다.');
        continue;
      }
      const value = cellValue(cell, shared);
      cells.set(column, value);
      if (value.type === 'formula') issue(reference, '수식 대신 값을 입력하세요.');
      else if (value.type === 'invalid') issue(reference, '지원되는 텍스트 또는 숫자 셀을 사용하세요.');
      else if (!columns.includes(column) && value.type !== 'blank') issue(reference, '양식의 A~D 열을 사용하세요.');
      else if (column === 'C' && number > 1 && value.type === 'number') {
        const formatIssue = hourFormatIssues.get(cell.getAttribute('s') ?? '0');
        if (formatIssue) issue(reference, formatIssue);
      }
    }
    if (number === 1) {
      columns.forEach((column, i) => {
        const value = cells.get(column);
        const header = headers[i];
        if (value?.type !== 'formula' && (value?.type !== 'text' || value.value !== header)) {
          issue(column + '1', '열 제목은 ' + header + '이어야 합니다.');
        }
      });
      continue;
    }
    if (issues.length === previousIssues && [...cells.values()].every(value => value.type === 'blank')) continue;
    if (++dataRows > maxAssignmentRows) {
      throw new Error('제목 행과 최대 ' + maxAssignmentRows + '건의 업무만 가져올 수 있습니다.');
    }
    const id = cells.get('A');
    const task = cells.get('B');
    const hours = cells.get('C');
    const version = cells.get('D');
    const idNumber = Number(id?.value);
    const estimatedHours = !hours || hours.type === 'blank' ? null : Number(hours.value);
    if (id?.type !== 'formula' && (id?.type !== 'text' || !/^[1-9]\d{0,15}$/.test(id.value) ||
        !Number.isSafeInteger(idNumber))) issue('A' + numberText, '내보낸 배정 ID 텍스트를 보존하세요.');
    else if (ids.has(idNumber)) issue('A' + numberText, '배정 ID가 중복되었습니다.');
    else ids.add(idNumber);
    if (task?.type !== 'formula' && (task?.type !== 'text' || !task.value.trim() || task.value.length > 80 ||
        /[\ud800-\udfff]/u.test(task.value))) issue('B' + numberText, '업무명을 1~80자 텍스트로 입력하세요.');
    if (estimatedHours !== null && hours?.type !== 'formula' && (hours?.type !== 'number' ||
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(hours.value) ||
        !Number.isInteger(estimatedHours) || estimatedHours < 0 || estimatedHours > 999)) issue('C' + numberText, '0~999 사이의 정수 또는 빈 칸을 입력하세요.');
    if (version?.type !== 'formula' && (version?.type !== 'text' || !/^(0|[1-9]\d{0,18})$/.test(version.value) ||
        BigInt(version.value) > 9223372036854775807n)) issue('D' + numberText, '내보낸 버전 텍스트를 보존하세요.');
    if (issues.length === previousIssues && task && version) {
      rows.push({ sheetRow: number, id: idNumber, taskName: task.value, estimatedHours, version: version.value });
    }
  }
  if (!rowNumbers.has(1)) issue('A1:D1', '첫 행에 열 제목을 입력하세요.');
  return { rows, issues };
}

