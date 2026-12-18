<template>
  <details class="review-entry" @toggle="toggle">
    <summary>리뷰데스크 관리자 입장</summary>
    <p>
      대표실 운영자 전용입니다. 본인 확인 후 이 창에서 리뷰데스크 관리자로
      30분간 접속합니다. 기존 리뷰데스크 로그인은 교체됩니다.
    </p>
    <form @submit.prevent="enter">
      <label
        >개인 사이트 비밀번호
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
          maxlength="256"
          :disabled="busy"
        />
      </label>
      <button type="submit" :disabled="busy || !password">
        {{ busy ? "확인 중…" : "본인 확인 후 입장" }}
      </button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <a href="https://hyunchang.synology.me:3311/review/#login" rel="noreferrer"
      >리뷰데스크 일반 로그인 ↗</a
    >
  </details>
</template>
<script setup>
import { ref, onBeforeUnmount } from "vue";
import http from "@/axios";

const password = ref(""),
  busy = ref(false),
  error = ref("");
let pending;
function reset() {
  pending?.abort();
  password.value = "";
  error.value = "";
}
function toggle(event) {
  if (!event.target.open) reset();
}
onBeforeUnmount(reset);
async function enter() {
  if (busy.value || !password.value) return;
  busy.value = true;
  error.value = "";
  pending = new AbortController();
  try {
    const request = http.post(
      "/api/admin/company/review-entry",
      { password: password.value },
      {
        skipAuthRefresh: true,
        signal: pending.signal,
        timeout: 15000,
      }
    );
    password.value = "";
    const { data } = await request;
    if (pending.signal.aborted) return;
    if (!/^[0-9a-f]{64}$/.test(data?.ticket)) throw Error();
    window.location.assign(
      "https://hyunchang.synology.me:3311/review/entry.html#" + data.ticket
    );
  } catch (e) {
    if (pending.signal.aborted) return;
    const status = e.response?.status;
    error.value =
      status === 429
        ? "본인 확인 시도가 많습니다. 15분 후 다시 시도해 주세요."
        : status === 403
          ? "개인 사이트 비밀번호와 대표실 운영자 권한을 확인해 주세요."
        : status === 401
        ? "비밀번호 또는 로그인 상태를 확인해 주세요."
        : "연결하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  } finally {
    password.value = "";
    busy.value = false;
  }
}
</script>
<style scoped>
.review-entry {
  padding: 0 16px;
  margin: 12px 0;
  background: var(--surface, rgba(93, 163, 163, 0.07));
  border: 1px solid rgba(94, 160, 160, 0.35);
  border-radius: 14px;
  font-size: 0.9rem;
}
summary {
  cursor: pointer;
  padding: 15px 0;
  font-weight: 700;
}
p {
  line-height: 1.65;
  margin: 0 0 12px;
}
form {
  display: flex;
  align-items: end;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
label {
  display: grid;
  gap: 6px;
  flex: 1 1 230px;
  min-width: 0;
}
input,
button {
  box-sizing: border-box;
  border-radius: 10px;
  padding: 10px 14px;
  min-height: 46px;
  font-size: 16px;
}
input {
  background: transparent;
  color: inherit;
  border: 1px solid #718598;
  width: 100%;
}
button {
  background: #69ddca;
  color: #112934;
  font-weight: 700;
  cursor: pointer;
  border: none;
}
button:disabled {
  opacity: 0.55;
}
a {
  display: inline-block;
  color: inherit;
  padding: 8px 0 16px;
}
[role="alert"] {
  color: #fa997f;
}
@media (max-width: 540px) {
  button {
    width: 100%;
  }
}
</style>
