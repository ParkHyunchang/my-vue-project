<template>
  <section class="resources">
    <details @toggle="opened">
      <summary>정기 업무 <small>매일 · 매주</small></summary>
      <p>한국 시간 오전 9시부터 지시서를 한 건씩 등록합니다. AI 실행은 대표실에서 시작하세요. 서버가 쉬는 동안 밀린 업무는 한 건으로 합칩니다.</p>
      <p
        role="alert"
        v-if="error"
      >
        {{ error }}
      </p>
      <div
        v-for="row in rows"
        :key="row.id"
        class="routine"
      >
        <div>{{ row.title }}<small>{{ row.intervalDays === 1 ? '매일' : '매주' }} · 다음 등록 {{ row.nextDue }}</small></div>
        <button
          type="button"
          :disabled="busy"
          @click="stop(row)"
        >
          중단
        </button>
      </div>
      <form @submit.prevent="schedule">
        <label>반복할 업무<input
          required
          v-model.trim="title"
          maxlength="200"
          placeholder="주간 사업 아이디어 검토"
        ></label>
        <label>지시 내용<textarea
          required
          v-model.trim="brief"
          maxlength="12000"
          rows="3"
          placeholder="수요 가설과 비용, 검증 방법을 비교해 주세요."
        /></label>
        <label>첫 등록일<input
          required
          v-model="nextDue"
          type="date"
          :min="tomorrow"
        ></label>
        <label>반복 주기<select v-model="days"><option :value="7">매주</option><option :value="1">매일</option></select></label>
        <button :disabled="busy || !title || !brief || !nextDue">
          정기 업무 등록
        </button>
      </form>
    </details>
    <details>
      <summary>승인 자료 활용 <small>검색 · 인용 · MCP</small></summary>
      <p>승인한 보고서를 검색해 새 업무에 인용하세요. 인용한 내용은 역할 실행 시 AI 제공자에게 함께 전달됩니다.</p>
      <input
        v-model="query"
        type="search"
        placeholder="제목 또는 보고서 검색"
        aria-label="승인 자료 검색"
      >
      <p v-if="!matches.length">
        조건에 맞는 승인 자료가 없습니다.
      </p>
      <details
        v-for="doc in matches"
        :key="doc.id"
        class="doc"
      >
        <summary>{{ doc.title }}</summary>
        <pre>{{ doc.report }}</pre>
        <button @click="$emit('draft', {title:'',brief:'[참고 자료 #'+doc.id+' · '+doc.title+']\n'+doc.report.slice(0,5000)+(doc.report.length>5000?'\n(앞부분 발췌)':'')+'\n\n[새 지시]\n'})">
          새 업무에 인용
        </button>
        <button @click="download(doc)">
          MCP 자료 받기
        </button>
      </details>
      <p v-if="matches.length">
        파일에 보고서 전문이 포함됩니다. 개인 PC에서만 보관하고, MCP 클라이언트에 아래 명령과 내려받은 파일 경로를 등록하세요. 다운로드한 사본은 자동 갱신되지 않습니다.
      </p>
      <code v-if="matches.length">node scripts/company-knowledge.cjs &lt;파일 경로&gt;</code>
    </details>
  </section>
</template>
<script setup>
/* global defineProps, defineEmits */
import { computed, ref } from 'vue';
import { getRoutines, addRoutine, removeRoutine } from '@/api/companyApi';
const props = defineProps({ tasks: { type: Array, required: true } });
defineEmits(['draft']);
const query = ref(''), rows = ref([]), busy = ref(false), error = ref('');
const title = ref(''), brief = ref(''), days = ref(7), nextDue = ref('');
const tomorrow = new Date(Date.now() + 33 * 3600000).toISOString().slice(0,10);
const matches = computed(() => props.tasks.filter(t => t.status === 'APPROVED').map(t => ({
  id: t.id, title: t.title, report: t.steps.map(s => s.report).join('\n\n')
})).filter(doc => (doc.title + ' ' + doc.report).toLowerCase().includes(query.value.trim().toLowerCase())));
function download(doc) {
  const a = document.createElement('a');
  a.download = 'approved-' + doc.id + '.json';
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ schema:1, documents:[doc] })], {type:'application/json'}));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function update(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { rows.value = await fn(); return true; }
  catch { error.value = '정기 업무를 처리하지 못했습니다. 목록을 다시 확인하세요.'; }
  finally { busy.value = false; }
}
function opened(e) { if (e.target.open) update(getRoutines); }
async function schedule() {
  if (await update(() => addRoutine({title:title.value,brief:brief.value,intervalDays:days.value,nextDue:nextDue.value}))) {
    title.value = brief.value = nextDue.value = '';
  }
}
function stop(row) {
  if (window.confirm(row.title + ' 반복 등록을 중단할까요? 기존 업무는 유지됩니다.')) update(() => removeRoutine(row.id));
}
</script>
<style scoped>
.resources { display:grid; gap:10px; grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr)); align-items:start; margin:16px 0; }
details { min-width:0; padding:12px 16px; background:var(--surface); border:1px solid var(--card-border); border-radius:var(--radius-card); overflow-wrap:anywhere; }
summary { cursor:pointer; padding:10px 0; font-weight:700; }
small,p { color:var(--text-secondary); font-size:13px; line-height:1.65; }
small { margin-left:8px; }
label,input,textarea,select { display:block; width:100%; min-width:0; margin:8px 0; }
input,textarea,select,button { background:var(--input-bg); border:1px solid var(--card-border-strong); border-radius:10px; padding:10px; color:var(--text-primary); min-height:44px; }
button { color:var(--accent); cursor:pointer; margin:4px; flex-shrink:0; }
button:disabled { opacity:.5; }
.routine { display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid var(--card-border); }
pre,code { color:var(--text-secondary); white-space:pre-wrap; max-height:240px; overflow:auto; overflow-wrap:anywhere; }
[role=alert] { color:var(--danger-color); }
</style>
