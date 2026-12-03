-- SPDX-License-Identifier: Apache-2.0
-- TEST ONLY: generate 240 admin-owned assignments for the real grid scroll path.
INSERT INTO STEMPEED_ASSIGNMENT (ASSIGNMENT_ID, ASSIGNEE_ID, TASK_NAME, ESTIMATED_HOURS)
SELECT 1000 + generated.ID, 'USRCNFRM_00000000000',
  '규모 검증 업무 ' || CAST(generated.ID + 1 AS VARCHAR(4)), MOD(generated.ID, 10)
FROM (
  SELECT H.N * 100 + T.N * 10 + U.N AS ID
  FROM (VALUES (0), (1), (2)) AS H(N)
  CROSS JOIN (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) AS T(N)
  CROSS JOIN (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) AS U(N)
) AS generated
WHERE generated.ID < 240;
