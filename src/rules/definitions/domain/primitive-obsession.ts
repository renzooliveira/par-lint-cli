import type { Abstention, FactRule } from '../../../facts/rule.js';
import type { Finding } from '../../../types/finding.js';
import { createFinding } from '../../../engine/finding.js';

const MIN_PRIMITIVE_PARAMS = 4;

export const primitiveObsessionRule: FactRule = {
  id: 'domain/primitive-obsession',
  version: '2.0.0',
  category: 'domain',
  severity: 'info',
  evidence_class: 'structural',
  principle: 'Domain concepts deserve dedicated types, not naked primitives',
  applicable_to: ['is_typescript', 'is_service', 'is_component'],
  abstains_on: ['unannotated_params'],

  evaluate({ store, query, file }) {
    const findings: Finding[] = [];
    const abstentions: Abstention[] = [];

    for (const fn of store.functions) {
      const params = query.byFunction(fn.id)?.params ?? [];
      const primitiveCount = params.filter((param) => param.isPrimitive).length;

      if (primitiveCount >= MIN_PRIMITIVE_PARAMS) {
        findings.push(createFinding({
          rule_id: 'domain/primitive-obsession',
          rule_version: '2.0.0',
          file: file.path,
          line: fn.line,
          severity: 'info',
          evidence_class: 'structural',
          message: `Function has ${primitiveCount} primitive parameters. Consider grouping into a value object or DTO.`,
          source_principle: 'Domain concepts deserve dedicated types instead of raw primitives',
          category: 'domain',
          fix_complexity: 'M',
          evidence_trail: [{
            tool: 'facts.params',
            query: { file: file.path, function: fn.name },
            result: { line: fn.line, primitiveCount },
            timestamp: new Date().toISOString(),
            cache_hit: false,
          }],
        }));
        continue;
      }

      // An unannotated parameter carries no type to classify, so the verdict
      // would rest on a guess. The rule only says so when that guess is what
      // separates the function from the threshold — otherwise it stays silent.
      const unannotated = params.filter((param) => param.typeText === null).length;
      if (unannotated > 0 && primitiveCount + unannotated >= MIN_PRIMITIVE_PARAMS) {
        abstentions.push({
          rule_id: 'domain/primitive-obsession',
          file: file.path,
          reason: 'unannotated_params',
          detail: fn.name,
        });
      }
    }

    return { findings, abstentions };
  },
};
