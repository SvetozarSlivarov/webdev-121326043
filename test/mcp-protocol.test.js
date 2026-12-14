const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

test('MCP request arguments stay out of logs and protocol errors retain their JSON-RPC codes', () => {
  const marker = 'private-test-argument';
  const request = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
  const input =
    [
      request(1, 'tools/call', { name: 'list_lectures', arguments: { note: marker } }),
      request(2, 'tools/call', { name: 'missing_tool' }),
      request(3, 'missing/method'),
      '{',
    ].join('\n') + '\n';
  const result = spawnSync(process.execPath, [require.resolve('../mcp-server/server')], {
    input,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.includes(marker), false);
  const replies = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(replies[0].result.isError, false);
  assert.equal(replies[1].error.code, -32602);
  assert.equal(replies[2].error.code, -32601);
  assert.equal(replies[3].error.code, -32700);
});
