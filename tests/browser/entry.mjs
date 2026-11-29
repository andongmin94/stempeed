// SPDX-License-Identifier: Apache-2.0
import { runWorkbenchChecks } from './workbench.mjs';
const results = runWorkbenchChecks();
const output = document.querySelector('#results');
const failures = results.filter(result => !result.passed);
if (!output) throw new Error('Missing results element');
output.textContent = results.map(result => `${result.passed ? 'PASS' : 'FAIL'} ${result.name}${result.error ? ': ' + result.error : ''}`).join('\n');
document.documentElement.dataset['testResult'] = failures.length ? 'fail' : 'pass';
document.title = `Stempeed DOM checks: ${results.length - failures.length}/${results.length}`;
if (failures.length) throw new Error(`${failures.length} Workbench DOM checks failed`);
