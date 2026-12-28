'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { topicsFor, topicRedirects } = require('../lib/topics');

test('preserves compound labels and expands known legacy combinations only', () => {
  assert.deepEqual(topicsFor('Security Architecture Data Security'), ['Security Architecture', 'Data Security']);
  assert.deepEqual(topicsFor('AI and Machine Learning Learning Data Mining'), ['AI and Machine Learning', 'Data Mining']);
  assert.deepEqual(topicsFor('安全架构 数据安全 终端安全'), ['安全架构', '数据安全', '终端安全']);
  for (const label of ['Agentic SDLC', 'Vibe Coding', 'The Long Road', 'Security Architecture Lab']) {
    assert.deepEqual(topicsFor(label), [label]);
  }
});

test('retired tag slugs redirect once without shadowing a current topic', () => {
  const posts = [{ data: { tags: ['security operations', 'Security Operations Archive', 'Tools'] } }];
  assert.deepEqual(topicRedirects(posts, 'en'), [
    { source: '/tags/security-operations-archive/', target: '/tags/security-operations/', status: 301 }
  ]);
});
