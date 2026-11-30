// SPDX-License-Identifier: Apache-2.0
// Synthetic contract fixture, NOT a captured or verified eGovFrame response.
export const boardId = 'BBSMSTR_AAAAAAAAAAAA';
export const search = () => ({ bbsId: boardId, pageIndex: 1, searchWrd: '' });
export function article(id = 1) {
  return { bbsId: boardId, nttId: id, nttSj: `가상 게시물 ${id}`, inqireCo: 0, frstRegisterNm: '가상 작성자', frstRegisterPnttm: '2026-01-01', bbsUseFlag: 'Y', replyLc: '0' };
}
export function envelope(items = [article()], page = 1, total = items.length) {
  return { resultCode: 200, resultMessage: 'fixture success', result: {
    resultList: items, resultCnt: total, paginationInfo: { currentPageNo: page, recordCountPerPage: 10, totalRecordCount: total },
    user: null, brdMstrVO: {},
  } };
}
export const response = (body = envelope(), status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export const snapshot = client => JSON.stringify({ rows: client.dataset.rows, changes: client.dataset.getChanges(), revision: client.dataset.revision, page: client.page });
export function deferred() { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
