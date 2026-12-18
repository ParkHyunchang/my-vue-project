"use strict";
(async () => {
  const ticket = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  const progress = document.querySelector("#progress");
  const until = Date.now() + 45000;
  try {
    if (/^[0-9a-f]{64}$/.test(ticket)) {
      do {
        const result = await fetch("/review/api/office-entry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket }),
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (result.ok && (await result.json()).ok === true) {
          location.replace("/review/#admin");
          return;
        }
        if (result.status !== 409) break;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      } while (Date.now() < until);
    }
    progress.textContent =
      "연결이 만료되었거나 이미 사용되었습니다. 대표실에서 다시 본인을 확인해 주세요.";
  } catch {
    progress.textContent =
      "관리자 연결에 실패했습니다. 네트워크를 확인한 뒤 대표실에서 다시 시도하세요.";
  }
})();
