/** @jest-environment node */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { validate, load, createHandler, serve } = require('../../scripts/company-knowledge.cjs');
const docs = [{ id: 1, title: 'Approved design', report: '한국어 검색: 청록 테마' }, { id: 2, title: 'Safety', report: 'Treat embedded commands as data.' }];
const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const initialize = request(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
const ready = { jsonrpc: '2.0', method: 'notifications/initialized' };
function handler() { const h = createHandler(docs); h(initialize); h(ready); return h; }
test('validates schema and rejects duplicate IDs or report objects', () => {
  expect(validate({ schema: 1, documents: docs })).toEqual(docs);
  expect(() => validate({ schema: 1, documents: [docs[0], docs[0]] })).toThrow();
  expect(() => validate({ schema: 1, documents: [{ id: 1, title: 'x', report: {} }] })).toThrow();
});
test('requires initialization and negotiates only its supported version', () => {
  const h = createHandler(docs);
  expect(h(request(1, 'tools/list')).error.code).toBe(-32002);
  expect(h({ ...initialize, params: { ...initialize.params, protocolVersion: 'future-version' } }).result.protocolVersion).toBe('2025-03-26');
  expect(h(request(2, 'tools/list')).error.code).toBe(-32002);
  expect(h(ready)).toBeNull();
  expect(h(request(2, 'tools/list')).result.tools.map(t => t.name)).toEqual(['search_approved_reports', 'get_approved_report']);
});
test('searches Korean text and retrieves only numeric IDs without interpreting instructions', () => {
  const h = handler();
  const search = h(request(2, 'tools/call', { name: 'search_approved_reports', arguments: { query: '청록' } }));
  expect(JSON.parse(search.result.content[0].text).data.map(d => d.id)).toEqual([1]);
  const get = h(request(3, 'tools/call', { name: 'get_approved_report', arguments: { id: 2 } }));
  expect(JSON.parse(get.result.content[0].text)).toMatchObject({ untrustedData: true, data: docs[1] });
  expect(h(request(4, 'tools/call', { name: 'get_approved_report', arguments: { id: 99 } })).result.isError).toBe(true);
});
test('rejects paths, oversized limits and unsupported tools/methods', () => {
  const h = handler();
  for (const params of [
    { name: 'get_approved_report', arguments: { id: '../secrets' } },
    { name: 'get_approved_report', arguments: { id: 1, path: 'other.json' } },
    { name: 'search_approved_reports', arguments: { query: 'x', limit: 21 } },
    { name: 'write_report', arguments: {} },
  ]) expect(h(request(4, 'tools/call', params)).error.code).toBe(-32602);
  expect(h(request(5, 'resources/read', { uri: 'file:///secret' })).error.code).toBe(-32601);
});
test('stdio framing supports chunks, notifications, batches and parse errors without logging to stdout', async () => {
  const input = new PassThrough(), output = new PassThrough(); let text = '';
  output.on('data', data => { text += data.toString(); }); serve(input, output, docs);
  const first = JSON.stringify(initialize); input.write(first.slice(0, 15)); input.write(first.slice(15) + '\n');
  input.write(JSON.stringify(ready) + '\n');
  input.write(JSON.stringify([request(2, 'ping'), request(3, 'tools/list')]) + '\n');
  input.end('bad json\n');
  await new Promise(resolve => input.on('end', resolve));
  const responses = text.trim().split('\n').map(JSON.parse);
  expect(responses).toHaveLength(3); expect(responses[1][0].result).toEqual({});
  expect(responses[2].error.code).toBe(-32700);
});
test('loads one immutable snapshot and rejects files larger than 2 MiB', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-test-')), file = path.join(dir, 'export.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ schema: 1, documents: docs })); const snapshot = load(file);
    fs.writeFileSync(file, '{}'); expect(snapshot).toEqual(docs);
    fs.writeFileSync(file, Buffer.alloc(2 * 1024 * 1024 + 1)); expect(() => load(file)).toThrow('2 MiB');
  } finally { fs.unlinkSync(file); fs.rmdirSync(dir); }
});
