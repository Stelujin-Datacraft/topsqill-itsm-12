import { sql } from '@codemirror/lang-sql';
import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { optionRef, queryOptions, queryValueKind } from '@/lib/query-field-values';
import { currentRef, fieldRef, linkedRef, queryableFields, type FieldQueryScope } from '@/lib/field-query-scope';

/** SQL language support whose suggestions are limited to the field's query scope. */
export function scopedSql(scope: FieldQueryScope) {
  const options: Completion[] = [];
  const add = (label: string, apply: string, detail: string, type = 'property') =>
    options.push({ label, apply, detail, type, boost: 10 });

  add(scope.currentForm.name, `"${scope.currentForm.id}"`, 'Current form', 'class');
  for (const f of scope.fields) {
    add(f.label, fieldRef(f.id), scope.currentForm.name);
    add(`${f.label} (this record)`, currentRef(f.id), 'Value on the open record');
  }
  for (const ref of scope.crossRefs) {
    add(ref.field.label, fieldRef(ref.field.id), 'Cross-reference');
    if (ref.linkedForm) add(`${ref.field.label} (linked records)`, linkedRef(ref.field.id), ref.linkedForm.name, 'function');
  }
  for (const form of scope.linkedForms) {
    if (form.id === scope.currentForm.id) continue;
    add(form.name, `"${form.id}"`, 'Linked form', 'class');
    for (const f of queryableFields(form)) add(`${form.name}.${f.label}`, fieldRef(f.id), form.name);
  }
  for (const form of [scope.currentForm, ...scope.linkedForms.filter(f => f.id !== scope.currentForm.id)]) {
    for (const f of queryableFields(form)) {
      if (queryValueKind(f.type) !== 'option') continue;
      for (const o of queryOptions(f.options)) add(`${f.label}: ${o.label}`, optionRef(f.id, o.id), o.id, 'constant');
    }
  }
  for (const col of Object.keys(scope.currentForm.systemColumns)) add(col, col, 'System column');

  const source = (ctx: CompletionContext) => {
    const word = ctx.matchBefore(/[\w.]+/);
    if (!word && !ctx.explicit) return null;
    return { from: word ? word.from : ctx.pos, options, validFor: /^[\w.]*$/ };
  };
  const language = sql();
  return [language, language.language.data.of({ autocomplete: source })];
}
