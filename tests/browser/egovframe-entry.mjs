// SPDX-License-Identifier: Apache-2.0
import { runBoardChecks } from './egovframe.mjs';
const results = await runBoardChecks();
const failed = results.filter(result => !result.passed);
document.querySelector('#results').textContent = results.map(result => `${result.passed ? 'PASS' : 'FAIL'} ${result.name}${result.error ? ': ' + result.error : ''}`).join('\n');
document.documentElement.dataset.testResult = failed.length ? 'fail' : 'pass';
document.title = `Stempeed eGov DOM checks: ${results.length - failed.length}/${results.length}`;
if (failed.length) throw new Error('Board DOM checks failed');
