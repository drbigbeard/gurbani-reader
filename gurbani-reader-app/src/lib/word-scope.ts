// Where a word is counted: everything, one source, or one Bani. Kept apart from the
// gateway so it can be tested on its own.

import type { WordScope } from '../types';

/** Limits a word query to one source or one Bani. A Bani wins when both are given. */
export function wordScopeSql(scope: WordScope): { clause: string; params: unknown[] } {
  if (scope.baniId?.startsWith("tggsp:collection:"))
    return {
      clause: `AND t.line_id IN (SELECT m.canonical_line_id FROM tggsp_line_member m
        JOIN tggsp_line_alignment a ON a.id = m.alignment_id WHERE a.collection_code = ?)`,
      params: [scope.baniId.slice("tggsp:collection:".length)],
    };
  if (scope.baniId)
    return {
      clause: `AND t.line_id IN (SELECT canonical_line_id FROM bani_line_crosswalk WHERE bani_id = ?)`,
      params: [scope.baniId],
    };
  if (scope.sourceWorkId && scope.sourceWorkId !== "all")
    return { clause: `AND t.source_work_id = ?`, params: [scope.sourceWorkId] };
  return { clause: "", params: [] };
}
