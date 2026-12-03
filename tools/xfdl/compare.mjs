// SPDX-License-Identifier: Apache-2.0
// This comparison expects the disposable 12-article SQL fixture and our generated Desktop WRE.
import assert from 'node:assert/strict';
import { createEgovDevServer } from '../../scripts/serve-egovframe.mjs';
import { chromeChecks } from '../../scripts/chrome-auth-check.mjs';

const [previewScreen, nexacroWreDir] = process.argv.slice(2);
const backend = process.env.STEMPEED_EGOV_BACKEND;
if (!previewScreen || !nexacroWreDir || !backend) {
  throw new Error('Provide the converted HTML, generated sample WRE directory and STEMPEED_EGOV_BACKEND');
}
const server = createEgovDevServer({ backend, nexacroWreDir, previewScreen });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const origin = 'http://127.0.0.1:' + server.address().port;
async function exercise(original) {
  let stage = 'load';
  let checks = 0;
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    checks++;
  }
  try {
    let form;
    if (original) {
      await wait(() => window.nexacro?.getApplication?.()?.mainframe?.probe?.form?.Keyword);
      form = window.nexacro.getApplication().mainframe.probe.form;
    } else await wait(() => document.querySelector('form[data-action="public-board-count"]'));
    for (const [name, query, total] of [['all', '', 12], ['one', 'STEMPEED-CI-게시글-12', 1], ['none', 'STEMPEED-NO-MATCH-7bc93d', 0]]) {
      stage = name;
      if (original) { form.Keyword.set_value(query); form.Search.click(); }
      else {
        document.getElementById('Keyword').value = query;
        document.getElementById('Search').click();
      }
      await wait(() => (original ? form.Result.text : document.getElementById('Result').textContent) === '조회 결과 ' + total + '건');
    }
    return { pass: true, checks, stage: 'complete' };
  } catch { return { pass: false, checks, stage }; }
}
try {
  for (const [kind, route] of [['xfdl', '/nexacro/index.html'], ['html', '/preview/']]) {
    const result = await chromeChecks(origin + route, route, [`(${exercise})(${kind === 'xfdl'})`]);
    assert.ok(result.pass, kind + ' stopped at ' + result.stage);
    console.log(JSON.stringify({ kind, browser: result.version, resultCounts: [12, 1, 0] }));
  }
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
