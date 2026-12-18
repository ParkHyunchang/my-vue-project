// Scoped to the current Vuex user object. Never put chat text in a URL or storage.
const drafts = new WeakMap();

export function prepareDraft(user, brief) {
  if (user?.role !== 'ADMIN' || !brief?.trim() || brief.length > 12000) return;
  drafts.set(user, { title: brief.trim().split('\n')[0].slice(0, 60), brief: brief.trim() });
}

export function takeDraft(user) {
  const draft = drafts.get(user);
  drafts.delete(user);
  return user?.role === 'ADMIN' ? draft : undefined;
}

export const revenueDraft = {
  title: '반복 수익형 웹서비스 선정과 첫 버전 개발 계획',
  brief: '1인이 주 2시간 이내로 운영할 수 있는 저비용 웹서비스 후보 3개를 비교해 주세요. 사진 용량 줄이기 도구를 포함하고, 각 후보의 고객·반복 사용 이유·첫 방문자 확보 방법·광고 또는 유료화 방식·월 운영비를 정리하세요.\n\n한 가지를 추천하고 가장 강한 반대 근거도 쓰세요. 확인한 사실과 가정을 구분하고, 확인하지 않은 시장 수치나 매출은 만들지 마세요. 손익분기점은 계산식과 가정으로 보여 주세요.\n\n선정한 서비스의 모바일 화면 흐름, 첫 버전 필수 기능 3개, 개발 순서와 2주간 수요를 검증할 방법을 제안하세요. 계속할 기준과 중단할 기준도 정하세요. 이번에는 기획·검토까지만 진행하고 코드 변경, 결제, 광고 집행, 배포는 하지 마세요.'
};
