/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/conditionPaths.test.ts
 */
import assert from 'node:assert/strict';
import { conditionPathLabel, selectNamedConditionPaths, usesNamedConditionPaths } from './conditionPaths';
import { normalizeAiWorkflowNodeConfig } from './normalizeAiWorkflowNodes';

const connections = [
  { target_node_id: 'notify', source_handle: 'true', condition_type: 'true' },
  { target_node_id: 'skip', source_handle: 'false', condition_type: 'false' },
  { target_node_id: 'create', source_handle: 'true', condition_type: 'true' },
];

assert.equal(usesNamedConditionPaths({ enhancedCondition: { conditions: [{ id: '1' }] } }), false);
assert.equal(usesNamedConditionPaths({
  enhancedCondition: { conditions: [{ id: '1', truePathId: 'notify', falsePathId: 'skip' }] },
}), true);
assert.equal(usesNamedConditionPaths({
  enhancedCondition: { conditions: [{ id: '1', pathId: 'notify' }] },
}), true);

const namedPathConfig = {
  conditionPaths: [
    { targetNodeId: 'notify', name: 'Notify owner' },
    { targetNodeId: 'create', name: 'Create assessments' },
  ],
  enhancedCondition: {
    conditions: [
      { id: 'active', pathId: 'notify' },
      { id: 'missing', pathId: 'create' },
    ],
  },
};
const namedBothTrue = selectNamedConditionPaths(namedPathConfig, [true, true], connections);
assert.deepEqual(namedBothTrue.nextNodeIds, ['notify', 'create']);
assert.equal(namedBothTrue.followed[0].path, 'Notify owner');
const namedMixed = selectNamedConditionPaths(namedPathConfig, [false, true], connections);
assert.deepEqual(namedMixed.nextNodeIds, ['create']);

const config = {
  conditionPaths: [
    { targetNodeId: 'notify', name: 'Notify owner' },
    { targetNodeId: 'skip', name: 'Skip notice' },
    { targetNodeId: 'create', name: 'Create assessments' },
  ],
  enhancedCondition: {
    conditions: [
      { id: 'active', truePathId: 'notify', falsePathId: 'skip' },
      { id: 'missing', truePathId: 'create', falsePathId: 'skip' },
    ],
  },
};

const bothTrue = selectNamedConditionPaths(config, [true, true], connections);
assert.deepEqual(bothTrue.nextNodeIds, ['notify', 'create']);
assert.equal(bothTrue.followed[0].path, 'Notify owner');
assert.equal(bothTrue.followed[1].path, 'Create assessments');

const mixed = selectNamedConditionPaths(config, [false, true], connections);
assert.deepEqual(mixed.nextNodeIds, ['skip', 'create']);
assert.equal(conditionPathLabel(config, 'skip', 'false'), 'Skip notice');

const fallback = selectNamedConditionPaths({
  enhancedCondition: { conditions: [{ id: 'plain', truePathId: 'missing-target' }] },
}, [true], connections);
assert.deepEqual(fallback.nextNodeIds, ['notify']);

const loaded = normalizeAiWorkflowNodeConfig('condition', {
  conditionPaths: config.conditionPaths,
  enhancedCondition: config.enhancedCondition,
});
assert.equal(loaded.enhancedCondition.conditions[0].truePathId, 'notify');
assert.equal(loaded.enhancedCondition.conditions[1].falsePathId, 'skip');
assert.equal(usesNamedConditionPaths(loaded), true);

const loadedPath = normalizeAiWorkflowNodeConfig('condition', {
  conditionPaths: namedPathConfig.conditionPaths,
  enhancedCondition: namedPathConfig.enhancedCondition,
});
assert.equal(loadedPath.enhancedCondition.conditions[0].pathId, 'notify');
assert.equal(usesNamedConditionPaths(loadedPath), true);

const withDefault = selectNamedConditionPaths(
  {
    conditionPaths: [{ targetNodeId: 'skip', name: 'Skipped' }],
    defaultPathId: 'skip',
    enhancedCondition: { conditions: [{ id: 'active', pathId: 'notify' }] },
  },
  [false],
  connections,
);
assert.deepEqual(withDefault.nextNodeIds, ['skip']);
assert.equal(withDefault.followed[withDefault.followed.length - 1].path, 'Skipped');

console.log('Condition path checks passed');
