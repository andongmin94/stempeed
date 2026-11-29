// SPDX-License-Identifier: Apache-2.0
import { Dataset, DatasetValidationError, defineSchema } from '../../../packages/data/dist/index.js';
import type { InferSchema } from '../../../packages/data/dist/index.js';

const columns = {
  code: { type: 'string', minLength: 1, maxLength: 32 },
  name: { type: 'string', minLength: 1, maxLength: 40 },
  team: { type: 'string', minLength: 1, maxLength: 40 },
} as const;
export const memberSchema = defineSchema(columns);
export type Member = InferSchema<typeof memberSchema>;
export type EditableColumn = 'name' | 'team';
export const labels: Readonly<Record<EditableColumn, string>> = { name: '이름', team: '부서' };

export function createMembers(): Dataset<Member> {
  return new Dataset<Member>([
    { code: 'DEMO-001', name: '예시 구성원 A', team: '서비스운영' },
    { code: 'DEMO-002', name: '예시 구성원 B', team: '정보지원' },
    { code: 'DEMO-003', name: '예시 구성원 C', team: '행정지원' },
  ], { schema: memberSchema });
}

export function validateMemberText(key: EditableColumn, value: string): string | undefined {
  try { memberSchema.parsePatch({ [key]: value }); }
  catch (error) {
    if (!(error instanceof DatasetValidationError)) throw error;
    if (error.issues.some(issue => issue.code === 'invalid_length' && issue.column === key)) {
      return `${labels[key]}: ${columns[key].minLength}~${columns[key].maxLength}자 범위로 입력하세요.`;
    }
    return `${labels[key]}의 입력 형식을 확인하세요.`;
  }
  return undefined;
}
