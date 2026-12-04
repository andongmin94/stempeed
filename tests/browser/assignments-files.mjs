// SPDX-License-Identifier: Apache-2.0
export async function exerciseAssignmentFiles() {
  let stage = 'bootstrap';
  let checks = 0;
  const get = selector => document.querySelector(selector);
  const cell = (id, column) => get('[data-assignment-id="' + id + '"] [data-column="' + column + '"]');
  const expect = value => { if (!value) throw new Error(stage); checks++; };
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    checks++;
  }
  function change(input, value) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function editCell(id, column, value, commit = true) {
    const key = (target, key) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    cell(id, column).click();
    key(get('#assignments-grid'), 'F2');
    const field = get('#assignments-cell-input');
    change(field, value);
    if (commit) key(field, 'Enter');
    return field;
  }
  async function database() {
    const headers = { 'X-Stempeed-Request': '1' };
    const session = await fetch('/api/egov/auth/session', { headers });
    expect(session.ok);
    headers['X-Stempeed-CSRF'] = (await session.json()).csrf;
    const response = await fetch('/api/egov/auth/assignments', { headers });
    expect(response.ok);
    return (await response.json()).rows;
  }

  async function revokeSession() {
    const headers = { 'X-Stempeed-Request': '1' };
    const session = await fetch('/api/egov/auth/session', { headers });
    expect(session.ok);
    headers['X-Stempeed-CSRF'] = (await session.json()).csrf;
    const result = await fetch('/api/egov/auth/logout', { method: 'POST', headers });
    expect(result.ok);
    await result.body?.cancel();
  }

  const fetchScope = window.fetch;
  const createUrl = URL.createObjectURL;
  const clickLink = HTMLAnchorElement.prototype.click;
  const print = window.print;
  const readFile = File.prototype.arrayBuffer;
  try {
    await wait(() => get('#authentication')?.dataset.authState === 'anonymous');
    const denied = await fetch('/api/egov/auth/assignments', { headers: { 'X-Stempeed-Request': '1' } });
    expect(denied.status === 401 && get('[data-open-work="assignments"]').disabled);
    await denied.body?.cancel();

    stage = 'authorized_list';
    change(get('#login-id'), 'user');
    change(get('#login-password'), 'User@1234');
    get('#authentication form').requestSubmit();
    await wait(() => !get('[data-open-work="assignments"]').disabled);
    get('[data-open-work="assignments"]').click();
    await wait(() => cell(1, 'taskName') && cell(2, 'taskName'));
    const initial = await database();
    expect(initial.length === 2 && initial[0].id === 1 && initial[1].id === 2 && !cell(3, 'taskName'));
    const { createAssignmentsWorkbook, parseAssignmentsWorkbook } = await import('/examples/egovframe/dist/assignments-workbook.js');
    const { openWorkbookPackage, writeWorkbookPackage } = await import('/examples/egovframe/dist/xlsx-package.js');

    stage = 'filtered_export_print';
    change(get('#assignments-search'), initial[1].taskName);
    get('#assignments-search-form').requestSubmit();
    expect(!cell(1, 'taskName') && cell(2, 'taskName'));
    let download;
    let blob;
    let workbooks = 0;
    let downloads = 0;
    let prints = 0;
    URL.createObjectURL = function (file) {
      if (file.type.endsWith('spreadsheetml.sheet')) { blob = file; workbooks++; }
      return createUrl.call(URL, file);
    };
    HTMLAnchorElement.prototype.click = function () { download = this.download; downloads++; };
    get('#assignments-xlsx-download').click();
    await wait(() => downloads === 1);
    expect(download?.endsWith('.xlsx') && blob instanceof Blob);
    const exported = await parseAssignmentsWorkbook(await blob.arrayBuffer());
    expect(!exported.issues.length && exported.rows.length === 1 &&
      exported.rows[0].id === 2 && exported.rows[0].taskName === initial[1].taskName &&
      exported.rows[0].estimatedHours === initial[1].estimatedHours && exported.rows[0].version === initial[1].version);
    let printed;
    window.print = () => { printed = get('.assignments-print'); prints++; };
    get('#assignments-print').click();
    await wait(() => prints === 1);
    expect(printed?.querySelector('h1')?.textContent === '업무 배정표' &&
      printed.querySelector('p').textContent.includes(initial[1].taskName + ' · 1건') &&
      printed.querySelectorAll('tbody tr').length === 1 && printed.querySelector('tbody td').textContent === '2');
    window.dispatchEvent(new Event('afterprint'));
    expect(!get('.assignments-print'));
    change(get('#assignments-search'), '');
    get('#assignments-search-form').requestSubmit();

    stage = 'typed_cell_errors';
    const taskName = '=1+1 / 업무 & <검토> _X0001_';
    const proposed = [{ ...initial[0], taskName, estimatedHours: 0 }, { ...initial[1], estimatedHours: null }];
    const archive = openWorkbookPackage(createAssignmentsWorkbook(proposed));
    const paths = ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml'];
    const parts = new Map(await Promise.all(paths.map(async path => [path, await archive.read(path)])));
    const worksheet = parts.get(paths[4]);
    const invalid = new Map(parts);
    invalid.set(paths[4], worksheet.replace(/<c r="B2"[\s\S]*?<\/c>/, '<c r="B2"><f>1+1</f><v>2</v></c>')
      .replace('<c r="C2" t="n"><v>0</v></c>', '<c r="C2" t="n"><v>1.5</v></c>'));
    const picker = get('#assignments-xlsx-file');
    const apply = get('#assignments-xlsx-apply');
    const issueList = get('#assignments-files-issues');
    const status = get('#assignments-files-status');
    const submit = bytes => {
      const data = new DataTransfer();
      data.items.add(new File([bytes], '업무 배정표.xlsx'));
      picker.files = data.files;
      picker.dispatchEvent(new Event('change'));
    };
    const overlapping = '표 _x0041_x0042_x0043_ / _X0001_';
    const roundtrip = await parseAssignmentsWorkbook(createAssignmentsWorkbook([{ ...initial[0], taskName: overlapping }]));
    expect(!roundtrip.issues.length && roundtrip.rows[0].taskName === overlapping);
    submit(writeWorkbookPackage(invalid));
    await wait(() => !picker.disabled && issueList.children.length === 2);
    expect(issueList.children[0].textContent.startsWith('B2') && issueList.children[1].textContent.startsWith('C2') &&
      apply.disabled && cell(1, 'taskName').textContent === initial[0].taskName);

    stage = 'fraction_style_errors';
    const styled = new Map(parts);
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    styled.set(paths[3], parts.get(paths[3]).replace('</Relationships>',
      '<Relationship Id="style" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'));
    styled.set(paths[0], parts.get(paths[0]).replace('</Types>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'));
    styled.set('xl/styles.xml', '<styleSheet xmlns="' + ns + '">' +
      '<numFmts count="3"><numFmt numFmtId="165" formatCode="0.000%"/>' +
      '<numFmt numFmtId="166" formatCode="0&quot;%&quot;"/><numFmt numFmtId="167" formatCode="0&#92;%"/></numFmts>' +
      '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="165"/>' +
      '<xf numFmtId="166"/><xf numFmtId="167"/></cellXfs></styleSheet>');
    styled.set(paths[4], worksheet.replace('<c r="C2" t="n"><v>0</v></c>', '<c r="C2" s="1" t="n"><v>1</v></c>')
      .replace('<c r="D3"', '<c r="C3" s="2" t="n"><v>1</v></c><c r="D3"'));
    submit(writeWorkbookPackage(styled));
    await wait(() => !picker.disabled && issueList.children.length === 2);
    expect(['C2', 'C3'].every((address, index) => issueList.children[index].textContent.startsWith(address) &&
      issueList.children[index].textContent.includes('백분율')) && apply.disabled);
    styled.set(paths[4], styled.get(paths[4]).replace('r="C2" s="1"', 'r="C2" s="3"').replace('r="C3" s="2"', 'r="C3" s="4"'));
    const literals = await parseAssignmentsWorkbook(writeWorkbookPackage(styled));
    expect(!literals.issues.length && literals.rows.every(row => row.estimatedHours === 1));

    stage = 'duration_and_styled_blanks';
    const timed = new Map(styled);
    timed.set('xl/styles.xml', '<styleSheet xmlns="' + ns + '">' +
      '<numFmts count="2"><numFmt numFmtId="165" formatCode="[h]:mm"/>' +
      '<numFmt numFmtId="166" formatCode="0&quot; hours [h]&quot;"/></numFmts>' +
      '<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="165"/><xf numFmtId="46"/>' +
      '<xf numFmtId="166"/></cellXfs></styleSheet>');
    const timeSheet = styled.get(paths[4]).replace('r="C2" s="3"', 'r="C2" s="1"').replace('r="C3" s="4"', 'r="C3" s="2"');
    timed.set(paths[4], timeSheet);
    submit(writeWorkbookPackage(timed));
    await wait(() => !picker.disabled && issueList.children.length === 2);
    expect(['C2', 'C3'].every((address, index) => issueList.children[index].textContent.startsWith(address) &&
      issueList.children[index].textContent.includes('기간 서식')) && apply.disabled);

    const blanks = Array.from({ length: 1000 }, (_, index) => {
      const number = index + 4;
      return '<row r="' + number + '"><c r="C' + number + '" s="1" t="n"/></row>';
    }).join('');
    timed.set(paths[4], timeSheet.replace('r="C2" s="1"', 'r="C2" s="3"').replace('r="C3" s="2"', 'r="C3" s="3"')
      .replace('</sheetData>', blanks + '</sheetData>'));
    const emptyStyled = await parseAssignmentsWorkbook(writeWorkbookPackage(timed));
    expect(!emptyStyled.issues.length && emptyStyled.rows.length === 2 && emptyStyled.rows.every(row => row.estimatedHours === 1));
    const tooMany = Array.from({ length: 1001 }, (_, index) => ({ ...initial[0], id: index + 1 }));
    let refusedRows = false;
    try { await parseAssignmentsWorkbook(createAssignmentsWorkbook(tooMany)); }
    catch (error) { refusedRows = error.message.includes('최대 1000건'); }
    expect(refusedRows);

    stage = 'local_field_merge';
    const localName = '파일과 다른 셀에서 이어갈 업무';
    editCell(1, 'taskName', localName);
    submit(createAssignmentsWorkbook([{ ...initial[0], estimatedHours: 0 }]));
    await wait(() => !apply.disabled);
    apply.click();
    expect(cell(1, 'taskName').textContent === localName && cell(1, 'estimatedHours').textContent === '0');
    submit(createAssignmentsWorkbook([{ ...initial[0], taskName: '같은 셀의 다른 파일 수정' }]));
    await wait(() => !picker.disabled && issueList.children.length === 1);
    expect(issueList.children[0].textContent.startsWith('B2') && apply.disabled &&
      cell(1, 'taskName').textContent === localName && cell(1, 'estimatedHours').textContent === '0');
    // A field changed after preview is checked again before applying any workbook rows.
    submit(createAssignmentsWorkbook([{ ...initial[1], estimatedHours: 16 }]));
    await wait(() => !apply.disabled);
    editCell(2, 'estimatedHours', '18');
    apply.click();
    expect(apply.disabled && issueList.children[0].textContent.startsWith('C2') &&
      cell(2, 'estimatedHours').textContent === '18');
    get('#assignments-discard').click();
    expect(cell(1, 'taskName').textContent === initial[0].taskName && JSON.stringify(await database()) === JSON.stringify(initial));

    stage = 'scope_and_version_errors';
    submit(createAssignmentsWorkbook([
      { ...proposed[0], version: String(BigInt(proposed[0].version) + 1n) },
      { ...proposed[1], id: 3 },
    ]));
    await wait(() => !picker.disabled && issueList.children.length === 2 && issueList.children[0].textContent.startsWith('D2'));
    expect(issueList.children[1].textContent.startsWith('A3') && apply.disabled &&
      JSON.stringify(await database()) === JSON.stringify(initial));

    stage = 'shared_string_and_apply';
    const sharedBook = new Map(parts);
    sharedBook.set(paths[3], parts.get(paths[3]).replace('</Relationships>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'));
    sharedBook.set(paths[0], parts.get(paths[0]).replace('</Types>',
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'));
    const task = /<c r="B2" t="inlineStr"><is>(.*?)<\/is><\/c>/.exec(worksheet)?.[1];
    expect(task);
    sharedBook.set(paths[4], worksheet.replace(/<c r="B2"[\s\S]*?<\/c>/, '<c r="B2" t="s"><v>0</v></c>'));
    sharedBook.set('xl/sharedStrings.xml', '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si>' +
      task + '</si></sst>');
    submit(writeWorkbookPackage(sharedBook));
    await wait(() => !apply.disabled);
    expect(status.textContent.includes('변경을 확인') && cell(1, 'taskName').textContent === initial[0].taskName);
    apply.click();
    expect(apply.disabled && !get('#assignments-save').disabled && cell(1, 'taskName').textContent === taskName &&
      cell(1, 'estimatedHours').textContent === '0' && JSON.stringify(await database()) === JSON.stringify(initial));

    stage = 'output_scope_uncertain';
    const downloadButton = get('#assignments-xlsx-download');
    const printButton = get('#assignments-print');
    const filesPanel = get('#assignments-files');
    const assignmentPanel = get('#assignments-panel');
    window.fetch = (url, options) => url === '/api/egov/auth/assignments' && options?.method === 'GET'
      ? Promise.resolve(new Response(null, { status: 504 })) : fetchScope(url, options);
    downloadButton.click();
    await wait(() => assignmentPanel.dataset.assignmentsState === 'uncertain' && !downloadButton.disabled);
    expect(workbooks === 1 && downloads === 1 && prints === 1 && !get('.assignments-print') &&
      !filesPanel.hidden && cell(1, 'taskName').textContent === taskName && get('#assignments-save').disabled);
    window.fetch = fetchScope;
    downloadButton.click();
    await wait(() => downloads === 2);
    const currentDraft = await parseAssignmentsWorkbook(await blob.arrayBuffer());
    expect(workbooks === 2 && currentDraft.rows[0].taskName === taskName &&
      currentDraft.rows[0].version === initial[0].version && !get('#assignments-save').disabled &&
      JSON.stringify(await database()) === JSON.stringify(initial));

    stage = 'persist_and_logout';
    get('#assignments-save').click();
    await wait(() => get('#assignments-panel').dataset.assignmentsState === 'saved');
    const saved = await database();
    expect(saved[0].taskName === taskName && saved[0].estimatedHours === 0 &&
      BigInt(saved[0].version) === BigInt(initial[0].version) + 1n && saved[1].estimatedHours === null);
    submit(createAssignmentsWorkbook([{ ...saved[0], estimatedHours: 9 }]));
    await wait(() => !apply.disabled);
    get('[data-logout]').click();
    await wait(() => get('#assignments-files').hidden && apply.disabled && !status.textContent &&
      get('#authentication')?.dataset.authState === 'anonymous');
    for (const [button, action] of [[downloadButton, 'download'], [printButton, 'print']]) {
      stage = 'revoked_scope_' + action;
      get('[data-refresh]').click();
      await wait(() => !get('[data-login]').disabled);
      change(get('#login-id'), 'user');
      change(get('#login-password'), 'User@1234');
      get('#authentication form').requestSubmit();
      await wait(() => !filesPanel.hidden && !button.disabled && !!cell(1, 'taskName'));
      // Invalidate the shared server session without changing this page's cached UI.
      await revokeSession();
      expect(!filesPanel.hidden && !button.disabled && cell(1, 'taskName').textContent === taskName);
      button.click();
      await wait(() => filesPanel.hidden && button.disabled &&
        assignmentPanel.dataset.assignmentsState === 'unauthorized' &&
        get('#authentication')?.dataset.authState === 'anonymous');
      expect(workbooks === 2 && downloads === 2 && prints === 1 && !get('.assignments-print'));
    }
    stage = 'edit_during_file_read';
    await wait(() => !get('[data-login]').disabled);
    change(get('#login-id'), 'user');
    change(get('#login-password'), 'User@1234');
    get('#authentication form').requestSubmit();
    await wait(() => !filesPanel.hidden && !picker.disabled && !!cell(1, 'taskName'));
    let resumeFile;
    File.prototype.arrayBuffer = async function () {
      const bytes = await readFile.call(this);
      if (this.name === '업무 배정표.xlsx') await new Promise(resolve => { resumeFile = resolve; });
      return bytes;
    };
    // Only row 2 is in the workbook, while an older row 1 draft is still in its native editor.
    submit(createAssignmentsWorkbook([{ ...saved[1], estimatedHours: 8 }]));
    await wait(() => !!resumeFile);
    const duringRead = '파일을 읽는 동안 입력한 초안';
    editCell(1, 'taskName', duringRead, false);
    const headers = { 'X-Stempeed-Request': '1', 'Content-Type': 'application/json' };
    headers['X-Stempeed-CSRF'] = (await (await fetch('/api/egov/auth/session', { headers })).json()).csrf;
    const competing = await fetch('/api/egov/auth/assignments', {
      method: 'PATCH', headers, body: JSON.stringify({ changes: [{ ...saved[0], taskName: '경쟁 저장 이름' }] }),
    });
    expect(competing.ok);
    const serverRow = (await competing.json()).rows[0];
    resumeFile();
    await wait(() => assignmentPanel.dataset.assignmentsState === 'reconcile' && !picker.disabled);
    expect(apply.disabled && get('#assignments-save').disabled && !get('#assignments-comparison').hidden &&
      cell(1, 'taskName').textContent === duringRead && (await database())[0].version === serverRow.version);
    return { pass: true, checks, stage: 'complete' };
  } catch {
    return { pass: false, checks, stage };
  } finally {
    File.prototype.arrayBuffer = readFile;
    window.fetch = fetchScope;
    URL.createObjectURL = createUrl;
    HTMLAnchorElement.prototype.click = clickLink;
    window.print = print;
  }
}

