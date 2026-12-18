/** @jest-environment node */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run, validate, environment } = require('../../scripts/company-codex.cjs');
let dir, input, output;
const task = { schema: 1, taskId: 7, version: 0, title: 'Local task', brief: 'Review only', context: 'Synthetic context' };
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'company-bridge-test-'));
  input = path.join(dir, 'task.json'); output = path.join(dir, 'report.json');
  fs.writeFileSync(input, JSON.stringify(task));
});
afterEach(() => { for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, name)); fs.rmdirSync(dir); });
test('default dry run never spawns or creates output and supports version zero', () => {
  const spawnSync = jest.fn();
  expect(JSON.parse(run([input], { spawnSync })).mode).toBe('dry-run');
  expect(spawnSync).not.toHaveBeenCalled(); expect(fs.existsSync(output)).toBe(false);
});
test.each([{ ...task, version: -1 }, { ...task, schema: 2 }, { ...task, taskId: '../escape' }, { ...task, brief: '' }])('rejects invalid contract %p', value => {
  expect(() => validate(value)).toThrow();
});
test('unknown flags and implicit output cannot enable execution', () => {
  expect(() => run([input, '--dangerously-bypass-approvals-and-sandbox'])).toThrow();
  expect(() => run([input, '--execute'])).toThrow();
  expect(() => run([input, '--execute', '--output', output, '--codex-exe', 'runner.cmd'])).toThrow();
});
test('uses fixed native arguments and stdin data; builds identity from input, not model report', () => {
  const hostile = { ...task, brief: '"; touch bad; --dangerously-bypass-approvals-and-sandbox' };
  fs.writeFileSync(input, JSON.stringify(hostile));
  const spawnSync = jest.fn((command, args, options) => {
    expect(command).toBe(process.execPath); expect(options.shell).toBe(false);
    expect(args.slice(0, 7)).toEqual(['-a', 'on-request', 'exec', '--ignore-user-config', '--sandbox', 'workspace-write', '--ephemeral']);
    expect(args).not.toContain(hostile.brief); expect(options.input).toContain(JSON.stringify(hostile));
    expect(options.input).toContain('Never commit, push');
    expect(args).not.toContain('--add-dir');
    fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], 'Synthetic reviewed report');
    return { status: 0 };
  });
  run([input, '--execute', '--output', output, '--codex-exe', process.execPath], { spawnSync });
  expect(spawnSync).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fs.readFileSync(output))).toEqual({ schema: 1, taskId: 7, version: 0, report: 'Synthetic reviewed report' });
});
test('backend writes require explicit opt in and output files are never overwritten', () => {
  const spawnSync = jest.fn((command, args) => {
    expect(args[args.indexOf('--add-dir') + 1]).toMatch(/my-vue-project_backend$/);
    fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], 'ok'); return { status: 0 };
  });
  const args = [input, '--execute', '--allow-backend', '--output', output, '--codex-exe', process.execPath];
  run(args, { spawnSync });
  expect(() => run(args, { spawnSync })).toThrow('Output already exists');
  expect(spawnSync).toHaveBeenCalledTimes(1);
});
test('failed child does not produce a successful report', () => {
  expect(() => run([input, '--execute', '--output', output, '--codex-exe', process.execPath], { spawnSync: () => ({ status: 1 }) })).toThrow('No report was exported');
  expect(fs.existsSync(output)).toBe(false);
});
test('child environment excludes arbitrary credentials and loader injection', () => {
  expect(environment({ PATH: 'native', API_KEY: 'secret', NODE_OPTIONS: 'loader', DATABASE_PASSWORD: 'secret', USERPROFILE: 'profile' })).toEqual({ PATH: 'native', USERPROFILE: 'profile' });
});
