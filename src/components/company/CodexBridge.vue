<template>
  <details class="bridge">
    <summary>PC의 Codex로 개발하기</summary>
    <p>업무 지시와 앞 단계 보고서를 파일로 받습니다. 개인 정보와 민감한 자료가 포함되지 않았는지 먼저 확인하세요.</p>
    <button
      type="button"
      @click="download"
    >
      작업 파일 받기
    </button>
    <p>PC에서 파일을 프런트 저장소 밖에 두고, 프런트 폴더의 터미널에서 아래 경로를 실제 파일 위치에 맞춰 실행하세요.</p>
    <code>node scripts/company-codex.cjs "../{{ filename }}"</code>
    <p>내용을 검토하고 실행하려면 위 명령 끝에 다음 옵션을 붙이세요. 로컬 파일이 변경되며 Codex 사용량이 발생할 수 있습니다.</p>
    <code>--execute --output "../result-{{ task.id }}-{{ task.version }}.json"</code>
    <p>백엔드 변경도 허용할 때만 --allow-backend를 추가하세요. 코드와 테스트 결과를 확인한 후 결과 파일을 불러오세요.</p>
    <label>결과 파일 선택
      <input
        type="file"
        accept=".json,application/json"
        @change="load"
      >
    </label>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <template v-if="report">
      <p>제출 전에 직접 확인하세요. 이 파일의 출처는 자동 인증되지 않습니다.</p>
      <pre>{{ report }}</pre>
      <button
        type="button"
        @click="$emit('result', report)"
      >
        검토한 결과 전달
      </button>
    </template>
  </details>
</template>
<script setup>
/* global defineProps, defineEmits */
import { computed, ref, watch } from 'vue';
import { jobFor, parseReport } from '@/utils/companyJob';
const props = defineProps({ task: { type: Object, required: true } });
defineEmits(['result']);
const report = ref('');
const error = ref('');
const filename = computed(() => 'task-' + props.task.id + '-' + props.task.version + '.json');
let sequence = 0;
watch(filename, () => { sequence++; report.value = ''; error.value = ''; }, { flush: 'sync' });
function download() {
  const link = document.createElement('a');
  link.download = filename.value;
  link.href = URL.createObjectURL(new Blob([JSON.stringify(jobFor(props.task), null, 2)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
async function load(event) {
  const file = event.target.files[0];
  if (!file) return;
  const ticket = ++sequence;
  event.target.value = '';
  report.value = '';
  error.value = '';
  try {
    if (file.size > 256 * 1024) throw new Error();
    const raw = await file.text();
    if (ticket === sequence) report.value = parseReport(raw, props.task);
  } catch {
    if (ticket === sequence) error.value = '현재 업무와 버전이 일치하는 결과 JSON을 선택하세요. 보고서는 1~20,000자까지 가능합니다.';
  }
}
</script>
<style scoped>
.bridge { padding: 14px; background: var(--accent-dim); border-radius: var(--radius-control); line-height: 1.65; overflow-wrap: anywhere; min-width: 0; }
summary,button { color: var(--accent-light); cursor: pointer; font-weight: 700; }
summary { padding: 10px 0; }
code,pre { display:block; padding: 12px; background: var(--input-bg); color: var(--text-primary); white-space: pre-wrap; overflow-wrap:anywhere; border-radius:8px; }
pre { max-height: 260px; overflow:auto; }
button,input { display:block; max-width:100%; min-height:44px; padding: 10px; border:1px solid var(--card-border-strong); border-radius:10px; background:var(--surface); }
p { margin:10px 0; color:var(--text-secondary); font-size:14px; }
[role=alert] { color:var(--danger-color); }
</style>
