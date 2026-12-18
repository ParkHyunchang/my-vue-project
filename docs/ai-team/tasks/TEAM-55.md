# TEAM-55 · 리뷰데스크와 대표실 출시 관리

## 작업과 범위

대표가 4회차에 선택한 이력서 첨삭 및 코드 리뷰 직거래를 services/review에 구현했다. 공개 목록은 제목과 금액 중심이고 본문은 의뢰인, 매칭된 리뷰어, 관리자에게만 제공한다. 비밀 키와 개인정보를 올리지 않도록 안내한다. 파일 보관 없이 텍스트만 지원한다. 계좌 안내와 수동 입금 확인은 유료 모드 격리 테스트에만 사용한다. 기본 무료 시범은 매칭 후 즉시 진행하며 수수료 0원이다. 정산, 계좌 자동 대조, 실결제, 전자계약은 지원하지 않는다.

백엔드 0361bd4의 company_delivery는 기존 보고서와 분리된다. 기존 승인에 소급 실행하지 않는다. 승인 업무 상세에서 검증 후 무료 출시 승인을 누르면 현재 대표 선택과 버전을 검증하고 실행 대기열에 저장한다. 이번 출시 대상은 review-market 한 종류이며 소유자당 하나다. 실행기에 원문이나 셸 명령을 전달하지 않는다. 실행기는 이번에 개발한 버전만 검증하고 공개한다. 임의 기획의 코드 생성, 운영 중 AI 자동 수정, 일반 프로젝트 재출시는 후속 작업이다.

## 검증

- 프론트에서 npm run test:isolated 및 npm run build, 백엔드 JDK 21에서 .\test-isolated.ps1.
- 프론트 루트에서 Node 22.21.1로 node --test services/review/server.test.cjs services/review/worker.test.cjs. 브라우저는 Playwright Chromium 설치 환경에서 node services/review/browser.cjs. 합성 계정과 메모리 DB 사용. 외부 주소는 차단한다.
- 테스트 범위는 사용자·권한·입금 단계·0원·비공개 게이트·모바일/PC 전체 흐름이다. 실행기의 운영 API 호출은 대역으로 검증했다.

## NAS 준비와 개통

1. 기존 프론트 Git에서 서비스 경로만 별도 이미지로 빌드한다. review-market.yml은 격리 검사 후 NAS /volume1/docker/review-market에 Compose와 고정 태그 이미지를 준비한다. 기존 공개 버전이나 실행기 구동 중에는 교체를 거부한다. 볼륨 storage, release 및 Compose 네트워크는 개인 서비스와 분리된다. Docker 소켓을 전달하지 않는다.
2. DSM에서 HTTPS hyunchang.synology.me 포트 3311을 HTTP 127.0.0.1 포트 3310으로 역방향 프록시한다. 인증서, 공유기, 방화벽, NAS 내부에서 외부 주소로 돌아오는 접속도 확인한다. 외부에 3310이나 DB 포트를 열지 않는다. 같은 호스트의 쿠키는 포트로 격리되지 않으므로 프록시에서 review_session만 전달하고 내부 통계 경로는 차단한다. 외부 공개 전 관리 계정, 개인정보 보관 및 삭제 정책과 이용 약관을 검토한다.
3. NAS에서만 비밀값을 설정한다. 리뷰 서비스 .env의 기존 REVIEW_IMAGE를 유지하고 REVIEW_ADMIN_EMAIL, REVIEW_ADMIN_PASSWORD(최소 12자), REVIEW_STATS_TOKEN과 COMPANY_WORKER_TOKEN(각각 독립적인 32바이트 이상 난수)을 등록한다. 최초 관리자 비밀은 DB 초기화 때 쓰이며 환경 변경만으로 기존 비밀번호가 바뀌지 않는다. 백엔드 .env에는 같은 COMPANY_WORKER_TOKEN과 승인한 관리자 로그인 ID인 COMPANY_WORKER_OWNER를 등록한다. 파일 권한은 운영자 전용으로 제한한다. 저장소나 로그에 실제 값을 기록하지 않는다.
4. 백엔드 경로에서 docker-compose up -d --no-deps backend, 리뷰 경로에서 docker-compose -p review-market -f compose.yaml --profile release up -d 를 실행한다. /review/health 응답의 configured, ok, commitSha를 확인한다. 공개 전 published는 false다. 출시 승인이 대기 중이면 대상 연결 확인 후 자동 공개되므로 실행기 시작 전 대상과 승인을 확인한다.
5. 외부 HTTPS와 관리자, 버전 확인 후에만 claim한다. 출시 전 테스트 후 같은 이미지의 승인 파일을 원자적으로 교체한다. 외부 화면과 세션 API 실패 시 비공개로 되돌린다. 이후 5분 주기 HTTPS/세션 점검과 완료 수수료 조회가 대표실에 기록된다. 집계 실패 시 마지막 금액이 유지되므로 상태 메시지를 함께 본다. 금액은 계약상 완료 수수료 합계이며 실입금 증빙과 다르다.

## 복구

실행 중단 시 무조건 재시도하지 않는다. 인수 기록과 실제 공개 상태를 대조한다. 의심스러우면 DSM 프록시를 먼저 비활성화하고 worker부터 중지한다. 이미지 준비 중 실패는 이전 Compose 및 환경 설정이 있으면 복원을 시도한다. 운영 데이터는 삭제하지 않는다. 배포 전 DB 백업과 복구 절차 검증이 필요하다. 대표실은 프론트와 백엔드 커밋을 역순으로 되돌리고 신규 테이블은 유지한다.
