import type { AstNode } from '../../adapters/ast-grep.js';
import type { ParamFact } from '../schema.js';
import {
  BINDING_NAME_KINDS,
  DEFAULTED_PATTERNS,
  MEMBER_KIND,
  kindOf,
  typeTextOf,
  unwrap,
} from './ast-node.js';

const PRIMITIVE_TYPES = new Set(['string', 'number', 'boolean', 'bigint', 'symbol']);

const PARAMETER_KINDS = new Set(['required_parameter', 'optional_parameter']);

/** Patterns that bind several names at once instead of naming the parameter. */
const BINDING_PATTERNS = new Set(['object_pattern', 'array_pattern']);

/** Modifiers that make a parameter declare the member it fills, with no assignment written. */
const PROPERTY_MODIFIERS = new Set(['accessibility_modifier', 'readonly', 'override_modifier']);

export function parameterNodes(node: AstNode): AstNode[] {
  const formal = node.field('parameters');
  if (formal) {
    return formal.children().filter((child) => PARAMETER_KINDS.has(kindOf(child)));
  }

  // Arrow functions written without parentheses expose the single parameter
  // directly instead of a formal_parameters node.
  const single = node.field('parameter');
  return single ? [single] : [];
}

export function toParamFact(node: AstNode, functionId: string, position: number): ParamFact {
  const typeText = typeTextOf(node);
  // A parenthesis-free arrow parameter is the bare identifier, with no pattern field.
  const name = node.field('pattern')?.text() ?? node.text();

  return {
    functionId,
    name,
    typeText,
    isPrimitive: typeText !== null && PRIMITIVE_TYPES.has(typeText),
    position,
    // A parameter the signature declares as a member is stored under its own
    // name, with no assignment to read anywhere in the body — unless it falls
    // back to a default, which leaves open whether the member holds what the
    // caller handed in or what the signature built when they handed nothing.
    assignedTo:
      !node.field('value') && node.children().some((child) => PROPERTY_MODIFIERS.has(kindOf(child)))
        ? [name]
        : [],
  };
}

/**
 * Names a parameter introduces. Usually the one it is written as, but a
 * signature that takes its collaborators apart introduces the names inside the
 * pattern instead — and those are what the body's assignments mention. The key
 * of a renamed property is not one of them: it names the field read, not the
 * binding bound. A binding that falls back to a default is not one either: what
 * it holds may be the value the signature reached for rather than anything the
 * caller handed in, and the names beside it in the pattern are unaffected.
 */
export function bindingNamesOf(node: AstNode): string[] {
  const pattern = node.field('pattern');
  if (!pattern) return [node.text()];
  if (!BINDING_PATTERNS.has(kindOf(pattern))) return [pattern.text()];

  const names: string[] = [];
  const collect = (current: AstNode): void => {
    if (DEFAULTED_PATTERNS.has(kindOf(current))) return;
    if (BINDING_NAME_KINDS.has(kindOf(current))) names.push(current.text());
    for (const child of current.children()) collect(child);
  };
  collect(pattern);

  return names;
}

/**
 * The member and parameter of `this.x = y`, or null for anything else. Storing
 * a parameter is the constructor keeping what it was handed; an assignment of
 * anything else is the function writing a value of its own.
 */
export function storedParameter(node: AstNode): { member: string; param: string } | null {
  const left = node.field('left');
  const right = node.field('right');
  if (!left || !right || kindOf(left) !== MEMBER_KIND || kindOf(unwrap(right)) !== 'identifier') return null;

  const object = left.field('object');
  if (!object || kindOf(unwrap(object)) !== 'this') return null;

  const member = left.field('property')?.text();
  return member ? { member, param: unwrap(right).text() } : null;
}
