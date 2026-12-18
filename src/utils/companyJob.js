export function jobFor(task) {
  const { id, version, title, brief, steps, feedback } = task;
  const context = steps.filter(step => step.report)
    .map(step => step.role + '\n' + step.report)
    .concat(task.revisionBrief || feedback || '').join('\n\n').trim();
  return { schema: 1, taskId: id, version, title, brief, context };
}

export function parseReport(raw, task) {
  const result = JSON.parse(raw);
  if (result?.schema !== 1 || result.taskId !== task.id || result.version !== task.version ||
    typeof result.report !== 'string' || !result.report.trim() || result.report.length > 20000) {
    throw new Error('결과 파일을 확인하세요.');
  }
  return result.report.trim();
}
