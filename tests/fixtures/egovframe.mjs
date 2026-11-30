// SPDX-License-Identifier: Apache-2.0
// Hand-authored contract fixture, NOT a captured real-backend response.
export const search = { boardId: 'BBSMSTR_AAAAAAAAAAAA', page: 1, keyword: '' };
export function boardResponse(title = '가상 게시물', page = 1) {
  return {
    resultCode: 200, resultMessage: 'fixture only',
    result: {
      resultList: [{ bbsId: search.boardId, nttId: 1, nttSj: title, inqireCo: 3,
        frstRegisterNm: '가상 작성자', frstRegisterPnttm: '2026-11-30', replyLc: '0', bbsUseFlag: 'Y' }],
      resultCnt: 1, paginationInfo: { currentPageNo: page, recordCountPerPage: 10, totalRecordCount: 1 },
      user: { ignored: 'TEST-ONLY-METADATA' }, brdMstrVO: { ignored: true },
    },
  };
}
export const response = (value = boardResponse()) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
export function deferred() {
  let resolve; let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
