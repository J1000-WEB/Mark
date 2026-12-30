# MARK 프로젝트 — Claude 작업 가이드

이 문서는 Claude(Cowork/Chat/Code)가 MARK 프로젝트에서 작업할 때 참고하는 컨텍스트입니다.
코드만 봐서는 알기 어려운 "왜 이렇게 만들었는지", "무엇을 다시 시도하면 안 되는지",
"이미 있는 걸 또 만들지 않도록" 하는 정보를 담아둡니다.

> 최종 갱신: 2026-09-17 — 파워오토메이트 로그인 분리, 스케줄 재조정, 면세 수량분할 버그수정
> 반영 (그 이전: 새벽자동화 세션 노트 + 기존 90여개 버전노트(MARK 4.74~6.66) 통합본)

---

## 프로젝트 개요

- **MARK**: 패션 브랜드(General Idea, comp_cd=GI001) 매출/재고 분석 대시보드
- Next.js 14 / TypeScript / Tailwind / Google Sheets API, Vercel 배포 (`mark-khaki.vercel.app`)
- 배포: GitHub push → Vercel 자동 배포
- 담당자(소천님)가 매장 운영+데이터 분석 겸임, 이사님이 VMD/재고 쪽 별도 대시보드(`gi-board`) 운영
- 판매데이터 원칙: **가능하면 실제 판매금액/실제 판매가 기준으로 계산, 정가×수량 추정 금지**
  (기본판매가는 표시용일 뿐 계산에 쓰지 않음 — MARK 6.0 데이터사전에서 확립된 원칙)

## ⚠️ 중복 구현 주의 — 같은 일을 두 곳에서 하고 있을 수 있음

새벽 자동화 세션(erp-agent, 로컬 PC에서 Node.js+AutoIt으로 동작)을 만들면서, **대시보드
자체에 이미 있던 기능과 독립적으로 겹치게 재구현한 것들**이 있습니다. 다음에 이 영역을
만질 때는 두 군데 다 확인하고 하나로 합칠지 검토해주세요:

| 기능 | 대시보드 내장(기존) | erp-agent 로컬 자동화(신규) |
|---|---|---|
| 위탁샵(한컬렉션/면세/무신사) 원본→업로드 형식 변환 | `lib/consignmentUpload.ts`, `/consignment-upload` 페이지(수동 드래그앤드롭) | `build-inshop-upload.js`(새벽 무인 자동 다운로드+변환) |
| 한컬렉션 칼라코드 자동수정(풀네임→코드) | `tryAutoFixBarcode()` in consignmentUpload.ts, `COLORCODE` 시트(INSHOP 스프레드시트, 라이브) 참조 | `fixFullColorNameToCode()` in build-inshop-upload.js, 81개 코드 **하드코딩**(라이브 시트 아님) |
| 스타일별채널별(PIP) 대용량 업로드 | `InventoryDashboard.tsx`의 브라우저 업로드(수동) | `upload-style-channel-sheet.js`(새벽 무인) — 둘 다 `/api/upload-style-channel-sheet` 같은 API 호출 |

두 자동수정 로직이 서로 다른 소스(라이브 시트 vs 하드코딩)를 쓰고 있어서, **COLORCODE 시트가
바뀌면 하드코딩된 쪽은 안 따라감** — 나중에 하나로 합치거나 라이브 시트를 읽도록 통일하는 게
좋습니다.

## 인샵매출업로드 원본 파일 형식 (한컬렉션/면세/무신사) — 실측 확정

`lib/consignmentUpload.ts`와 `erp-agent/convert-maechul-to-upload.js` 양쪽에서 독립적으로
확인한 내용이 서로 일치함(교차검증됨):

- **한컬렉션** (`매출일보_YYYYMMDD_HHMMSS.xls`, 구형 xls): 헤더가 고정 행이 아니라
  "판매일자"+"매입거래처" 텍스트로 검색해서 찾아야 함(보통 9~10번째 줄). D열=판매일자,
  K열=매입거래처상품코드(밑줄 뒤 제거해서 바코드로), Q열=실판매가, R열=판매수량.
  **K열이 비어있는 행이 많을 수 있음**(최근 export에서 확인, 38/181건만 채워짐) — 이 경우
  스타일+칼라+사이즈(각각 별도 컬럼)를 조합해서 바코드를 직접 만들어야 함. 사이즈 값에
  앞자리 0 패딩 있음("00S", "0XL") — 제거하고 사용.
- **칼라명 공백·잘림(2026-11-23)**: 한컬렉션이 `SBE3U08009ASH KHM`(ASH KHAKI가 잘림 + 사이즈 M)처럼 줄 때가 있음 → `lib/barcodeFix.js` `fixFullColorNameToCode`가 공백을 먼저 지우고,
  새 `fixTruncatedColorName`이 실제 바코드 목록(data/barcodeMaster.json)의 같은 스타일(앞 10자) 바코드를 [사이즈][칼라]/[칼라][사이즈]로 풀어 "칼라명 앞 3자↑ + 사이즈"로 딱 하나 맞으면 바꿈(→ SBE3U08009MAK).
  신품번(G…, 스타일 9자)도 같은 문제(GF7LKC503DARK NAM → GF7LKC503DNM, DEEP BL·MELANGE GR·DARK BR 등): 목록에 같은 스타일이 없으면 칼라명 앞부분이 칼라코드 하나로만 이어질 때 신품번 스타일+칼라+사이즈/구품번 스타일+사이즈+칼라로 만듦.
  꼬리가 이미 정상이면 안 건드림. 11/9~11/22 확인필요 17줄 전부 수정·목록 일치, 정상 936줄은 하나도 안 바뀜(검증). 대시보드 consignmentUpload.ts(한컬렉션·용인) + PC build-inshop-upload.js 둘 다 적용(PC는 MARK\\lib\\barcodeFix.js를 require).
- **한컬렉션 수량 2↑ 분할·원본 검증(2026-12-10 소천님)**: 12/9 GF8LPT517MGXL 수량 2·40,000 한 줄 → **1장씩 ±1 줄**로 나눔(롯데처럼, PC build-inshop-upload.js + 대시보드 parseHancollection). 금액 합은 같음(ERP도 2×40,000=80,000으로 들어가 있었음).
  원본 저장 `cache/hankollection-raw_YYYYMMDD.json`(사이트 응답 그대로: sale_cnt·cur_price(판매가)·sale_amt(=판매가×수량)·dc_amt(한컬렉션 할인)·real_amt(할인 뒤)·o_price(최초가)) → `verify-inshop-upload.js`가 **원본 sale_amt 합 ↔ 업로드 ↔ ERP** 비교(원본 파일 없으면 그 자리에서 한 번 조회해 남김), 할인 합은 로그에 따로.
  **같은 날 원인 추가**: ERP는 맞았는데(12/9 109,000) 매출탭은 69,000 — PC `sync-personal-sales-sheet.js`가 한컬렉션·롯데를 캐시에서 합칠 때 **단가만 더하고 수량을 안 곱했음**(수량 2 줄이 1장 값).
  → 단가×수량으로 고침 + **ERP에 이미 있으면 ERP 금액 우선**(캐시는 ERP에 아직 없을 때만), `--inshop-only YYYYMMDD`(지난 날짜 한컬렉션·롯데를 ERP 값으로 다시 씀, run-now 허용). 8/23~12/9 수량 2↑ 있던 28일 다시 씀:
  9월~12월은 원래 ERP와 같았고(변화 0) 12/9만 +40,000. **8월 7일(8/23~31)은 시트가 예전 캐시(수량×단가, 롯데 분할 버그 시기) 값이라 ERP보다 컸음 → ERP 값으로 내려감(합 −8,977,935, 롯데)**. 8월 나머지 날짜는 안 건드림.
  **업로드 단가 = 판매가(cur_price), 할인 전**(소천님 확인: dc_amt는 점(백화점)에서 해주는 할인이라 우리 매출은 판매가로 잡힘, 한컬렉션 화면 실판매가도 할인 전 값). **real_amt 쓰지 말 것**(12/10에 잠깐 바꿨다가 되돌림). 검증 원본 = sale_amt 합.
- **무신사**: A열 정산일자(ISO)→YYYYMMDD, H열 매장명→점포코드 시트에서 채널번호 조회,
  P열 업체바코드, Q열 판매수량, R열 판매금액. "합계" 행(매장명 없음) 자동 제외.
- **면세(롯데)**: 파일에 날짜 없음 — 업로드 시 날짜 직접 지정 필요. H열=Ref No.(바코드),
  Z열=판매수량(0인 행 제외), AF열 총매출액÷수량=개당단가(0이면 10원 임의설정), 수량이
  ±1 아니면 1개 단위로 분할해서 여러 줄로 만듦.
  - ⚠️ **이 "1개 단위 분할" 규칙이 문서에는 있었는데 실제 `fetchLotte()` 코드에는 빠져있던
    적이 있었음**(2026-09-15경 발견, 이틀치 데이터가 수량 2~3인 채로 잘못 올라감 — qty×price로
    계산하면 두 배로 뻥튀기됨). `build-inshop-upload.js`와 `download-lotte-range.js` 둘 다
    수정 완료(2026-09-17) — 이제 출력되는 모든 면세 행의 수량은 항상 `1` 또는 `-1`만 나옴.
    **앞으로 이 파일들을 고칠 때, 문서에 적힌 규칙이 실제 코드에도 반영되어 있는지 이런 식으로
    다시 확인하는 습관이 필요함** (문서와 코드가 따로 노는 경우가 최소 한 번 있었음).
- **반품 부호 규칙(2026-11-02 통일)**: ERP는 수량·금액을 **따로** 표시(곱하지 않음) → 반품은 **수량 −1, 금액 −31,000**처럼
  둘 다 마이너스여야 함. 업로드 금액 부호는 원본 부호와 상관없이 **수량 부호를 따름**(`signLike()`). 예전엔 한컬렉션·용인
  반품이 금액 양수로 올라갔음. `lib/consignmentUpload.ts`(무신사/한컬렉션/면세/용인)와 `build-inshop-upload.js` 둘 다 적용.
- **면세 새벽 실패(2026-11-05~08)**: 사이트 첫 로딩("Loading resources")·조회 결과가 오래 걸려 고정 대기(2초/20초)로 끊김 + 같은 시기 비번 변경.
  → `fetchLotte`가 첫 화면 3분·아이디 칸 3분·조회 결과 3분까지 기다리고, 실패하면 브라우저 닫고 30초 뒤 처음부터 최대 3번 재시도.
  실패 시 `logs/lotte-fail-*.png/.txt`(화면 캡처), 채널 스케줄러 로그는 `logs/channel-scheduler.log`. 수동 1회 조회: `node test-lotte.js YYYYMMDD ...`(cache에 저장, run-now 허용).
  면세 비번 바꾸면 `.env`의 `LOTTE_DFS_PASSWORD` 수정 후 run-all 재시작(.env는 시작할 때만 읽음).
  **2026-12-16 소천님**: 가끔 실패하는 건(12/15·11/11 "Runtime.callFunctionOn timed out") **본인인증 화면이 가끔 떠서** — 자동 재시도 추가 안 함, **알림만**(아침 카톡 점검 ③ 롯데면세 매출 없음/② 검증 기록 없음 🚨).
  빠진 날은 소천님이 ERP에 올린 뒤 PC `sync-personal-sales-sheet.js --inshop-only YYYYMMDD`(run-now) → 매출탭 가져오기로 채움.
- **2026-12-18 소천님: 롯데면세 자동 조회 끔** — 로그인에 메일 인증이 생겼는데 그 메일이 소천님 메일이 아님 → 당분간 소천님이 ERP에 직접 업로드. PC `schedule-lotte.js`는 원래 코드를 주석으로 남기고 떠 있기만 함(다시 켜려면 주석 풀기). 아침 카톡 점검에 "롯데면세 매출 없음 🚨"은 업로드 전이면 계속 뜸.
  **2026-12-22 소천님: 인증메일 자동 읽기 준비** — 롯데 인증메일을 받을 전용 메일 = **네이버**(Gmail은 2단계 인증 없이는 앱 비밀번호를 못 만들어 포기, 네이버도 일반 비번은 IMAP 거절 → 2단계 인증 + 애플리케이션 비밀번호 "MARK", 12/22 18:45 연결 성공). 롯데 쪽 인증메일 주소는 아직 안 바꿈. PC `lotte-otp-mail.js`(패키지 없이 tls IMAP, .env LOTTE_OTP_MAIL_HOST=imap.naver.com:993, EXAMINE 읽기 전용, `waitForLotteCode({since})` = 요청 시각 이후 롯데/인증 메일에서 4~8자리 번호, 15초마다 최대 4분) + 시험 `test-lotte-mail.js`(run-now 허용, logs/lotte-mail.log).
  계정 .env `LOTTE_OTP_MAIL_HOST`·`LOTTE_OTP_MAIL_USER`(아이디만)·`LOTTE_OTP_MAIL_PASS`(앱 비밀번호, 소천님 입력). 남은 일: 주소 바꾼 뒤 인증 화면 캡처 → fetchLotteOnce에 "이메일인증대상자" 감지·번호 입력 넣고 schedule-lotte.js 주석 풀기.
  **2026-12-23 소천님: 롯데 자동 조회 다시 켬(새벽 2시)** — 인증메일은 롯데 → Gmail(generalideadfs) → **네이버로 전달**(Gmail 설정 "수신 메일 사본 전달", 배너 "7일 후 알림 중지"는 안내 배너일 뿐 전달은 계속됨).
  PC `build-inshop-upload.js` fetchLotte: 로그인 Enter 직후 **브라우저 확인창(alert)** "Email 인증 대상자입니다. 인증을 진행합니다." → `page.on("dialog")`를 페이지 만들자마자 걸어 바로 확인(열려 있으면 페이지 조작이 전부 멈춤 = 12/15 "Runtime.callFunctionOn timed out"과 같은 증상)
  → 인증 창 `CO010101P08_EmailAthnt`(칸 `edt_athntNo`, 버튼 `btn_save` "인증하기") → `waitForLotteCode`(확인창 30초 전 이후 메일, 이미 쓴 번호는 logs/lotte-used-codes.json으로 건너뜀, 최대 8분 — 실제론 메일 15초~1분 뒤 도착) → 입력·인증하기.
  **메뉴 이름이 "매출재고현황조회"로 바뀜**: 검색어는 그대로 "매출재고조회"(소천님), 검색 결과 줄(frameTop grd_searchMenu gridrow, 글자 "MD(상품) > 매출재고현황조회 >")을 눌러 진입(Enter 두 번은 상품재고기준관리가 열렸음). 나머지(날짜·SKU·원화·조회·inqrySrmSalesStck 응답)는 예전 그대로.
  12/22 시험: 155줄·127장·4,927,218원 = ERP 수동 업로드와 원 단위 일치. 단계 기록 `logs/lotte-run.log`, 인증·메뉴 화면 `logs/lotte-auth-*`, 시험 1회만 `node test-lotte.js YYYYMMDD --once`(다시 시도할 때마다 인증메일이 와서).
  **2026-12-21**: `sync-personal-sales-sheet.js`가 예전엔 argv[2]만 날짜로 봐서 `--inshop-only 20261218`(옵션 먼저)이면 **어제 날짜로 돌았음** → 날짜를 아무 위치에서나 읽게 고침. 또 --inshop-only는 ERP 매출이 0이면 시트를 안 건드림(수동 입력 값 보호).
  12/18·19·20 롯데 3일치(4,709,563·4,150,348·4,119,599) 개인시트 = ERP, 9:20 PIP 보관도 반영 확인.
  9:17 개인시트 동기화 뒤에 올렸으면 PC run-now `sync-personal-sales-sheet.js --inshop-only YYYYMMDD` → POST `/api/sales-summary-drive-import`로 매출탭에 넣음(12/18 이렇게 12/17 3,688,818원 반영).
- **신라면세(위탁, 채널 91003, 2026-11-20 입점)**: 신라 SRM(www.shillasrm.com) 직접 조회 `erp-agent/fetch-shilla.js`(Fiddler 캡처로 확인, 브라우저 없음).
  로그인 = GET /login.do(_csrf·_passwordSalt) → POST /loginProcess.do(pro_cls=2·company=Y1D0·type=2, 비번 = base64(SHA512(salt + base64(SHA512(pw)))))
  → /afterLoginOK.do(새 _csrf) → /mbpf.do(x-mbpf-token). 판매 = POST /ui/sp/external/sales/findListSaleResultDate.do(menucode SDEK00010, i_kukla 01 서울점, 일자별).
  계정 `.env` SHILLA_SRM_USER / SHILLA_SRM_PASSWORD(소천님 입력). 매장은 01 서울점 하나.
  업로드 변환(소천님 결정): **ref_no = 바코드 그대로**(GF7LKC501 + CH 칼라 + M 사이즈), 금액 USD → **1달러 1,350원**(`SHILLA_USD_KRW`),
  롯데처럼 1장씩 ±1 줄·개당 단가, 수량 0 줄 제외. 스케줄 `schedule-shilla.js`(1·2시, 캐시 cache/shilla_YYYYMMDD.json) → merge-inshop CHANNELS에 추가 → 2:20 ERP 업로드에 같이 들어감.
  수동: `node fetch-shilla.js YYYYMMDD [--cache]`(원본 cache/shilla-raw_*.json). run-now 허용.
- **팩토리아울렛 용인점(42005) 자동화(2026-11-20)**: 매장은 비즈패션(BizFashion, ebizway) 프로그램 → Fiddler로 확인한 서버 요청을 `erp-agent/fetch-yongin.js`가 직접 보냄.
  POST https://svcbfnet71.ebizway.co.kr/Account/GetPublicKey(RSA 키·쿠키) → /Account/UserLogin(comcd=10336, usrid·passwd를 RSA PKCS1로 암호화 base64, 응답 "True")
  → /api/Data/Stream(헤더 comcd·usrid, mapinfo `SelectShop/MapSelectShop160.GetDataVertical_260930` "판매 현황", 매입처코드=아이디, ndjson 한 줄=전표·스타일).
  STYLECODE는 정산서 엑셀 "스타일"과 같은 값(칼라 풀네임·구품번 순서) → 대시보드 **POST `/api/consignment-convert`**(시트 안 씀)가 수동 업로드와 같은 `parseFactoryYongin`
  (라이브 COLORCODE·바코드 목록)으로 바꿔 돌려줌(11/18 캡처 17줄 시험: 15건 칼라·순서 자동수정, 수동과 동일). 계정 `.env` YONGIN_BF_USER / YONGIN_BF_PASSWORD.
  스케줄 `schedule-yongin.js`(1·2시, cache/yongin_YYYYMMDD.json) → merge-inshop → 2:20 ERP. 수동 `node fetch-yongin.js YYYYMMDD [--cache]`. **자동 돌기 시작하면 아침 수동 용인 업로드는 중복이라 그만.**
- **인샵 업로드 검증(2026-11-20)**: `erp-agent/verify-inshop-upload.js`(스케줄 `schedule-inshop-verify.js` 2:45·9:40, 어제 매출) — 채널·매출일별
  ① 원본(신라 USD×환율 합·용인 실판매금액 합, cache/*-raw_*.json — 자동 조회도 원본을 남김) ② 업로드 파일(cache/<채널>_*.json Σ 단가×|수량|)
  ③ ERP(웹 ERP `/GI/SL/SL1010/getMainDetailList.do` 매장·일자 SALES_TAMT·SALES_QTY) 비교 → 일치/변환 불일치/ERP 미반영/ERP 불일치.
  결과는 logs/inshop-verify.log + 대시보드 POST `/api/inshop-verify`(`lib/inshopVerify.ts`, MARK_DB `인샵업로드_검증`, 안 맞으면 Resend 메일 → sjc@generalidea.co.kr만, env INSHOP_VERIFY_EMAIL_TO). GET = 최근 7일.
  매출탭 배너(`SalesRefreshBanner` 아래 `InshopVerifyNotice`)에 가장 최근 매출일 결과 — 안 맞으면 빨간 "인샵 업로드 확인필요!!!", 맞으면 초록 한 줄.
  한컬렉션·롯데는 원본 합계가 없어 ②③만. 수동: `node verify-inshop-upload.js YYYYMMDD [--no-post]`(run-now 허용).
  **2026-11-24**: 9:40에 안 맞으면 18시까지 20분마다 다시 확인(올리지 않고 확인만, 전부 일치하면 그때 기록 → 배너 초록, 메일 재발송 없음).
- **ERP 업로드 재시도(2026-11-24)**: 11/24 2:20 로그인창이 로딩만 돌다 150초 넘겨 실패 → 그날 인샵매출 ERP 미반영(소천님이 아침에 직접 올림).
  `sgerp-login.au3`는 준비 안 되면 ERP를 껐다 켜며 3번까지 기다리고(실패 화면은 바탕화면 디버그_ERP업로드_로그인실패_*.png), `schedule-sgerp-upload.js`는 실패 시 10분 뒤 다시(하루 3번).
  원격 1회 실행: erp-agent에 `run-erp-upload-now.txt` 파일을 만들면 1분 안에 실행(자동 재시도 없음, 화면·키보드를 씀 — 근무 중엔 소천님께 먼저 확인).
- ⚠️ device_commit_files는 같은 stagedPath(outputs 파일명)로 두 번째 커밋하면 **예전 내용을 쓰는 경우가 있음** → 고친 파일은 새 이름(예: sscu-v3.js)으로 복사해서 커밋.
- ⚠️ **PC .js를 고치면 run-all이 바로 전부 재시작됨**(파일 감시) → 2026-11-23 9:37 build-inshop-upload.js 커밋으로 월요일 9:20 보관(11/20)·9:30 주간데이터 대기 작업이 끊김(run-now로 다시 돌림). **새벽 0~4시·아침 9:15~9:50엔 PC .js 커밋 금지**, 급하면 끝난 뒤에.
- ⚠️ PC 파일 commit 후엔 반드시 다시 stage해서 cmp — 2026-11-20 schedule-style-channel-upload.js가 **예전 버전(6,990바이트)으로 덮어써진 채** 15분 있었음(바로 복구).
- ⚠️ **무신사는 2026-08-30부로 완전자동화 중단**. 자동화 접근을 비정상 접근으로 감지해서
  능동적으로 비밀번호+OTP를 초기화시킴(파트너 어드민 보안경고 메일까지 옴). **다시 시도하지
  말 것** — 계정 보안 문제로 번질 위험. 필요하면 대시보드의 수동 업로드 페이지 이용.
- **무신사 반자동 업로드(2026-11-24, `erp-agent/watch-musinsa.js`, run-all 라벨 "무신사")**: 무신사 사이트는 **소천님이 직접** 로그인해서 정산 파일(`pos_purchase_settlement_*.xlsx`)만 받음 —
  보안을 피해 사이트에 자동 접속하는 방식(창 띄우기·로그인된 창 조작 포함)은 소천님이 원했지만 **만들지 않기로 함**(무신사가 자동 접속을 명시적으로 막은 상태).
  스크립트는 다운로드 폴더만 15초마다 봄 → 대시보드 POST `/api/consignment-convert` {channel:"musinsa"}(parseMusinsa·라이브 점포코드) → **중복 확인**:
  ① `logs/musinsa-uploaded.json`(올린 줄 키 = 정산일자·매장번호·영수증번호·일련번호·바코드·수량·금액, 매장·날짜별 올린 합계)에 있는 줄은 뺌
  ② 남은 매장·날짜마다 웹 ERP(SL1010) 매출이 "자동 업로드 기록"과 다르면(손으로 이미 올림 등) 그 매장·날짜는 안 올리고 알림·대시보드 검증에 "중복 의심(안 올림)".
  올릴 줄은 `cache/musinsa-uploads/인샵매출_무신사_*.xlsx`(바탕화면 아님 — 새벽 2:20이 이름순 최신 `인샵매출*.xlsx`를 집으므로 `_무신사`가 거기 있으면 매일 중복됨)
  → `sgerp-login.au3 <파일>`(인자 있으면 그 파일, 없으면 예전처럼 바탕화면 최신). ERP가 켜져 있으면 닫을 때까지 최대 30분 기다림(au3가 끝나면 ERP를 끄므로).
  업로드 뒤 ERP 재조회로 확인 → 기록 저장 + `/api/inshop-verify`(name 무신사). 9:15 이후면 개인시트 동기화 → 매출탭 가져오기 → PIP 다시 받기 → 보관(그 날짜들), 9:15~10:00은 10:00까지 기다림.
  화면 알림은 AutoIt 한 줄 MsgBox. 처음 켤 때 다운로드 폴더에 있던 무신사 파일은 전부 건너뜀(`logs/musinsa-seen.json`). 수동: `node watch-musinsa.js --file 경로 [--dry]`.

- **무신사 정산 파일 자동 받기(2026-12-24 소천님, 담당 MD 확인 받음 — 8/30 OTP 자동화 금지를 이 방식으로 대체)**: PC `erp-agent/fetch-musinsa.js` — 보통 크롬 창(봇 감지 숨기기 설정 안 씀),
  로그인 `partner-sso.one.musinsa.com/oauth/login?clientId=MUSINSA_PARTNER…` → 2차 인증 **이메일** 탭 → [인증번호 받기] → "전송되었습니다" 확인창 닫기 → 네이버 메일함(LOTTE_OTP_MAIL_*, `lotte-otp-mail.js` `waitForMailCode` match /musinsa|무신사/, 쓴 번호 logs/musinsa-used-codes.json)에서 번호 → `input[name=code]` → [인증하기]
  → "새로운 보안 기능 공지" 확인창 닫기(안 닫으면 그 뒤 마우스 입력이 멈춤 — 메뉴는 화면 조작 대신 주소로) → **`partner.musinsa.com/account/offline-daily`**(정산 > 오프라인 판매분매입 일일 정산 내역, 안은 bizest `stt01` 프레임) → 정산일자 `S_SDATE`·`S_EDATE` = 그날 → [검색] → [자료 다운로드] = `pos_purchase_settlement_*.xlsx`
  → **다운로드 폴더** → 기존 `watch-musinsa.js`가 변환·중복 확인·ERP 업로드(이미 올린 줄은 빠짐). 스케줄(`schedule-style-channel-upload.js`) **매일 23:30 그날 정산**, 성공 표시 `logs/musinsa-auto-ok-YYYYMMDD.txt` 없으면 **다음 날 7:00 `--retry`**. 실패·재시도 성공은 텔레그램(notify "digest" = 소천님 1:1).
  `.env` MUSINSA_USER_ID(또는 MUSINSA_USER)·MUSINSA_PASSWORD. 수동: `node fetch-musinsa.js YYYYMMDD [--test(시험 폴더 cache/musinsa-download-test, ERP 안 감)] [--inspect]`(run-now 허용), 단계 기록 `logs/musinsa-run.log`·`logs/musinsa-*.png/json`.
  12/24 시험: 12/23 8건 = 소천님 전날 업로드 기록(송도 2장 116,000·홍대 1장 62,000·대구 3장 227,000)과 같음, 약 50초.
  **2026-12-28 23:30 실패 → 강제 공지 자동 처리(2026-12-29 소천님)**: 로그인 뒤 `partner/notice/detail?NOTICE_NO=2865`("[MFS] 반품비 정산 오류…", "인증이 완료되지 않은 업체는 … 파트너 사용이 제한")로 강제 이동돼 정산 화면이 막힘(소천님이 직접 체크칸 + [확인]으로 풂).
  → `goSettlement`가 공지 화면이면 `handleForcedNotice`: 내용 저장(logs/musinsa-notice-<번호>-*.txt/png) → 체크칸 전부 체크 → 맨 아래 [확인/인증/동의/완료] 버튼(목록·닫기·취소 제외) → 정산 화면 다시(최대 3번), 공지는 번호별 한 번만 텔레그램(digest)으로 제목·사용제한·본문 요약 공유(logs/musinsa-notices.json). 버튼 못 찾으면 실패 + "직접 확인 필요" 알림.
  **2026-12-25 23:30 실패 → 고침**: [검색] 뒤 정산 화면 안쪽 프레임이 새로 떠서 예전 프레임으로 [자료 다운로드]를 누르다 "Attempted to use detached Frame". → 누르기 직전에 프레임을 다시 찾고, 정산일자가 기본값(최근 7일)으로 풀려 있으면 다시 넣고 검색, 최대 3번. 같은 날 23:46 `--test` 성공(20건, 소천님 수동 업로드 7개 매장 수량·금액과 같음).

## 새벽 자동화 파이프라인 (`erp-agent/run-all.js`, 로컬 PC 전용, 대시보드 코드 아님)

한 CMD 창에서 아래 작업들이 동시에 돌아갑니다 (`run-all.bat`로 실행). **PC 설정 필수**:
설정 → 전원 및 절전 → "화면"을 **"안 함"**으로 (모니터 절전 걸리면 AutoIt 자동화가 새벽에
실패함 — 여러 번 겪은 문제, 지금은 스크립트 자체에도 화면 깨우기 트릭 넣어뒀지만 근본
해결은 절전 자체를 끄는 것).

> ⚠️ 2026-09 중순 스케줄 재조정: 파워오토메이트가 기존 시간대(2:50)에 유독 잘 안 되는
> 문제 때문에 시간을 앞당기고 하루 두 번 시도하는 구조로 바뀜.

| 라벨 | 시각 | 파일 | 설명 |
|---|---|---|---|
| 재고/매출 | 상시(00:30~09:30 제외) | `run-loop-interval-quiet.js` | 매장 미운영 시간엔 갱신 안 함 |
| 목표 | 매주 월요일 | `run-monday-schedule.js` | |
| 한컬 | 1시 | `schedule-hankollection.js` | |
| 면세 | 2시 | `schedule-lotte.js` | 00~02시는 정기점검으로 확실히 안 됨(확인됨) |
| 병합 | 1:15, 2:15 | `merge-inshop.js` | 채널 끝난 뒤 여유 두고 파일 갱신 |
| ERP | **2:20** | `schedule-sgerp-upload.js` → `sgerp-login.exe` | AutoIt, ERP 로그인+매출업로드+저장, **끝나면 ERP 항상 종료** |
| ERP끄기 | **2:25** | `schedule-erp-force-close.js` | 안전장치(강제종료, taskkill) |
| PA 1차 | **2:27** | `schedule-power-automate.js` → `login-then-pa.au3` | 로그인전용(`sgerp-login-only.exe`)으로 ERP 로그인 → 성공 확인되면 PA 실행 |
| 중간정리 | **3:33** | `schedule-cleanup.js` → `cleanup-simple.au3` | 크롬/엑셀/ERP 강제종료(PIP 체크 없이 단순 종료 — PA 2차 시도 전 초기화) |
| PA 2차 | **3:35** | `schedule-power-automate.js` → `login-then-pa.au3` | 1차랑 동일 스크립트, 재시도 |
| PIP | **4:50** | `schedule-style-channel-upload.js` | 스타일별채널별 업로드 + 재고이력 저장 |
| PIP 직접조회 | **6:00** | `schedule-style-channel-upload.js` → `fetch-pip-direct.js` | ERP 화면·PA 없이 서버에 직접 조회(아래 섹션). 4:50 업로드 성공했으면 비교만, 실패면 직접 받은 파일로 업로드 |
| 최종정리 | **4:55** | `schedule-cleanup.js` → `cleanup-4-30.au3` | PIP파일 있는지 확인 후 필요시 엑셀 저장 + 크롬/엑셀/ERP 종료 |

> **2026-11-17 파워오토메이트 중단**(소천님 결정): 11/12부터 PA PIP 파일이 직접 조회보다 약 2,500행 적었음(직접 조회는 매일 15,297행 일정).
> 이제 PIP = `fetch-pip-direct.js --force`가 **3:00 조회+업로드**, 실패 시 4:50·6:00 재시도(그날 `logs/pip-upload-ok-YYYYMMDD.txt` 있으면 건너뜀).
> **2026-11-19 9:30 다시 받기 추가**(`PIP_REFRESH_TIMES`): 무신사·용인 등 위탁 매출을 아침에 ERP에 수동 업로드 → 9:30엔 들어와 있으니 성공 기록과 상관없이
> 한 번 더 조회+업로드(어제 기준, PIP 시트·Daily_Sales_History 갱신). 업로드 중 몇 분은 PIP 시트가 다시 만들어지는 중.
> `schedule-power-automate.js` RUN_TIMES·`schedule-cleanup.js` CLEANUP_JOBS는 비움(주석으로 남김), 4:50 PA 파일 업로드(runUpload)도 안 씀.
> 아래 표의 PA 1차/중간정리/PA 2차/PIP 4:50/최종정리 줄은 예전 기록.

> 2026-11-04 변경: 하루 첫 ERP 실행(2:20)엔 자동 업데이트 때문에 60초 안에 로그인 준비('sjc')가 안 돼 업로드가 실패한 날이 있음
> → `sgerp-login.au3` 대기 150초 + 5초마다 로그인창 핸들 다시 찾기, 실패는 종료코드 1(예전엔 실패도 0). 스케줄러는 AutoIt이 있으면
> **.au3를 직접 실행**(exe 재컴파일 불필요). 그래서 ERP끄기 2:22→2:25, PA 1차 2:25→2:27.
> 같은 날 PA가 "홈" 화면(일반 창)으로 열려 흐름을 못 찾음 → `login-then-pa.au3`가 검색 전에 왼쪽 "흐름" 메뉴(창 왼쪽 위에서 33,160px)를 먼저 클릭.

`schedule-cleanup.js`는 위 두 정리(3:33/4:55)를 시각별로 다른 스크립트로 실행하도록
하나로 통합되어 있음(`CLEANUP_JOBS` 배열). `schedule-power-automate.js`도 PA 1차/2차를
하나의 스케줄러가 `RUN_TIMES` 배열로 관리함.

### ERP 업로드 (`sgerp-login.au3`, 매출데이터 업로드용) 핵심 교훈

- ERP(MiPlatform320U.exe)는 **윈도우 프로그램**이라 브라우저 자동화가 아니라 AutoIt으로 진짜
  창 클릭/타이핑을 흉내냅니다.
- **비밀번호 칸은 클릭하면 안 됨** — 앱이 뜨고 준비되면 자동으로 그 칸에 포커스가 가있어서,
  클릭하면 오히려 방해됨. "아이디 칸에 'sjc' 나타날 때까지 대기 → 클릭 없이 바로 타이핑" 방식.
- 사무실 PC에서는 `ControlClick`/`ControlSend`(메시지 기반 자동화)가 막혀있어서, `Send()`(진짜
  키 입력 흉내)만 동작함 — 보안 프로그램이 메시지 기반 입력을 차단하는 것으로 추정.
- `#32770`(표준 대화상자 클래스)은 여러 창이 걸릴 수 있어서, 실제 크기/컨트롤로 진짜 로그인창을
  찾는 `_FindRealLoginWindow()` 함수를 씀. **이 로그인창 찾기가 45초를 다 기다려도 가끔(매일은
  아님) 실패하는 간헐적 문제가 있어서**, 실패하면 프로그램을 강제종료 후 재시작해서 한 번 더
  시도하는 재시도 로직(최대 2회)을 추가함.
- 성공/실패 상관없이 **`OnAutoItExitRegister`로 ERP를 항상 종료**시킴 — 파워오토메이트 로그인
  단계와 겹치지 않게 하기 위함.
- 무인 실행 대비: 모든 `MsgBox`에 10초 타임아웃 있음(안 그러면 새벽에 팝업 뜬 채로 영원히 멈춤).
  단, 이 팝업들은 `sgerp-login.exe`(매출업로드용)에만 있고, `sgerp-login-only.exe`(아래
  참고)에는 아예 없음(무인 실행 시 방해되면 안 되어서).

### ⚠️ 파워오토메이트 자체 로그인이 새벽에 실패하는 문제 → 로그인 분리 방식으로 전환

파워오토메이트 흐름(`erp_daily`) 자체에 "ERP 켜고 로그인하는" 단계가 내장되어 있었는데,
새벽에 그 단계에서 키보드 입력이 잘 안 먹혀서 ERP 창만 켜진 채로 멈추는 문제가 반복됨
(모니터 절전/화면잠금은 원인이 아니었음 — 확인함). 근본 원인은 못 찾았지만, **PA 자체의
자동화보다 우리 AutoIt 로그인이 훨씬 안정적**이라 이렇게 우회함:

1. **`sgerp-login-only.au3`**(→ `sgerp-login-only.exe`로 컴파일): `sgerp-login.au3`에서
   로그인 부분만 떼어낸 버전. **ERP를 끄지 않고 로그인된 채로 남겨둠**(PA가 이어받아야 하니까).
   팝업 없음, 성공 시 종료코드 0.
2. **파워오토메이트 흐름(`erp_daily`) 자체에서 "ERP 켜고 로그인" 단계는 사용자가 PA
   스튜디오에서 직접 제거**함 — 로그인은 이제 우리 쪽에서 미리 해두는 걸 전제로 함.
3. **`login-then-pa.au3`**: `RunWait`로 `sgerp-login-only.exe` 실행 → 종료코드 0(성공)
   확인되면 → 이어서 파워오토메이트 실행. 실패하면 PA는 아예 안 켜고 멈춤.

### 파워오토메이트 실행 자동화 (`run-power-automate.au3` / `login-then-pa.au3` 공통 로직) — v3

- Power Automate Desktop은 **스토어 버전**이라 `shell:AppsFolder\Microsoft.PowerAutomateDesktop_8wekyb3d8bbwe!PAD.Console`로 실행.
- **v1**: `.url` 바로가기 방식 → "외부 원본에서 실행" 확인팝업(Enter도 안 먹힘) 문제로 폐기.
- **v2**: 앱을 직접 열어서 `WinMove`로 항상 같은 좌표로 강제 이동한 다음 상대좌표로 클릭 →
  창이 실제로 뜨는 위치가 매번 다를 수 있다는 게 확인되어 폐기.
- **v3(현재)**:
  1. 창을 특정 좌표로 옮기지 않음 — **최대화만** 시킴(→ 나중에 이것도 문제로 확인, 아래 참고).
     대신 **실행할 때마다 `WinGetPos`로 실제 창 위치를 직접 확인**해서 그 기준으로 상대좌표
     계산 (어느 모니터에 뜨든 정확).
  2. 목록에서 위치(몇 번째 줄)로 흐름을 찾지 않고, **화면 오른쪽 위 "검색"창에 흐름 이름을
     입력해서 필터링**한 다음 클릭 — 다른 흐름이 추가되거나 순서가 바뀌어도 항상 정확.
  3. **`WinSetState(@SW_MAXIMIZE)`로 직접 최대화시키는 동작 자체가 파워오토메이트(WPF 기반)
     앱을 "이 Visual이 PresentationSource에 연결되지 않았습니다"라는 내부 오류로 죽이는
     원인으로 확인됨** — 그래서 프로그램으로 최대화 안 시키고, **사용자가 미리 손으로
     한 번 최대화해두면(PA가 마지막 창 상태를 기억함) 계속 최대화된 채로 뜨는 걸 이용**함.
  4. **"실행" 버튼을 앱 안에서 클릭해도 "외부 원본에서 다음 흐름을 실행하려고 합니다 —
     계속/취소" 확인 팝업이 여전히 뜸**(이 흐름 자체가 "외부에서 가져온 것"으로 등록되어
     있어서 실행 방식과 무관하게 뜨는 것으로 추정 — v1에서 없애려던 게 애초에 불가능했던
     것). 그래서 피하려 하지 않고, **뜨면 팝업 크기 비율로 "계속" 버튼 위치 계산해서 클릭**하는
     방식으로 처리(8초 안에 안 뜨면 그냥 넘어감).
  5. **디버그용 스크린샷**: 스크립트 끝에 `_ScreenCapture_Capture()`로 바탕화면에
     `디버그_PA실행_날짜시간.png` 저장 — 화면을 읽기만 하는 거라 PA 실행을 방해하지 않음.
     새벽에 뭐가 문제였는지 다음날 아침에 확인 가능.

## ERP 직접 조회 (MiPlatform 서버 통신, 2026-11-04) — PA 대체 진행 중

- GENERAL ERP 화면(MiPlatform320U)은 결국 `http://gierp.sgerp.com/*.do`에 요청을 보내 데이터를 받음 → Fiddler 캡처로 형식을 풀어서
  Node에서 화면 없이 같은 요청을 보냄. `erp-agent/erp-mi.js`(인코더/디코더), `erp-mi-client.js`(로그인+호출).
- 형식: 본문 `ff ad` + zlib. 변수 블록 + 데이터셋(열 정의 + 행). **행 안의 값은 열 정의 순서가 아니라 열 이름 정렬순**(이걸 몰라서
  처음엔 값이 밀려 보였음). 캡처된 요청 168개를 다시 만들어서 바이트까지 동일한 것 확인.
- 로그인: GET `/getIP.jsp`(쿠키) → `commonList.cod` dbConnect → `/common/Login.do`(inDataSet comp_cd/login_id/login_pw).
  계정은 `.env`의 `ERP_MI_USER`/`ERP_MI_PASS`(없으면 `ERP_USER`/`ERP_PASS`).
- 화면별 서비스: PIP = `/bu/bust/Bust0120.do` mainList(BUSTZZ0120, 칼라사이즈 약 4분, outDs1=데이터 625열·outDs2=채널 119개),
  채널 목표대비 판매현황 = `/bu/busa/Busa0010.do` getMainList(BUSLSH0010), 채널매출 객단가 현황 = `/bu/slsh/Slsh0180.do` getMainList(BUSLSH0180).
  화면 정의 XML은 `http://general.sgerp.com/mi/web/BU/...xml`(그리드 머리글 등).
- `fetch-pip-direct.js`: PIP를 직접 조회해서 ERP "엑셀 내려받기"와 같은 모양(헤더 3줄+데이터+합계, 624열)으로 저장 → 기존
  `upload-style-channel-sheet.js`로 업로드. 2026-11-04 실제 PA 파일과 대조: 헤더 100% 동일, 15,297행 중 15,014행 완전 동일(나머지는
  조회 시각 차이로 그날 매출만 다름). 년도는 올해 포함 4개(F,E,D,C = 2026~2023, 코드 = 'A'+(연도-2021)).
- 시험 운영: 매일 6:00, PA 결과가 있으면 비교 로그만(`logs/pip-direct.log`), 없으면 직접 조회 결과로 업로드. 며칠 잘 되면 PA 제거 예정.
- 매출 DB 탭(`fetch-sales-direct.js`, 2026-11-07 v2): 구글시트 "📊 매출 통합 대시보드 2026 (NEW)"(108wwLr…)의 PA 붙여넣기 탭을 직접 채움.
  - 일간(매일 6:10, **실제로 씀**): 일_전일(어제)·일_전주(8일 전)·일_전년(1년 전 오늘) = Busa0010, 객_전일·객_동요일 = Slsh0180.
  - 주간(월 6:15)·월간(1일 6:20)도 2026-11-07 비교 확인 후 **실제로 씀**(`schedule-style-channel-upload.js`의 WEEKLY_WRITE/MONTHLY_WRITE).
    비교 결과: 전주 탭은 10/25(일) 값과 정확히 일치, 차주=+6일(이번 주 일요일) 목표 일치, 객_전주·객_전전주·전년마감 일치,
    전월마감은 목표 일치·실적만 그 뒤 늦게 들어온 위탁 매출만큼 다름. `--find-date N`으로 탭이 어느 기준일 값인지 찾을 수 있음. 주간: 전주(**월요일-8일 = 전주 일요일**, 2026-11-09 소천님 요청으로 변경 — 11/9 실행이면 11/1)·
    차주(다음 일요일=+6일)·객_전주(지난주 월~일)·객_전전주. 월간: 전월마감(지난달 말일)·전년마감(작년 이번 달 말일, 12/1 실행→2025-12-31).
    탭 이름의 (YYMM)은 안 바꿈(소천님 요청).
  - 쓰는 위치는 탭 위쪽에서 "채널명" 머리글을 찾아 PA가 붙이던 자리(일_전일 B6, 나머지 A6)부터. 목표대비 24열·객단가 21열만 지우고 씀 —
    객 탭 V·W열(년판매·성장율 수식)과 위 설명/머리글은 안 건드림. PA는 지우지 않고 덮어써서 아래에 예전 줄(합계 2개 등)이 남아 있었고,
    긴 숫자는 "#####" 글자로 붙어 있었음 → 직접 쓰기로 둘 다 해결.
  - 내보내기 규칙(PA 탭과 대조해 확인): 목표대비 매장 줄은 0→빈칸, 달성율·성장율 소수 1자리, 합계 줄=outDs(팀 합계) 맨 위.
    객단가는 목표·달성율·미달·초과율·초과금액·비교목표·비교달성율만 0→빈칸, 합계 줄 맨 아래(달성율=판매 있는 매장 평균, 초과율=초과 매장 평균).
- **주간탭 주차별 스냅샷(2026-11-13)**: Vercel 크론 `/api/auto-weekly-snapshot`(월 12:10 KST)이 9/14 이후 한 번도 안 쌓였음(수동 호출은 정상 —
  11/13 수동 실행으로 11/9 주차 저장됨). 원인 확인용으로 호출마다 MARK_DB `주간스냅샷_자동로그`(시각·호출자 vercel-cron/pc-erp-agent/manual·결과)를
  남기고, PC `schedule-style-channel-upload.js`가 월요일 6:40에 `?caller=pc-erp-agent`로 백업 호출(같은 주차는 덮어씀).
  **2026-12-15 원인 확인·수정**: 실행 기록(GET `/api/auto-weekly-snapshot?log=1`)상 11/16부터 매주 월 12:10 vercel-cron만 실패 — 크론은 배포 고유 주소(`mark-xxxx-jch-s-projects1.vercel.app`)로 들어오는데
  그 주소엔 Vercel 배포 보호(로그인)가 걸려 있어 내부 fetch가 로그인 화면 HTML(status 200)을 받음("응답이 JSON이 아님"). PC 6:40 백업은 운영 주소라 성공 → 주간 스냅샷은 매주 6:40(9:20 아침 갱신 전) 값으로만 남아 있었음.
  → `VERCEL_PROJECT_PRODUCTION_URL`(운영 주소)로 부르게 고침(auto-monthly-snapshot도 같은 방식이라 같이). 카톡 "주간 스냅샷 자동 저장 실패" 알림이 이것.
  **같은 날 주간 목표**: 저장 목표(ERP 일_전일 캡처)엔 위탁·면세·무신사·포시즌 목표가 없어 실적(인샵 포함) ÷ 목표(인샵 빠짐)로 달성률이 부풀려졌음(12/7~13주 90% → 실제 83%) →
  `getWeeklyDashboardPayload`가 목표 빈 매장만 매출탭(매출_일별_스냅샷) 일별 목표 합으로 채움(주·월 둘 다, `weeklyTargetSummary.filledFromSalesTab`). 직영 매장 목표·전 매장 실적은 매출탭과 원 단위 일치 확인. 머리글이 "무신사(송도"처럼 괄호가 잘린 매장명도 보정.
- **ONOFF 재고현황 직접 조회(2026-11-19, `fetch-onoff-stock.js`)**: 메뉴 FSDSSR0140, `/fs/dssr/Dssr0140.do` mainList, inDs(wh_cd 9001·stock_chk Y·fr_dt 오늘) →
  outDs SKU당 1줄(재고 stock_qty·할당 asgn_qty·가용(온) aval_qty·가용(오프) aval_qty_1·가용(합계) aval_qty_t·bar_cd·main_sty_cd·분류). 조회 약 10초, 재고 있는 SKU 약 1.2만.
  매일 7:00·9:40·13:00(→ 2026-12-08부터 7:00 + 9:40~18:10 30분마다, `schedule-style-channel-upload.js` ONOFF_TIMES) → 대시보드 POST `/api/onoff-stock-upload`가 **물류가용재고_스냅샷 + 온라인이관_재고_스냅샷**을 같이 갱신
  (예전엔 손으로 올린 10/28 파일이 마지막, 온라인 가용은 저장된 적 없었음). 결과 사본 `cache/onoff-stock-YYYYMMDD-HHMM.json`(14일), 로그 `logs/onoff-stock.log`.
  - **2026-12-07 ERP 물류 가용 온·오프 통합**(소천님): 예전엔 같은 재고를 가용(온)·가용(오프) 두 칸에 똑같이 보여주고 합계는 그 2배였는데, 12/7 오후부터 가용(오프)=0·가용(온)=가용(합계)로 옴
    → `/api/onoff-stock-upload`가 가용(오프) 합이 0이면 **가용(합계)를 가용(오프) 자리에 넣어 저장**(읽는 쪽은 그대로 "창고 가용"). 재고는 있는데 합계까지 0이면 저장 안 함(이전 값 유지)+알림.
    **2026-12-08 소천님: 조회 시각 7:00 + 근무 시간 9:40~18:10 30분마다(:10·:40)** — 재고MD님이 9:30쯤 출고 처리하면 가용이 바뀌는데 하루 3번만 받아 오후 출고·RT가 안 맞았음. 온라인이관_재고_스냅샷은 이제 안 씀(body.withOnline=true일 때만), 출고·RT 화면 실행 버튼 옆에 "창고 가용 ○ 기준" 표시.
    같은 날 소천님: 온·오프를 합쳐 쓰니 **온라인 이관요청 탭은 뺌**(재고CTRL INV_TABS, OnlineTransferPanel·mdTools online 코드는 남음).
  - 응답 값 타입 13(이미지 img_thn, u16 길이+바이트)을 erp-mi.js에 추가. `client.call(..., {dumpPath})`로 풀린 응답을 파일로 남길 수 있음(`--dump`).
  - **화면 정의 찾는 법**: ERP 프로그램 캐시 `C:\Users\User\AppData\LocalLow\TOBESOFT\MiPlatform320U\Cache\GENERAL_ERP_*\<모듈>\win32\<화면ID>.xml`
    (0x46바이트 뒤부터 LZSS(Okumura, 4096/18, 공백 채움)로 압축 — 풀면 화면 XML: Title·gfn_Transaction의 서비스 경로·조회 조건·그리드 열). 그 PC에서 한 번 열어본 화면만 있음.
- 원격 1회 실행: erp-agent에 `run-now.json`({"jobs":[{"script","args"}]})을 넣으면 PIP 스케줄러가 1분 안에 실행 후 삭제(허용: fetch-sales-direct.js, fetch-pip-direct.js, test-lotte.js, check-consign-dupes.js, pip-archive.js, fetch-onoff-stock.js, fetch-rt-orders.js, fetch-shilla.js, fetch-yongin.js, verify-inshop-upload.js).

## PC 데이터 서버 (2026-12-26 소천님, `MARK\mark-db\server.js`, `lib/pcDb.ts`) — 구글 시트 대신 빠르게 읽기, 시트는 플랜 B

- **왜**: 시트 한 번 읽기 0.5~3초 + 서비스 계정 하나를 모두가 같이 써서 1분 읽기 한도(429). PC는 6개월간 안 꺼졌음(소천님) → PC에 데이터를 두고 읽음.
- **길**: Cloudflare **임시 터널**(trycloudflare, 계정·도메인 없음 — 소천님이 도메인 안 사기로, 2번 선택). 12/26 시험: 회사 망 QUIC 열림, 밖에서 다시 들어오기 22~32ms.
  주소가 켤 때마다 바뀜 → PC가 서명해서 POST `/api/pc-db/register` → MARK_DB `PC_DB_연결` A2(주소·등록시각ms·저장시각·지문·버전), 10분마다 다시 등록. 25분 넘게 등록 없으면 대시보드는 바로 시트.
- **잠금**: PC .env와 Vercel의 서비스 계정 키는 **같은 계정(general-so@…)의 다른 키**(12/26 확인 — 메일 해시 같고 키 해시 다름)라 공유 비밀 불가 →
  각자 자기 개인키로 RSA-SHA256 서명, 상대는 구글 공개 인증서 `https://www.googleapis.com/robot/v1/metadata/x509/<서비스 계정>`(1시간 캐시)로 확인. 대시보드 → PC는 헤더 x-mark-auth = "시각ms.서명(METHOD 경로 시각)", 5분 안만. 등록 서명 = "register|주소|시각", sync = "sync|시각".
- **PC**: `mark-db\server.js`(127.0.0.1:18090, /ping 공개·/health·/data/:name GET/PUT 잠금, 데이터 = mark-db\data\<이름>.json.gz, 기록 mark-db\logs\server.log, cloudflared = erp-agent\tools\cloudflared.exe).
  `schedule-style-channel-upload.js` `ensurePcDb` 1분마다: 안 떠 있으면 **따로(detached)** 띄움(run-all 재시작과 무관), server.js 파일 시각이 바뀌면 다시 띄움, 30분마다 POST `/api/pc-db/sync`(시트 → PC).
- **1단계 데이터 = 매출탭 일별 매출**(`매출_일별_스냅샷` + 메타, 이름 sales_summary): `readSalesSummarySnapshot`이 PC 먼저(3.5초, 실패 1분간 건너뜀) → 안 되면 시트. 시트 저장(saveSalesSummarySnapshot·휴점일 정정) 뒤 `pushSalesSummaryToPc`(시트 다시 읽어 PUT).
  점검 GET `/api/pc-db[?bench=1]`(PC·시트 읽기 시간 비교, 내용 같은지).
- **2단계 = 판매·재고 보관(2026-12-26, 시트+PC 두 군데 쓰기)**: PC `pip-archive.js` `archiveDay`가 시트에 쓸 때 같은 gzip을 `mark-db\data\sales-day|stock-day|stock-week\YYYY-MM-DD.json.gz`에도 씀(`pcdbWrite`).
  이미 시트에 있는 날짜는 `pip-archive.js --pcdb-backfill [--force]`(run-now 허용, 시트 읽기만, 잠금 안 잡음, 1.5초 간격)로 복사. 서버 GET `/days/<kind>/list`·`/days/<kind>?dates=`(날짜마다 [u8 길이][날짜][u32 길이][gzip]).
  대시보드 `lib/pipArchive.ts` `readArchivedSales`·`readArchivedStock`이 `pcDbDays` 먼저 → PC에 없는 날짜만 시트. 점검 GET `/api/pc-db?benchArchive=YYYY-MM-DD&days=7`(PC·시트 시간·합계 비교).
- **3단계 = 창고 가용·매장 재고(2026-12-26)**: `saveWarehouseStockSnapshot`(PC ONOFF 30분마다·물류재고 지금 갱신)·`finishStoreStockSnapshot`/`saveStoreStockSnapshot`(PIP 업로드)이 시트에 쓴 뒤 PC에 PUT(`warehouse_stock`·`store_stock`, 매장 재고는 다 쓴 시트를 다시 읽어 보냄 — 일별합계도 그 값),
  `readWarehouseStockSnapshot`·`readStoreStockSnapshot`(strict 포함)은 PC 먼저 → 안 되면 시트(`readWarehouseStockFromSheet`·`readStoreStockFromSheet`). PC 30분 sync가 세 가지(매출·창고·매장재고) 다 다시 보냄(못 보낸 저장분 자가 복구). 점검 GET `/api/pc-db?benchStock=1`.
- **4단계 = 실시간 매출·RT 지시이력(2026-12-27)**: `backfillFlatRows`(Daily_Sales_History 쓰기 — PC sales-refresh 10분마다·새벽 스냅샷 모두 여기로)가 시트에 쓴 뒤 그날 전체 줄을 PC `dsh-YYYY-MM-DD`로 PUT(`pushDshDayToPc`),
  `readRealtimeOverview`·`readTodayDailyHistoryRows`(15시 리뷰·정시 기록)는 날짜별 PC 먼저(`readDshDaysPcFirst`, A열 스캔은 시트가 필요할 때만) → 없으면 시트. `saveRtOrders` 뒤 PC `rt_orders`(시트 A2:R 그대로) PUT, `readRtOrders` PC 먼저(100줄↑).
  30분 sync가 rt_orders + 오늘·어제 dsh를 시트에서 다시 보냄. 점검 GET `/api/pc-db?benchRt=1`·`?benchDsh=YYYY-MM-DD`, 지금 보내기 `?pushRt=1`·`?pushDsh=날짜,날짜`. PC 쪽 수정 없음(server.js `/data/:name` 그대로).
- **2026-12-26 대시보드 함수 지역 미국(iad1) → 서울(icn1)**(vercel.json `regions`, 소천님): 미국에선 PC 왕복이 시트보다 느렸음(PC 0.30~0.54초 vs 시트 0.23~0.36초). 되돌리려면 regions 줄 삭제. 응답 헤더 x-vercel-id 두 번째 칸이 실행 지역.

## PIP 과거 보관 (MARK_PIP_ARCHIVE, 2026-11-17)

- 시트 `1P3gzejuFCnGd8nXR946_ttXY9VcqropnS5wokCmWLwA`(소천님이 만들어 서비스 계정에 공유). PC `erp-agent/pip-archive.js`가 ERP PIP(Bust0120)를
  하루씩 직접 조회해 **엑셀 없이** 압축 저장: `판매_일별`(하루 1줄: 날짜·요일·판매줄수·오프라인수량·오프라인금액·전체금액·저장시각·조각수·조각…,
  조각=base64(gzip(JSON {v,d,sh:[[채널코드,채널명,팀명]],sk:["스타일|칼라|사이즈"],s:[[채널i,품목i,수량,금액]]})), 칸당 45,000자),
  `재고_주별`(일요일만, 물류창고 포함), `상품정보`(품목별 이름·년도·시즌·아이템·소비자가·판매가, 새 품목만 추가). 팀 소계 채널(온라인팀 등)은 뺌.
- 범위: 2025-11-01~2026-08-31(303일). Daily_Sales_History는 2026-06-09부터 있지만 6~8월 금액이 추정치(매출탭 대비 6월 1.42·7월 1.19·8월 0.92배,
  `/api/history-coverage`로 확인)라 8월까지 PIP로 받음. 9월부터는 Daily_Sales_History가 매출탭과 0.98~1.03배.
- 검증: 2025-11-16 오프라인 91,353,806원 = 매출탭 원 단위 일치, 오프라인팀 소계=매장합. 하루 조회 약 5분(년도 다음해~3년 전 5개 코드), 판매 약 46KB/일.
- 실행: 매일 22:00 `--backfill --until 01:50`(schedule-style-channel-upload.js), 빈 날짜만 **오래된 날짜(2025-11-01)→최근** 순(소천님 요청, `--newest-first`로 반대). 잠금 `logs/pip-archive.lock`(pid, 그 pid가 죽었거나 8시간 지나면 무시,
  `--takeover`면 돌던 작업이 지금 날짜 저장할 때까지 기다렸다가 끄고 이어받음), 로그 `logs/pip-archive.log`. ⚠ PC 스크립트(.js)를 고치면 run-all 재시작으로 돌던 보관 작업이 끊길 수 있음(그날짜만 다음에 다시 받음).
  **주말(토·일) 낮에도**(2026-11-20 소천님): 7:00~9:20, 9:50~21:50(`WEEKEND_ARCHIVE`, 9:30 PIP 다시 받기·9:36 어제 보관이 잠금에 안 막히게 사이를 비움).
  **2026-11-22 소천님: 과거 받기는 2025-01-01까지만**(24년은 필요 없음) — 밤 22:00·주말 낮 모두 `--from 20250101 --newest-first`(최근→과거, 빈 날짜만). 재고_일별은 9/1~어제 다 찼음.
  run-now로 돌릴 땐 인자에 ':'가 안 돼서 `--until 0150`. 1회: `--date YYYYMMDD`. 첫 실행 2026-11-17 18:58 시작.
- **2026-11-19 확장(소천님 결정)**: 과거 받기 끝을 8/31 → **어제까지**(DEFAULT_TO), 다 차면 판매는 보관 시트 하나에서 읽도록 옮길 예정.
  **매일 재고**는 별도 파일 `MARK_STOCK_ARCHIVE_STOCK(2026)`(`1aURwa577GjSwDG1J-70BsmyeQS95KEtIU633Ha2rDOg`, env `GOOGLE_SHEET_ID_STOCK_ARCHIVE`) "재고_일별" 탭,
  2026-09-01 이후 날짜만(그 전은 일요일 재고만 재고_주별). 같은 형식(s=[[채널i,품목i,재고]], 물류창고 포함). 연도별 새 파일 예정.
  매일 자동: 3:00·9:30 PIP 업로드 성공 뒤 `pip-archive.js --date 어제`(9:30이 덮어써서 위탁 매출 반영). 11/18 시험: 오프라인 49,455,202원 = 매출탭 일치,
  재고 103,230줄(11조각 ≈ 480KB/일 → 1년 약 175MB·4천 칸, 칸 한도 1000만과 무관. 파일을 브라우저로 열면 무거움).
  **2026-12-04 소천님: 연도별 새 파일**(무거워지지 않게) — 대시보드 `lib/pipArchive.ts` `stockArchiveSheetFor(날짜)`·PC `pip-archive.js` `STOCK_SHEET_IDS`에 연도→시트 ID(2027 = `1cJWZM92xw4cejO8pw7vC3MwqqpwhDX2NE32NrH7LAn4` MARK_STOCK_ARCHIVE_STOCK(2027), 2026-12-04 소천님이 만듦 — env `GOOGLE_SHEET_ID_STOCK_ARCHIVE_2027`로 바꿀 수 있음),
  그 해 ID가 없으면 2026 파일에 이어서 씀. 새 ID를 넣으면 그 해 앞부분(2026 파일로 들어간 날)은 밤 보관(--backfill)이 새 파일로 다시 받음. 새 파일은 소천님이 만들어 서비스 계정에 공유.
- **연도 범위 5개(2026-12-04 소천님)**: `fetch-pip-direct.js` 올해 포함 5개 연도(2026→F~B, 2027→G~C), `pip-archive.js` 다음해(올해까지)~4년 전 — 27년에도 23년 이월 상품이 PIP·보관에 남게.
- **11~12월 다음 해 코드(2026-12-29)**: 27SS(GG…)가 12/29부터 입고되는데 PIP 년도가 그 해~4년 전(2026 → F~B)이라 빠지던 것 → `fetch-pip-direct.js`·`pip-archive.js` `yearCodes(연도, 월)`이 11~12월엔 다음 해 코드도(2026-12 → G,F,E,D,C,B). 2027 점검: 공휴일·재고 보관 2027 파일·개인시트 27년1~6월 탭(매출 가져오기 응답 sheetNames로 확인) 있음.
- **해 바뀔 때 체크(2026-12-04)**: 개인 매출시트(드라이브 파일명 "MARK_SALES_TAB", PC .env `GOOGLE_SHEET_ID_PERSONAL_SALES`)에 "27년1월" 탭이 있어야 `sync-personal-sales-sheet.js`가 씀(없으면 그날 종료 → 매출탭 1월 비어 보임).
  매출탭 연간 목표(온라인·글로벌·오프라인 목표)는 2026만 팀 시트 값 기본(`SEED_2026`) — 27년은 화면에서 입력. 팀 "매출 통합 대시보드" 시트가 2027 파일로 바뀌면 `fetch-sales-direct.js` 시트 ID 변경. 공휴일 2027은 대시보드·PC 둘 다 들어 있음.
- 읽는 쪽: `lib/pipArchive.ts` `readArchivedSales(dates)`(날짜 열 A 10분 캐시 → 그 줄만 읽어 gunzip, 팀명 포함). 프로모션 결과(`lib/promoReport.ts`)는
  2026-09-01 전 날짜를 여기서 읽음(ERP 오프라인팀만 — 무신사 위탁 매장 포함) → 에센셜 전년 칸·러닝합산 채워짐, 작년 주차도 조회 가능.

- **판매 읽기 전환(2026-11-21, 진행 중)**: `lib/salesSource.ts` `readOfflineSalesRows(dates)` = PIP 보관 1순위(오프라인팀), 보관에 없는 날짜만 Daily_Sales_History.
  ① IMC 현황(promoReport) 전환 완료 — 11/9주 전체 12,475→12,846장(+용인·무신사), 아르노 647→652장(팀 엑셀과 −5장 차이였던 게 일치).
  ② 주간데이터(weeklyProductReport) 전환 완료 — 매장 매칭은 채널코드 1순위(WEEKLY_STORES code), 11/9주 GF7LKC501 1440→1444장(팀 엑셀과 일치), 매장별은 SP고양 469→432·H송도 −3 외 동일.
     이미 저장된 주차 캐시는 그대로(재고 스냅샷 보존) — 새 주차(월 6:50)부터 새 기준. 점검용 `?refresh=1&nosave=1`(계산만, 캐시 안 덮음).
     구성비는 주간데이터 캐시를 읽으니 같이 바뀜(전년비는 원래 보관 시트).
  재고 = `lib/pipArchive.ts` `readArchivedStock(dates)` — 9/1 이후 재고_일별, **그 전은 직전 일요일(재고_주별)로 대신**(소천님 결정 2026-11-21, 일별 과거 재고는 안 쌓음).
  ③ 출고·RT(shipRtCompute) 판매 전환 — "Daily_Sales_History에서 구간을 찾지 못했어요" 간헐 오류 해결(5초). 매장은 채널코드 1순위.
  ④ RT 성과(rtRecovery) 판매+재고 전환 — 10월: 판매 동일(7,655장), **S0(받은 매장 전날 재고)가 DSH 2,843 → 보관 4,545장**(DSH는 그날 팔린 SKU만 재고가 있어
     안 팔린 날 재고를 0으로 봤음) → 예상 기회로스 1.10억→9,609만, RT 생성 7,812만→6,279만, 회수율 71%→65%. 소천님께 보고(기준 데이터가 더 정확해진 것).
  ⑤ 저소진·온라인 이관(mdTools readFlatChunks)·라운딩 재고점검 판매 전환(`readOfflineSalesRange`). 라운딩의 DSH 재고 대체값(dhStockByStoreDate)은 이제 비어 있음(일별합계 로그 사용).
  ⑥ 2026-11-21 마무리: 매장탭 품목(dailyBriefing — `salesSource.readItemRowsWithStock`(판매 보관 1순위 + 기준일에 PIP 매장 재고 스냅샷 전 SKU를 붙임)),
     실시간재고조회(store-stock-lookup — PIP 매장 재고 스냅샷 1순위, 안 팔린 SKU도 나옴, DSH는 대체), VMD 교차검증 재고(스냅샷 1순위), daily-history-period-sales,
     공용 `dataBuilder.readDailyHistoryFlatRange`(보관 1순위, 실패 시 `readDailyHistoryFlatRangeLegacy`) → 전사지시/VMD·예전 RT 경로까지.
     예전 RT 화면(RtControlSection)은 재고CTRL에서 뺌(소천님: 이제 안 씀, 코드는 남음).
  ⑦ 2026-11-21 금액: 매장탭(dailyBriefing 400일 매장 금액 — 주간·월간 누계/예상, 추이, 이벤트)·`app/api/schedule` 일별 매출 = `salesSource.readActualStoreAmountRows`
     (매출탭 `매출_일별_스냅샷` 화이트리스트 1순위, 그 매장·날짜 없을 때만 DSH, 그다음 일간매출). 매장 이름은 normalizeStoreKey가 **정확히** 같을 때만 DSH 이름으로 맞춤
     (부분 일치는 '무신사(송도)'→'무신사' 오매칭이라 뺌). 응답 amountSourceDebug(unmatched = 무신사 2곳뿐, 위탁이라 매장 필터에선 빠짐).
  남은 DSH: 안 쓰는 sales-data-upload 정도.

## PIP 파일 (스타일별 채널별 입고/판매/재고현황) 구조 — ⚠️ 중요, 계속 바뀜 주의

- `C:\Users\User\Documents\PIP업데이트YYYYMMDD.xlsx`, 파워오토메이트가 매일 새벽 다운로드.
- 컬럼 구조가 **2026-08월 말에 한 번 바뀜**: "사이즈" 컬럼이 새로 추가되면서(점포 증가 등도 겹침)
  594열 → 604열이 되고, 재고 컬럼 위치가 24 → 25로 밀림. **이런 구조 변경이 또 있을 수 있으니,
  하드코딩된 컬럼 인덱스를 쓰는 곳은 실측 재확인 필요**.
- 현재(2026-09) 기준 확인된 컬럼: `스타일=13, 스타일명=14, 칼라=15, 칼라명=16, 사이즈=17,
  원가=18, 소비자가=19, 판매가=20, 물류(기획21/입고22/출반23/기타24/재고25), 채널(판매26/재고27),
  합계재고28`, 이후 채널별 5개씩(일간/일간금액/주간/누적/재고) 반복.
- `lib/styleChannelCompact.ts`: 마스터 29열(0~28) 그대로 두고, 채널별 반복 블록만 JSON으로
  압축(빈 값 있는 채널만) — 594→31열, 604→31열 둘 다 이 로직 그대로 통함.
- **같은 스타일+컬러가 사이즈별로 여러 행으로 나뉨** — 재고 등 합산이 필요한 곳에서 이 점 놓치면
  "마지막 사이즈 값만 남고 나머지 사라지는" 버그가 남 (실제로 한 번 겪음, 수정함).
- 이 시트는 매일 새벽 **삭제 후 새로 만듦** → 2026-10-30부터 `/api/upload-style-channel-sheet` start 단계에서 지우기 전
  틀고정(행/열 수)을 읽어 새 시트에 다시 걸고(MARK_DB `PIP시트_보기설정`에 백업), B열(기준일자)을 yyyy-mm-dd 날짜 서식으로 지정.
  다른 서식(열 너비·색 등)은 여전히 매일 사라짐.
- 892만 셀까지 커진 적 있음(구글시트 전체 한도 1000만 셀에 근접) — "지우고 다시쓰기" 방식으로
  전환됨(스테이징 방식은 순간적으로 2배 용량 필요해서 한도 초과). **더 커지면 이 원본 시트 자체를
  구글시트에 만들지 말고 압축 포맷(Daily_Sales_History처럼)으로 바로 저장하는 근본 해결이 필요**
  (MARK 6.58에서 이미 다음 과제로 남겨둔 상태).

## 대시보드 데이터 계층 구조 (기존, 대시보드 코드 자체)

### Daily_Sales_History (MARK_HISTORY 스프레드시트)
- **압축 JSON 포맷**: 날짜+점포당 한 줄, 상세(품번/컬러/사이즈/수량/금액/재고)는 JSON 한 칸에
  압축 저장(MARK 6.6). 예전엔 조합마다 한 줄이라 하루 2만 셀씩 쌓여서 느렸음.
  `expandCompactDailyHistoryRows` 등으로 펼쳐서 씀. 저장할 때마다 구형 데이터가 섞여있어도
  자동으로 압축 형식으로 정리(자가 치유).
- **재고는 스냅샷** — 기간 합산하면 안 되고, 그 기간 중 "가장 최근 날짜" 값만 사용.
- 지난주 수요일(대략 2026-08-중) 전까지는 스타일별채널별(PIP) 시트가 없어서 판매금액이
  **추정치(수량×정가)**로 저장되어 있었음. 이후 백필(`daily-sales-backfill`)로 일부 교체됨 —
  오래된 데이터 다룰 때 이 점 감안.
- RT/재고이관/프로모션 제안은 이제 "금주/전주"(주 1회 갱신) 대신 **Daily_Sales_History 직접
  집계**로 계산함(MARK 6.49, 최대 6일 지연 문제 해결). 단 "주간판매데이터"(weeklyDataProvider)
  쪽은 이 전환에 포함 안 됐었음 — 그리고 그 시스템 자체가 2026-09에 아래처럼 대체됨.

### 판매데이터 탭 — 2026-09 전면 재설계 (예전 시스템 대체)
- **예전(MARK 6.0~6.50대)**: 금주/전주 시트 또는 재고/생산/기간판매×2/재런칭/라인업 6개 파일
  업로드 → `lib/weeklyDataProvider.ts`/`lib/salesDataUpload.ts`가 복잡하게 계산 →
  `Weekly_History`/`Weekly_Snapshot`/`SalesData_Upload_Snapshot`에 저장. **이 구조는 이제 안 씀.**
- **지금(2026-09~)**: 수기 관리하던 "주간판매데이터" 파일을 **통째로 업로드**하면
  `lib/salesDataSuggestions.ts`가 최신 주차 `MM.DD~MM.DD(품번)` 시트를 자동으로 찾아서 파싱,
  제안(추가이관/추가투입/프로모션/단종검토/이월소진+가격제안)까지 생성. `WeeklySalesReport`
  시트(청크 저장)에 결과 저장. **예전 API(`sales-data`, `sales-data-upload`,
  `sales-data-save-report`)와 `Weekly_History` 관련 로직은 이제 안 쓰지만 코드에 남아있을 수
  있음 — 건드릴 때 이 배경 알아두면 헷갈리지 않음.**
- 구글시트 셀 5만자 제한 조심 — 배열을 통째로 JSON화해서 셀 하나에 넣으면 안 되고, **배열 안의
  개별 항목 단위로 청크**를 나눠야 함(이 실수로 실제 장애 남, 수정됨).

### 기존 RT/재고이관 자동 엔진 (재고컨트롤 탭)
- 호조(TOP20)/부진(TOP20 밖) 자동 이관 제안 + **점포요청 RT**(담당자가 품번+요청매장 입력하면
  어디서 보내면 좋을지 계산, MARK 6.9) 둘 다 있음.
- 목표재고 기준: 주간판매 × 3주. 출고 후보는 자기 안전재고 뺀 여유분 많은 순.
- `RT_Result` 시트 매핑: A=보낼채널코드, B=받을채널코드, C=스타일, D=칼라, E=사이즈, F=수량,
  G=승인날짜, H=저장날짜. 같은 스타일이 여러 매장에서 이동해도 "승인날짜+스타일" 기준 1행 통합.
- 오늘(2026-09) 세션에서 만든 **판매데이터탭의 제안 5종류**는 이 기존 RT엔진과 별개 시스템
  (전사 지시가 아니라 주간판매데이터 분석 기반). 둘 다 "제안"이라는 이름이 겹치니 헷갈리지
  않도록 주의.

### RT 성과 = "기회로스 회수" (2026-11-18, `lib/rtRecovery.ts`, `/api/rt-recovery`, `components/RtRecoveryPanel.tsx`) — ⚠️ 계속 쓰는 기준, 바꿀 땐 소천님과 합의
- **왜**: RT는 창고 가용재고가 없어 발주로 못 채우는 상품을 매장끼리 옮기는 것 → 소진율이 원래 높을 수 없고, 예전 성과표(받은 매장
  실행주 vs 전주 판매증감, `PerformanceTrackingSection`)는 너무 단순해서 검증이 안 됨. 그래서 **"RT 안 했으면 놓쳤을 매출(예상 기회로스)
  vs RT로 실제 만든 매출"**로 봄. 예전 성과표는 그대로 아래에 남아 있음(비교용).
- **단위**: RT_Result 한 줄(지시일 G열·보낸 A·받은 B·스타일·칼라·사이즈·수량), 같은 지시일·매장쌍·SKU는 합침. 채널코드→매장명은
  매출탭 `매출_일별_스냅샷`의 채널코드 우선(객_전주 매핑은 31031·31001 등을 못 찾았음).
- **기간**: 지시일 D 기준 평가 **D+1~D+18(18일 = 입고 약 4일 + 입고 후 2주, 소천님 결정)**, 수요 추정 기준기간 D−28~D−1. 어제까지만, 18일 안 지났으면 "진행중".
- **계산**(q=RT수량, S0/T0=**지시 전날** 받은/보낸 매장 그 SKU 재고 — 지시일 당일 재고엔 이동분이 이미 잡힌 경우가 있었음):
  ① 받은 매장 수요/일 r: a) 그 매장·SKU의 기준기간 중 재고 있던 날(재고>0 또는 판매>0, 7일↑)만 → b) 그 매장 같은 스타일 일평균 × 전사 SKU/스타일 비중
     → c) 전사 SKU 일평균 × 매장 오프라인 매출 비중. ② E = r×18. ③ 예상 기회로스 = clamp(E−S0, 0, q).
  ④ RT 생성 = clamp(18일 실판매 − min(S0,E), 0, q). ⑤ 보낸 매장 포기 = clamp(min(T0,Es) − min(max(T0−q,0),Es), 0, q) (Es=보낸 매장 수요×18).
  ⑥ 금액 = 수량 × 받은 매장 18일 실판매 평균가(없으면 전사 그 SKU 평균가). ⑦ 순 회수 = ④−⑤, 회수율 = ④÷③. ⑧ 기말재고 = 18일째 받은 매장 재고.
  같은 날 여러 매장→한 매장 같은 SKU는 받은 쪽 ③④를 총수량으로 한 번 계산해 수량 비율로 나눔(중복 집계 방지).
- **2026-12-08 소천님 변경**: ⑤ 보낸 매장 포기 = **실제 결과 기준**(평가기간 중 보낸 매장 그 SKU가 실제로 품절(재고 0·판매 0)된 날 수 × 보낸 매장 판매속도, RT 수량까지 — 품절 안 났으면 0, 재고 기록 없으면 예전 추정식). 예전 추정값은 summary.forgoneEstAmt로 비교 표시.
  **사이즈 채움 효과**(별도, RT 생성에 안 더함): 받은 매장 지시 전날 재고 0이던 사이즈를 RT로 채운 품번·컬러(지시일·매장 단위)에서 다른 사이즈 18일 실판매 − (기준 28일 일평균 × 18 × 전사 같은 사이즈 흐름 0.5~2) → 응답 sizeFill·summary.sizeFillAmt.
  화면 대표 숫자 = **RT로 만든 매출**(gainAmt), 평가기간 18일 유지. 10월: 포기 1,842만→1,105만, 순 회수 4,436만→5,174만, 사이즈 채움 +188만(15개 품번·컬러).
- **판정**: 회수율 70%↑ 회수 / 30~70% 부분회수 / 30% 미만 미회수 / 예상 기회로스 0 = 수요없음(판단보류) / 진행중.
- 데이터: Daily_Sales_History(매장×SKU×일 판매·금액·재고), 오프라인 범위는 프로모션 결과와 같은 `isPromoExcludedStore`. 날짜를 7일씩 읽고
  빈 날짜는 2번 재시도, 그래도 없으면 `missingDates`로 화면 경고(시트 읽기 실패가 "판매 0"으로 둔갑하는 것 방지 — 첫 시험 때 실제로 겪음).
  한 달치 약 40~45초(maxDuration 300). 패널은 자동 실행 안 함("분석" 버튼).
- 첫 결과(2026-10 지시, 10/20 GF7LKC501 에센셜 109건 583장): 예상 기회로스 964만 · RT 생성 772만 · 보낸 매장 포기 254만 · 순 회수 517만 · 회수율 80%.

### RT 지시이력 = ERP 이동 지시 현황 (2026-11-19, `lib/rtOrders.ts`, `/api/rt-orders`, PC `fetch-rt-orders.js`)
- **RT 성과의 RT 출처를 바꿈**: 예전엔 MARK **메인 시트(GOOGLE_SHEET_ID)** `RT_Result`(대시보드에서 승인한 것만)를 읽어서, 재고MD님이 ERP에 직접 올린 RT가 대부분 빠졌음
  (10월: RT_Result는 10/20 한 묶음 583장 vs ERP 이행 4,396장). 이제 ERP 메뉴 FSSPRD0040 `/fs/sprd/Sprd0040.do` getGrdMain(biz_div 100·from_dt·to_dt)을
  PC가 매일 7:05에 최근 45일 다시 받아(이행상태가 며칠 뒤 바뀜) MARK_DB **`RT_지시이력`**에 그 기간을 통째로 교체 저장. 2026-07-07부터 백필됨(약 9천 줄).
- 열: 지시일·차수·보낼/받을 채널코드·채널명·스타일·칼라·사이즈·지시량·**이행량**(fr_qty)·이행상태(이행/미이행)·이행일자(rt_fr_dt, 보낸 날)·확정일자(to_dt, 받은 매장 입고확정)·미이행사유·지시자·비고.
- `lib/rtRecovery.ts`는 RT_지시이력을 1순위로, **이행량 기준**(미이행은 제외), 그 시트가 덮기 전 날짜만 RT_Result에서 보충. 화면에 "RT 지시 출처" 표시.
  10월 결과: 2,155건·4,396장, 예상 기회로스 1.10억 · RT 생성 7,812만 · 포기 2,020만 · 순 회수 5,792만 · 회수율 71%.

### 재고CTRL 하위 탭 (2026-11-19 정리, `InventoryDashboard.tsx` INV_TABS)
- 출고·RT(재고MD 출고·RT 제안기, 예전 RT 화면은 접힘) / 팩토리아울렛(용인 42005) / 온라인 이관요청(예전 품번 조회는 접힘) / 저소진·프로모션(저소진 랭킹 + 재고 대량입고 알림) / 성과(RT 기회로스만) / 데이터 관리.
- 2026-11-19 추가로 뺀 것: 예전 성과표(PerformanceTrackingSection), 프로모션 제안 리포트·TOP10(소천님 요청).
- 소천님 결정으로 뺀 것: 판매분 배분, 업로드 지연 알림, KPI·AI 브리핑, 품절/과재고 점포·상품 TOP, 위탁 투입 추천, 운영 프로세스 제안, 상품 AI 분석, 입고일 캡처, 과거 매출 백필 업로드(함수 코드는 남음).
- 재고MD님 아티팩트 4개(판매분출고&RT·재고이관 요청·팩토리아울렛·저소진 랭킹) 소스를 받아 옮기는 중. RT 보내는 매장은 재고−2장 남김(A등급 최대 5장), 아티팩트 방식.
- **출고·RT 탭 = 재고MD 출고·RT 제안기**(2026-11-19, `lib/shipRtEngine.ts` 원본 runAnalysis 그대로 이식, `lib/shipRtCompute.ts` 입력, `/api/ship-rt`, `components/ShipRtPanel.tsx`).
  입력: 매장 재고·누계 = PIP 매장별 재고 스냅샷, 기간판매 = Daily_Sales_History 최근 7일(어제까지), 물류 가용(오프)·바코드 = 물류가용재고_스냅샷(ERP 자동),
  재런칭 짝 = 상품_기준표, 금일 지시 차감 = RT_지시이력 오늘 지시분, 설정 = MARK_DB `출고RT_설정`(A2 JSON, 화면에서 저장), 매장요청 = 화면 붙여넣기.
  결과: 출고업로드(채널·바코드·출고차수·의뢰수량·대분류·비고)·RT업로드(보낼/받을채널코드·스타일·칼라·사이즈·지시수량·승인날짜·매장명) + 보충/재런칭/매장요청 + 상세·이동후 예상재고.
  응답이 커서(전체 재고분석 8만 줄 ≈ 20MB) 재고분석은 부족·출고·RT 걸린 줄만. 11/19 첫 실행: 출고 1,761건 6,497장 · RT 826건 1,615장 · 계산 10초.
  ⚠ 원본과 차이: 매장 재고가 ERP "가용재고"가 아니라 PIP 재고(매장 할당 미차감). 재고MD님 같은 날 결과와 대조 필요. 예전 RT 화면은 아래 접어서 남김(전주·전전주/물류 업로드 칸은 제거).
  2026-11-20: 결과를 **🚚 출고 / 🔁 RT** 두 화면으로 나눔 + 매장 칩 선택(`components/StorePicker.tsx`) — 출고 기본 **신사·성수(21011·21030)**, RT 기본 전체(여러 매장 선택, 받는/보내는/둘 다).
  계산은 전체 매장으로 한 번, 화면·KPI·업로드 엑셀만 고른 매장으로 거름. 선택은 브라우저에 기억(shipPick/rtPick).
  **2026-12-08 핑퐁 방지(소천님)**: 최근 **14일** ERP RT 지시이력(지시일 기준, **품번+컬러** 단위)으로 — 그 상품을 RT로 **받은** 매장은 보내는 쪽에서 빼고, **보낸** 매장은 받는 쪽에서 뺌(`shipRtEngine` `pingPong`, 입력 `recentMoves`, `shipRtCompute` PINGPONG_DAYS).
  RT·보충 RT·재런칭 구품번 RT(구품번 기준)·매장요청(입고) 모두 적용, 매장반출은 요청 매장이 직접 빼달라는 거라 받는 쪽만 확인. 막힌 짝은 RT 화면 "핑퐁 제외" 탭(`pingPongBlocked`, 이유 포함).
  **2026-12-30 소천님: 물류 출고·반품도 핑퐁 대조** — 최근 14일 창고에서 **출고받은** 매장은 그 품번+컬러를 RT로 안 보내고, 창고로 **반품한** 매장은 RT로 안 받음(출고반품_이력, `RecentMove.via` 출고/반품, 이유 문구 "창고에서 출고받은 상품"·"창고로 반품한 상품").
  12/30 적용: RT 1,931장 → 1,334장, 핑퐁 제외 1,950 → 4,415줄(출고 2,809·RT 1,565·반품 41).
  오늘 낸 RT도 알도록 PC가 RT 지시이력을 7:05 + 근무 시간 30분마다(:12·:42) 다시 받음.
  **2026-12-30 판매부진 RT 보내기(소천님)**: 보내는 매장의 그 컬러 최근 28일 판매 **0장 = 부진 전체**(그 SKU 재고 전부·그 컬러 모든 사이즈 보낼 수 있음, 보내는 매장 중 맨 먼저), **1~2장 = 부진 일부**(SKU당 최대 5장, 2장 남김), 3장↑ = 평소(재고−2, A 5·그 밖 10장).
  최근 28일 물류 출고(출고반품_이력)·14일 RT로 받은 컬러는 새로 들어와 안 팔린 것이라 평소대로. `shipRtEngine` `slowTier`·`capOf`·`supSort`, 입력 `colorSales4w`·`slowBlocked`(shipRtCompute), RT 상세 칸 "보낸 매장 판매부진". 시험 POST `/api/ship-rt` {noSave:true}(그날 제안 저장 안 함).
  12/30 적용 전후: RT 946줄·1,544장 → 1,210줄·1,931장(부진 전체 709장·일부 66장), 매칭없음 줄어듦.
  **2026-12-08 점포 가격조정 제안(소천님, `lib/storeMarkdown.ts`)**: RT로 옮길 데 없는 매장 잔여상품 → 그 매장에서 소화. 대상 = 지금 계절에 맞는 이월(isCarryover+isSeasonAppropriateNow — 12/8 첫 실행 3,475건 중 봄·여름 2,500건 빠짐)·러닝 묶음/사은품 제외·그 매장 품번+컬러 재고 1~3장(maxLeft)·그 매장 최근 28일 판매 0·
  오늘 계산에서 그 품번+컬러가 부족(rtNeed/shortage)한 매장 없음·이 매장이 RT로 내보내지도 않음. 가격 = 이월 연차(당해 30%·1년 40%·2년↑ 50%) 할인을 최초가(PIP 19열)에 적용해 SOW 가격 단계로,
  **현재가(PIP 20열)가 이미 그 아래면 한 단계 더 내림**("추가 인하", 소천님). 기준은 출고RT_설정 JSON `markdown`(없으면 DEFAULT_MARKDOWN_RULES). 출고·RT 계산이 28일 판매를 읽음(기간판매는 그중 periodDays만).
  RT 화면 "가격조정 제안" 탭 + "⬇ 가격변경 업로드 엑셀"(2026-12-08 소천님 양식: 시트 "Sample" — 채널코드·시작일자(오늘 YYYYMMDD)·종료일자 20991231·스타일·할인율 비움·판매단가·상세비고, 매장+스타일당 한 줄, 판매단가만 숫자). **ERP 가격 변경이 스타일 단위**라 그 매장에 있는 그 스타일의 모든 컬러가 대상일 때만 제안(아니면 skipped.otherColor), 가격은 컬러 중 가장 낮은 값 + "✔ 가격조정 확정 기록" → MARK_DB `점포가격조정_이력`(조정일·채널코드·매장·스타일·칼라·최초가·조정전가·조정가·재고·구분·메모·저장시각).
  **성과 탭 = RT + 가격조정**(`components/RtMarkdownPerformance.tsx`): 합계 카드(액션 매출 = RT 생성 + 가격조정 판매, 비용 = RT 보낸 매장 포기 + 할인비용, 순효과) + RT 성과(RtRecoveryPanel, onResult) + 가격조정 성과(GET `/api/ship-rt?markdownPerf=1[&from&to]` — 조정 다음 날부터 14일 그 매장 판매(PIP 보관, 채널코드), 소진율, 할인비용 = (조정전가 − 실판매 평균가)×판매).
  **2026-11-26 매장요청건(반출)**(소천님): 예전 "매장요청건"은 "매장요청건(입고)"로 이름만 바꿈. 반출 = 매장이 빼고 싶은 품번(매장코드·스타일·[칼라]·[사이즈]·[수량]·비고, 칼라/사이즈 비우면 그 품번 전부, 수량 비우면 재고 전부) →
  엔진(`storeOutRequests`)이 위 출고·RT를 다 반영한 예상재고 기준으로 ① 그 SKU가 적정재고보다 모자란 매장(모자란 양 큰 순·등급순, 보충 상태면 등급 보충량) ② 이 품번 기간판매가 있는데 그 사이즈가 1장 이하인 매장에 2장씩(품번 판매 많은 순) ③ 남으면 창고 반품 권장.
  결과 RT 화면 탭: 매장반출 RT(업로드 양식, RT 엑셀에 포함)·상세(이유·받는 매장 예상재고)·반품업로드(ERP 반품 양식 = 시트 "Sample", 채널·스타일·칼라·사이즈 텍스트 + 수량, "⬇ 반품 업로드 엑셀")·창고반품(이유)·확인필요. 이동후 예상재고에도 반영(outReqIn/OutQty).

- **재고조사(임시) 탭(2026-12-15 소천님, `components/StockCountPanel.tsx`, POST `/api/stock-count`, `lib/stockCount.ts`)**: 하위 탭 업로드 / 결과(아직 빈 화면).
  업로드 = 매장 재고실사 취합결과 엑셀("실사리스트" 시트 바코드·조사수량, 없으면 바코드·수량 머리글 시트를 바코드별 합산) → ERP **재고실사 업로드 양식**(시트 "Sample": 스타일·칼라·사이즈·수량·비고, 텍스트 칸) 엑셀.
  바코드 나누기 = 보관 시트 **상품정보**(A:F 키·스타일·스타일명·칼라·칼라명·사이즈) SKU 목록에서 스타일 앞부분이 맞는 것 중 [칼라][사이즈] 또는 [사이즈][칼라]가 실제 조합과 딱 맞는 것(구품번은 대부분 사이즈+칼라, 일부 WBD4L04550처럼 칼라+사이즈).
  조합이 없으면 그 스타일의 칼라 목록으로 규칙 분할(확인필요), 스타일 자체가 없으면 품번체계로 추정(상품정보 없음) — 화면에서 직접 고칠 수 있음. 12/14 신사 취합 1,451바코드·4,970장 전부 확인됨(구품번 순서 바꿈 81개).
  **같은 날 결과 탭(소천님, 탭 순서 결과 → 업로드, `components/StockCountResultTab.tsx`, GET/POST `/api/stock-count/result`, `lib/stockCountResult.ts`)**:
  ① 일정 달력 12/14(월)~ 3주(12/30까지), 날짜마다 AM/PM, 매장 = 결과 올렸으면 완료(초록)·날짜 지났는데 없으면 빨강 — MARK_DB `재고조사_일정`(날짜·시간·매장·채널코드·메모), 화면 "일정 편집"(소천님이 일정표 주면 채움).
  ② 결과 = ERP 재고조사 결과 엑셀(sheet1 스타일·칼라·사이즈·전산 I·실사 J·원가 M·TAG가 N) → 브라우저가 전산·실사 0 아닌 줄만 보냄 → MARK_DB `재고조사_결과`(매장당 한 줄: 채널코드·매장·구분·조사일·저장시각·파일명·요약 JSON·조각수·조각=차이≠0 줄 gzip base64).
     로스 = 전산 − 실사(부족/초과/순), 금액 TAG가 또는 원가(보관 상품정보 O열 원가 1순위, 없으면 파일 원가), 사은품 제외/전체 두 벌 요약, 로스율 = 순 로스금액 ÷ 전산 금액. 구분 칩 전체·로드샵·백화점·쇼핑몰·아울렛(`SC_STORES` 22개, 위탁·용인·포시즌 제외).
     매장 줄 누르면 부족/초과 TOP 50. 사은품 = MARK_DB `재고조사_사은품`(12/15 소천님 사은품 시트 14개 기본, 화면 편집 — 바꾸면 결과를 다시 올려야 요약에 반영).
     12/14 신사(TAG): 전산 8,134·실사 4,970, 부족 5,164장(5,860만)·초과 2,000장(1.33억) — 사은품 제외 순차이 −1,115장(초과가 더 큼, 전산 마이너스 SKU 영향).
     **로스율(2026-12-15 소천님 변경)** = 순 로스금액(전산 − 실사, TAG가/원가 기준 따라) ÷ **오픈부터 조사 전날까지 누적 매출** × 100 — 매장마다 처음 하는 조사라, GET이 매출탭(readSalesSummaryRowsForReports) 그 채널코드 매출을 조사일 전날까지 합쳐 `sales{code:{amt,from,to,days}}`로 줌(1호점 신사 2024-05-17 오픈). 합계 줄 = 순 로스 합 ÷ 누적 매출 합.
     결과 표 "🏬 점포 선택"(고른 점포만, 비우면 전부) + "⬇ 결과 엑셀"(소천님 양식: 시트 "재고조사 결과" = 사은품 제외 표 위·전체(사은품 포함) 표 아래(2줄 띄움), 금액 기준은 화면 TAG가/원가, 고른 점포·합계 / "차이 상세(사은품 제외)"·"차이 상세"(전체) = 차이 줄 전부, 차이금액 큰 순). 탭 이름 "재고조사(임시)" → "재고조사"(같은 날).
     **전산 기준 = 조사 당일 마감 재고(2026-12-30 소천님 확인, 맞는 기준)** — 파일 전산 합이 보관 재고_일별 당일 값과 일치(점검 GET `/api/stock-count/result?compareStock=1` = 전날·당일·다음 날 보관 재고 합). 12/30 의정부 칸에 영등포.xlsx가 올라가 있었음.
     일정 = 소천님 "12월_재고조사_일정_요약.xlsx" 매장정보(날짜순) 22개 매장(12/14~12/30, AM/PM, 메모=지역)으로 채움. 읽기 한도(429) 걸리면 15·30·45초 뒤 다시, GET은 탭을 차례로 읽음.
- **온라인결품 탭(2026-12-22 소천님, `lib/onlineStockout.ts`, GET/POST `/api/online-stockout`, `components/OnlineStockoutPanel.tsx`, 재고CTRL 출고·RT 다음)**: 온·오프 물류 통합 뒤 창고 가용이 떨어지면 매장에 재고가 묶여 온라인이 못 팖 → 물류반품(매장→창고).
  결품 위험 = 온라인 하루 판매(최근 7·14·28일 평균 중 높은 값 — 결품 중엔 판매 0이라 짧은 기간이 꺾여도 28일이 받쳐 줌) × **14일 > 창고 가용**(물류가용재고_스냅샷), 지금 0이면 "결품". 2주 수요 2장 미만은 뺌.
  반품(소천님 기준): **분할** = 매장 재고 − (그 매장 SKU 4주 판매/4 × **2주** + **1장**), 모자람(2주 수요 − 창고)까지, 여유 큰 매장부터 / **부진** = 그 매장 그 컬러 4주 판매 **2장 이하** → 컬러 전 사이즈, 스타일 전체가 2장 이하면 스타일째(다른 컬러도, 화면 "(같은 스타일)").
  부진 회수도 **모자람이 남아 있는 동안만** 매장을 늘림(위험 사이즈 재고 많은 매장부터) — 처음엔 조건 맞는 매장 전부라 12/22 2만 1천 장이 나왔음 → 5,961장. 빼는 것: 최근 14일 RT로 받은 매장(품번+컬러), 이번 주 VMD 착장(부진 회수만). 다른 매장이 0장인데 그 컬러가 팔리면 분할은 내되 "RT 먼저 검토" 목록에도.
  매장 = 주간데이터 23개(WEEKLY_STORES), 판매 = PIP 보관(오프라인·온라인_), 단가 = 온라인 28일 평균가(없으면 PIP 판매가). 계산 5~15초, 결과는 MARK_DB `온라인결품_스냅샷`(날짜별 gzip, 30개). 하위 탭 현황/반품지시(매장 칩·⬇ ERP 반품 업로드 "Sample"·✔ 확정 기록)/성과.
  **월·목 크론 10:15 KST**(UTC 01:15, `?cron=1`, ONOFF 9:40 갱신 뒤) = 계산·저장 + 텔레그램 받을알림 "stockout"(소천님 1:1) PDF. PDF = `/api/online-stockout/pdf`(`renderPage` A4 가로 1장, 화면 `/online-stockout/shot`).
  **확정 기록**(MARK_DB `온라인반품_지시`)만 성과: 지시 다음 날 14일 — 회수 매출 = clamp(온라인 판매 − 지시 때 창고 가용, 0, 반품 수량) × 단가, 매장 포기 = clamp(매장 4주 판매/28 × 일수 − 남긴 재고, 0, 반품) × 단가. 재고CTRL 성과 탭 합계(RtMarkdownPerformance)에도 더함.
  12/22 첫 계산: 위험 682 SKU(지금 결품 359)·367 품번컬러, 14일 예상 로스 3.5억, 모자람 11,390장 중 반품으로 3,369장, 반품지시 5,961장·22개 매장(분할 1,332·부진 4,629).
- **ERP 출고·반품 실적 → 이행 확인(2026-12-22 소천님, PC `erp-agent/fetch-ship-return.js`, `lib/shipReturn.ts`, `/api/ship-return`)**: 화면 정의는 ERP 캐시에서 풀어 찾음(`C:\Users\User\AppData\LocalLow\TOBESOFT\MiPlatform320U\Cache` — 연결 폴더, LZSS 0x46).
  ① 출고현황 FSDSDV0030 `/fs/dsdv/Dsdv0030.do` mainList(wh 9001·rt_yn N(물류, 이동 제외)·search_tp 00·group_col = SKU·전표 열 전부) ② 반품현황 FSDSRN0030 `/fs/dsrn/Dsrn0030.do` mainList(opt R11·searchTp 01) ③ 반품지시 확정 및 현황 FSSPRO0020 `/fs/spro/Spro0020.do` getList→getSubList(outDs3) — **90일 0건(팀이 안 씀)**이라 반품은 ②로 대조. 읽기만(같은 화면에 delete·update 메서드 있으니 부르지 말 것).
  PC 스케줄 **9:00·12:00·18:00**(소천님, `SHIP_RETURN_TIMES`, 최근 21일, run-now 허용) → 7일씩 나눠 POST(Vercel 4.5MB 한도). MARK_DB `출고반품_이력`(구분·날짜·줄수·수량·저장시각·조각 = gzip 줄 [일자·작업번호·구분코드·매장코드·매장명·스타일·칼라·사이즈·수량·전표·비고·등록시각], 90일), `반품지시_이력`.
  12/1~22: 출고 53,492줄·95,392장(구분 O2·O7, 비고 "부족재고보충" 등), 반품 7,140줄·9,388장(R7, 온라인_반품 채널 포함). 12/15 출고 5,420·반품 411.
  **출고·RT 이행 확인**(`lib/shipRtExec.ts`, GET `/api/ship-rt?exec=1&days&lag`, `components/ShipRtExecCard.tsx` 출고·RT 탭 맨 아래): 출고·RT 계산(POST run) 때마다 그날 제안(chulgoRows·rtUpload)을 MARK_DB `출고RT_제안`에 저장(같은 날 덮어씀, 30일) → 제안일~+2일 출고현황(매장·SKU, 오래된 제안부터 실적 차감)·RT_지시이력(보낼·받을·SKU, 이행량·확정일)과 대조.
  **온라인결품**: `attachActualReturns`(지시일~10일 같은 매장·SKU 반품, 지시 수량까지) → 반품지시 화면 "실제 들어옴" 칸, 성과 = 실제 들어온 수량 기준(확정 기록 날 + 확정 없는 월·목 자동 계산일 중 실제 반품이 있는 날).
- **출고·반품·이동 과거 전체 보관(2026-12-30 소천님, 재고조사 원인 분석용, `lib/moveArchive.ts`, GET/POST `/api/move-archive`)**: MARK_PIP_ARCHIVE 시트 **`이동_일별`** 탭(하루·구분마다 한 줄 [구분, 날짜, 줄수, 수량, 저장시각, 조각수, 조각…], 조각 = gzip JSON {d, sh:[[매장코드,매장명]], sk:["스타일|칼라|사이즈"], g:[구분코드], s:[[매장i,품목i,수량,구분i]]}, RT는 {d, rows}).
  PC `fetch-ship-return.js --archive --from --to [--wh ALL] [--rtn-whs ALL] [--rt-yn Y --no-rtn --out-kind MOVE] --tag 이름`(15일씩, 끝난 구간 logs/move-archive-done-<tag>.json, 원본 cache/move-archive/), `--probe`(건수만), `fetch-rt-orders.js --archive`. run-now 인자는 영문·숫자만(MOVE → 서버가 "이동").
  12/30 채움: **출고** 2024-05-02~ (창고 전체 wh ALL) · **반품** 2024-05-02~ (**2025년 전 반품은 9003 반품창고** — 9001·9102만 보면 0) · **이동**(Dsdv0030 rt_yn Y, 이동창고 9999, O11) 2024-09-19~ · **RT 지시**(Sprd0040) 2026-03-14~(그 전엔 ERP RT 지시 자체가 없음, 8/16~9/15도 0건). 조회 GET `?coverage=1`, `?kind=출고|반품|이동&from&to[&shop=코드][&rows=N]`.
  기본 동작(옵션 없이)은 그대로 9001/9001·9102/rt_yn N.
- **반품 창고 9102·본사확정 자동화 1단계(2026-12-22 소천님)**: 매장 반품은 **9102 창고**(반품창고)로 들어옴 → `fetch-ship-return.js` 반품현황을 9001·9102 둘 다 받음(env ERP_RTN_WHS, 12/1~22 반품 9,388 → 19,861장, 12/15 411 → 982장).
  재고MD님이 아침에 누르는 본사확정 = **FSDSRN0020 "채널반품의뢰 확정"** `/fs/dsrn/Dsrn0020.do` mainList(from_dt·to_dt·wh_cd 9102·src_gb ""전체/1확정/2미확정, outDs 의뢰별·outDs2 박스별)·subList(SKU). 확정 = mainSave(체크 줄 + p_wrk_dt·p_wrk_no·p_wrk_gb·p_loc_use_yn), 취소 = mainDelete — **아직 부르지 않음(소천님·재고MD 합의 전)**.
  **같은 날 소천님: 자동 확정 OK** — **평일(토·일·공휴일 제외) 8:30**, 오늘 의뢰는 빼고 **전날까지** 미확정 의뢰를 확정(재고MD님이 출근해서 확인·필요하면 확정취소). 판매일자 있는 줄·RFID는 남기고 알림.
  `fetch-rtn-confirm.js --confirm [--live]`(스케줄 `schedule-style-channel-upload.js` RTN_CONFIRM_TIME, isWorkday): mainList → getMaxWrkNo(오늘) → 반품유형 = CommonDs getRtnWrkGbList(opt R11) 첫 줄 → mainSave(체크 줄 chk=1·loc_cd 11-11-11-11A, 추가 변수 p_wrk_dt·p_wrk_no·p_wrk_gb·p_loc_use_yn Y·p_rmrk(화면 버그로 loc_use_yn 값)) → 다시 조회해 전표 확인.
  **실제 확정은 erp-agent\rtn-confirm-live.txt 파일이 있을 때만**(없으면 미리보기 — 보낼 요청을 logs/rtn-confirm-request-YYYYMMDD.json에 남김). 행 상태(rowType)는 erp-mi.js에 옵션 추가(기본 1 그대로, 확정은 env ERP_RTN_ROWTYPE 기본 4=수정) — 소천님 결정으로 Fiddler 대조 없이 **12/23부터 실제 확정 켬**(rtn-confirm-live.txt 만듦). 확정 뒤 다시 조회해 전표 생긴 건수를 알림, 안 된 건 🚨. 첫날 결과로 rowType 등 형식 확인할 것.
  **2026-12-23 첫 실확정 실패 → Fiddler로 고침**: 8:30 mainSave가 ErrorCode 0인데 확정 0건(의뢰별 줄·확정수량 0·상태 4로 보냈음). 소천님 화면 확정 캡처(erp-agent\rtn-confirm.saz, 송도 12/22 65장)로 본 실제 순서 =
  ① subList(의뢰 한 건 SKU 줄) → ② **subSave**(vars p_wh_cd·p_box_no "전체", SKU 줄 **전부 상태 4**: chk 1·conf_qty = rqst_qty·diff_qty 0, 각 줄 뒤에 **u16 행번호 + 원래 값**) → ③ mainList(그 매장·의뢰일) 박스 줄(확정수량·로케이션 채워져 옴)
  → ④ mainSave(**박스 줄**(outDs2 22열) chk 1·**상태 1**, p_wrk_dt·p_wrk_no·p_wrk_gb(R1)·p_loc_use_yn Y·p_rmrk Y) → 박스마다 전표(261223-42002-00003~6). getMaxWrkNo는 wh_cd 비워서.
  erp-mi.js: 행에 `__st`·`__orig`·`__idx`가 있으면 수정 행 형식으로 씀, erp-mi-client.js `colDefs`(응답 열 정의 그대로) — 캡처 요청 3개(subSave·mainSave·subList)를 다시 만들어 **바이트까지 같음** 확인.
  fetch-rtn-confirm.js가 위 순서대로(저장 뒤 박스 확정수량 ≠ 의뢰면 그 건은 확정 안 함). 12/24 8:30 첫 적용.
  알림 = 대시보드 POST `/api/telegram` {notify:"rtnconfirm", text, link}(받을알림 rtnconfirm = 소천님 1:1, 버튼 주소는 전체 주소로 바꿔 보냄).
  PC `fetch-rtn-confirm.js`(조회 모드는 mainList·subList·getMaxWrkNo 외 호출 막음, run-now 허용). 12/8~22 실측: 60건·5,589장 전부 확정, 확정수량 = 의뢰수량(차이 0, 박스 356개도 0), 로케이션 11-11-11-11A·작업차수 1·RFID N·정상 — 그대로 확정하는 패턴, 의뢰→확정 0~5일(당일 20·다음 날 28).
- **물류재고 지금 갱신 버튼(2026-12-26 소천님)**: 재고MD님이 ERP로 출고·RT를 낸 직후엔 30분 주기 갱신 전이라 창고 가용이 안 맞음 → 출고·RT 화면 "창고 가용 ○ 기준" 옆 "🔄 물류재고 지금 갱신".
  POST `/api/onoff-stock-refresh` {request:true} → MARK_DB `물류재고_갱신요청`(A2 한 줄: 요청시각·상태 대기/처리중/완료/실패·처리시작·처리끝·결과, 대기·처리중이 3분 안이면 새로 안 만듦) → PC `schedule-style-channel-upload.js` `checkWarehouseRefresh`가 15초마다 `?pending=1` 확인 → fetch-onoff-stock.js(조회 약 10초 + 저장 약 6~14초) + fetch-rt-orders.js → POST {status, result}. 화면은 5초마다 GET으로 확인(4분 넘으면 PC 꺼짐 안내). 예상 40초~1분.
- **📦 입고 알림(2026-12-07 소천님, `lib/inboundShipAlerts.ts`, GET/POST `/api/inbound-alerts`, `components/InboundAlertsCard.tsx`)**: 출고·RT 탭 🚚 출고 화면 맨 아래, 기본 접힘.
  `재고입고이력`(PIP 업로드 때마다 스타일+컬러 물류재고(PIP 25열), 업로드 날짜별·10일 보관 — 예전 "재고 대량입고 알림"과 같은 원본)의 최신 날짜 vs 그 전 날짜 → **200장↑ 늘어난 스타일·컬러 = 입고**(2026-12-08 소천님 10→200, 그 아래 대기 줄은 정리) → MARK_DB `입고알림_출고`(스타일·칼라·입고일·입고전·입고후·입고량·상태·처리시각)에 "대기".
  열 때마다 갱신: 다음 날 이후 물류재고가 입고 뒤 재고에서 **입고량의 30%↑·5장↑ 줄면 "출고됨"**으로 빠짐(물류재고엔 온라인 출고도 섞여서 조금 줄어든 건 무시), "출고X" 버튼 = 바로 낼 필요 없는 것(사은품 등) 빼기(최근 처리 내역에서 되돌리기), 14일 지난 대기는 만료.
  아직 비교 안 한 이력 날짜 쌍을 차례로 처리(헤더 I1 "처리:날짜"), 처음 채우기 `?from=YYYY-MM-DD`(12/7에 11/30부터 채움), 점검 `?probe=1`(날짜 쌍별 기준↑ 증가 수, 안 씀). 줄 수가 5%↑ 늘어난 날(12/5 PIP 년도 5년 확장)엔 전날 없던 품번은 입고로 안 봄. 주말 데이터(토·일 기준 업로드)는 입고 0이 정상.
  표: 입고일·상품(사진·이름 = 보관 상품정보)·컬러·입고량·물류재고(입고전→지금)·가용(오프)(물류가용재고_스냅샷). 예전 "재고 대량입고 알림"(저소진·프로모션 탭, 100장↑·2일 전 대비, `재고입고알림_활성`)은 그대로 둠.

### 재고MD 툴 3종 (2026-11-19, `lib/mdTools.ts`, POST `/api/md-tools {tool}`, `components/MdToolPanels.tsx`) — 재고CTRL 하위 탭
- **팩토리아울렛**(tool=outlet): 원본 "팩토리아울렛 판매분" 그대로 — 매장 이름에 "용인" 포함 채널(42005)의 SKU, 재고주수로 품절임박/보충 판단,
  창고 가용(오프)에서 **매장당 최대 10장(maxHold)까지만** 출고(RT 없음). 매장 재고·누계 = PIP 매장 재고 스냅샷.
  ⚠ **용인·무신사 등 인샵 매장은 Daily_Sales_History에 없음**(2026-11-19 확인) → 기간판매는 **PIP 보관 시트 판매_일별**(readArchivedSales)에서 읽고,
  보관에 있는 날 수로 주간판매 환산. 11/12~17은 11/19 run-now로 보관 채움(밤 백필은 오래된 날짜부터라 최근 주가 비어 있었음).
- **온라인 이관요청**(tool=online): 오프라인(isPromoExcludedStore 제외) 최근 28일 판매 SKU BEST N(기본 50) + 1/2/3주전 →
  온라인이관_재고_스냅샷(ERP 자동) 가용(오프) < 30 & 가용(온) ≥ 10이면 대상(기준은 화면에서). 품번 직접 조회 모드. 엑셀 = 원본 양식(이관요청리스트 + 전체 참고 시트, 요청수량·비고 입력칸).
  BEST엔 DSH에 없는 용인·무신사 판매는 안 들어감.
- **저소진 랭킹**(tool=slow): 스타일 단위 소진율 = 기간판매 ÷ (기간판매 + 22개 매장 재고(출고RT_설정 매장 목록) + 물류 가용(오프)), 매장재고 있는 품번 먼저 → 소진율 낮은 순.
  기간 7/14/28/56일 선택, 매장 칩 선택(기본 전체 — 고르면 소진율 = 그 매장들 판매÷(판매+그 매장 재고), 물류 제외; 응답 rows[].by={코드:[재고,판매]}), 품목/년도/시즌 칩 필터(ACC·기타 기본 제외, 브라우저 기억), 스타일 정보 = PIP 시트 A:S.
- Daily_Sales_History를 7일씩 읽고 판매 있는 줄만 모음(`push(...큰배열)`로 콜스택 초과를 실제로 겪음).

### 전사지시(Layer 0, VMD탭) — 별개 시스템
- `lib/dataBuilder.ts`의 `styleDirectives`: 매장 확산도(오프라인 12곳↑ × 재고10장↑) 자격필터
  → 창고재고500장 기준 × 2주판매추이로 4분류(주력상품-공급형/소진필요/주력상품-회전형/관찰)
  → 매장별 갭 체크("투입필요" 플래그, 재고10장 미만 매장).
- **이 "투입필요"는 오늘 만든 매장탭의 "재고 대량입고 판매어필" 카드와는 다른 개념** —
  전사지시는 "매장에 부족하니 넣어라", 매장탭 신규카드는 "이미 많이 들어왔는데 안 팔리니
  독려하라". 헷갈리지 않게 구분.

### 온톨로지 레이어 (Channel_Master, Action_Log)
- `Channel_Master` 시트: 채널명→타입(오프라인매장/자사몰/온라인마켓/위탁/면세/기타) 분류.
  `isOnlineChannel()`이 먼저 이걸 확인하고 없으면 키워드 휴리스틱 폴백.
- `Action_Log` 시트: 결정→실행→전후상태 기록. 지금은 Logic Center "반영완료 표시"에만 연결됨 —
  RT이관/가격변경/프로모션 집행에도 연결하면 실제 효과 추적 가능(다음 과제로 남아있음).

### 이메일 알림 인프라 (`lib/alerts.ts`, Resend API)
- **2026-11-27 메일이 실제론 안 나가고 있었음**(로그 "메일 못 보냄"): 보내는 주소가 Resend 테스트용(onboarding@resend.dev)이라 가입 메일로만 발송 가능 → 소천님이 Resend에 generalidea.co.kr 도메인 인증 진행 중(하이웍스 메일, DNS에 Resend 레코드 추가 — 기존 MX는 그대로). Verified 뒤 Vercel `ALERT_EMAIL_FROM`·`ALERT_EMAIL_TO` 넣기. 점검 GET `/api/inshop-verify?mailcheck=1`(발송 없음).
- **카카오톡 "나에게 보내기"(2026-11-27, `lib/kakao.ts`)**: `sendEmailAlert`가 메일 전에 같은 알림을 카톡 "나와의 채팅"으로도 보냄(200자, "대시보드 열기" 버튼) — 소천님이 받아서 팀방에 전달. Vercel `KAKAO_REST_KEY`(선택 `KAKAO_CLIENT_SECRET`), 카카오 앱 Redirect URI `/api/kakao/callback`·동의항목 talk_message.
  연결: `/api/kakao/login` 한 번 → 토큰 MARK_DB `카카오_토큰` A2. 상태 GET `/api/kakao/test`, 테스트 POST {text}. refresh 토큰(약 2달)은 매일 5:00 `auto-special-offer-actuals` 크론이 1달 안 남으면 연장(`kakaoKeepAlive`).
- **2026-11-27 소천님: 메일은 안 보내고(Resend 안 씀, 다시 켜려면 Vercel `ALERT_EMAIL_ENABLED=1`), 알림은 매일 9:20에 카톡 한 번에**(`lib/dailyDigest.ts`):
  `sendEmailAlert`는 MARK_DB `알림_대기`(생긴시각·제목·내용·보낸시각)에 쌓기만 함(호출부엔 ok:true). 9:20 크론(sales-summary-drive-import slot 0920 → "09:30") 끝에 `sendDailyDigest(check)`:
  ① 어제 매출(매출탭 화이트리스트 합, 전주 동요일 대비) ② 인샵 업로드 검증 최근 매출일(일치/확인필요 채널) ③ 용인·무신사 반영 ④ PIP(시트 기준일자·줄 수·보관 시트에 어제 있는지, 2026-11-28 추가) ⑤ 물류가용재고(오늘 갱신 시각·줄 수, 물류가용재고_스냅샷_메타)·보관 재고_일별(어제 있는지) ⑥ 그 외 쌓인 알림 제목 → 200자씩 나눠 카톡 여러 통, 성공하면 쌓인 줄에 보낸 시각.
  **2026-12-16 소천님**: 카톡은 글자색이 안 돼 문제 줄이 안 보였음(12/15 무신사 누락) → 문제 줄(⚠·못 읽음)은 🔴로 시작·⚠→🚨, 제목 밑에 "🚨🚨 확인필요 N건" + 👉 항목 요약(없으면 "✅ 전부 정상").
  같은 날: ③에 **롯데면세(81028)·신라면세(91003)** 어제 매출 들어왔는지도 확인(`checkLateStores` lotteOk·shillaOk — 금액/수량 0이면 "매출 없음", 실제로 하나도 안 팔린 날도 뜰 수 있음).
  ②도 용인·한컬렉션·롯데면세·신라면세 중 검증 기록이 아예 없는 채널은 확인필요(12/15 롯데면세가 새벽 조회 실패로 목록에서 빠져 "모두 일치"로 보였음).
  지금 한 번: POST `/api/kakao/test` {digest:true}. ⚠ 인샵 검증 9:40 재확인 결과는 다음 날 아침에 반영.
- **카톡 매출 리뷰(2026-11-27 소천님, `lib/salesReview.ts`, GET `/api/kakao/review`, 크론 UTC 23:00 = KST 8:00)**: 매일 **전일 리뷰**(매출·목표 달성·전주 동요일·전년·동일매장, 월 누계, 형태별 전주비, 매장 신장/부진 3곳(전주 동요일 차액 순, 인샵 제외), 서울 기온, 품번 TOP5(PIP 보관), 진행 중 스오크 실적/목표, 무신사 없으면 "미반영" 표시)
  + **월요일엔 전주 리뷰**(회의 탭 `buildMeetingAuto` 지난주 칸 글 + 이번주 스오크 일정). 200자씩 여러 통, 버튼 = /meeting. 보낸 기록 MARK_DB `카톡리뷰_로그`(같은 날·같은 종류 한 번만).
  **2026-11-28**: 전일 리뷰에 🎯 월 착지 예상(매출탭과 같은 방식 — 매장별 실적 + 남은 날 × 최근 8주 같은 요일 평균, 월 목표 대비·전년 같은 달 대비) 추가.
  11/19 리뷰가 매출 0으로 저장된 일(시트 읽기 한도 추정) → `withRetry`: 매출탭에 그날 매출이 없으면 20·40·60초 뒤 다시 읽고, 그래도 없으면 오류(0원 리뷰 저장 안 함, 주간도 매출 0이면 같음).
  8:30(UTC 23:30) 크론 하나 더 = 8:00이 실패했을 때 재시도(이미 보냈으면 건너뜀).
  수동: `?kind=daily|weekly&day=&week=&dryRun=1&force=1`. 카톡 토큰은 실행 안에서 메모리 캐시(여러 통 보낼 때 시트 읽기 한도 429를 실제로 겪음).
  **같은 날 변경(소천님)**: 리뷰는 **요약 한 통 + "자세히 보기" → `/review?kind=&key=`**(메뉴 "리뷰", `components/ReviewViewer.tsx`: 일간/주간 탭, ◀▶·날짜 고르기, 지난 리뷰 목록, 다시 만들기).
  본문은 MARK_DB `카톡리뷰_기록`(종류·기준·저장시각·요약·본문)에 매일 저장, 저장 안 된 과거 날짜·주는 열면 만들어 저장(GET `/api/review?kind&key[&rebuild=1]`, `?list=1`).
  **표 화면(2026-12-07 소천님)**: 폰에서 글이 읽기 어려워 화면은 표(`components/ReviewTables.tsx` DailyTables/WeeklyTables — 매출 큰 카드·전주/전년/동일매장, 월 누계·착지, 형태별, 매장 신장/부진, TOP5(사진), 스오크 진척, 날씨, 주간은 프로모션·이번주 스오크 일정), 글은 읽어주기용으로 뒤에 숨김("📝 읽어주는 글 보기"로 뒤집기). 숫자는 `buildDailyReview`/`buildWeeklyReview`가 `data`로 같이 만들어 `카톡리뷰_기록` **F열 "표데이터"**(JSON)에 저장(주간은 `buildMeetingAuto` facts에 good/bad/promo/upcoming 추가). F열 없는 예전 리뷰는 열면 뒤에서 한 번 다시 만들어 표로 바꿈.
  **프로모션 합계 중복 제거(2026-12-07 소천님)**: 같은 품번이 여러 프로모션에 들어 있으면(블프 단독특가 ⊃ 에센셜 등) IMC 현황 요약 합계·엑셀 합계(`sumAll`, "(중복 N 제외)")·회의 지난주 프로모션 실적·비중·리뷰 표 합계는 품번 한 번만 셈(11/30주 비중 103%였음). 그룹별 줄은 그대로.
  **중간 리뷰(2026-12-07 소천님, `lib/middayReview.ts`, kind "midday", 리뷰 탭 일간·**중간**·주간)**: 매일 **15:05 KST 크론**(2026-12-07 소천님 15:10→15:05, UTC 06:05 `/api/kakao/review?kind=midday`, 15:20 재시도 — 이미 보냈으면 다시 안 만듦) = 15시 실시간 갱신(PC sales-refresh 10분 간격) 뒤 기점으로 오늘 마감 예측 → 카톡 요약 + 표(`MiddayTables`: 예상 마감·목표%, 지금까지/지난주 같은 시각/지난주 마감, 매장별 지금까지·전주 동시각·예상(매장별 8주 같은 요일 평균), 오늘 TOP5). 지금까지 = Daily_Sales_History 오늘 줄(실시간 탭과 같은 값), 예측 = 실시간 탭 예상 마감과 같은 방식(지금까지 + (1−시각 비율) × 같은 요일 8주 평균 × 보정계수), 실시간 매장만(위탁·용인 제외). **전주비** = 지난주 같은 요일 중간 리뷰 저장본(`raw` 매장별, 같은 시 기점) → 없으면 `Realtime_Hourly_Snapshot` 지난주 같은 시 줄(그 시간대 마지막 갱신값이라 근사). 지난주 마감 = 정시 22:00 줄. 지난 날짜를 새로 만들면 그날 15:00 정시 줄로(시각 비율은 15:30 기준). `/api/review?kind=midday&key=오늘` 허용(열면 지금 기점으로 만들어 저장).
  **같은 날 추가**: 탭 이름 "중간" → **"15시"**(글 제목도 "15시 리뷰", kind는 그대로 midday). **정시 기록 누락 해결**: `/api/erp-daily-sales-import`가 오늘 매출 upsert(onlyFields에 amount, PC sales-refresh 10분마다)를 받을 때마다 `recordRealtimeHourlySnapshot()`(운영 11~22시, 같은 시간대 줄 덮어씀 → 그 시간 마지막 갱신값 ≈ HH:5x) — 예전엔 GitHub Actions 정시 호출만 기대서 14·15시 등이 자주 빠졌음. 그래서 중간 리뷰 보간은 "HH:00" 줄 = HH:55 값으로 봄.
  **받는 사람 추가(2026-12-07 소천님, `lib/kakaoRecipients.ts`)**: 받는 분이 `/api/kakao/login?r=<이름>`을 자기 폰에서 열고 카카오 로그인(talk_message) → MARK_DB `카카오_수신자`(이름·토큰·연결시각·받을알림 daily/midday/weekly/digest·마지막결과)에 저장, 그분 "나와의 채팅"으로 리뷰 요약이 같이 감(`sendSummary`가 `sendToRecipients(kind)`). 카카오 개발자 앱에 그분이 **팀원**이어야 연결됨(심사 전). 리뷰 탭 아래 "📮 카톡 리뷰 받는 사람" 카드(`KakaoRecipientsCard`, GET/POST `/api/kakao/recipients`): 링크 복사·받을 알림 칩·시험·빼기. refresh 연장은 5:00 크론에서 `recipientsKeepAlive`. 첫 대상: 팀장님(카카오 neo0128@hanmail.net, 팀원 뷰어 권한). 아침 점검(digest)은 기본으로 안 받음(카드에서 "아침 점검" 칩을 켜면 `sendDailyDigest`가 같이 보냄).
  **🔊 읽어주기** = POST `/api/review/tts`(`lib/speechText.ts` toSpeech로 "121백→1억 2,100만원", "+2%→2퍼센트 증가" 등 바꿈) → Google Cloud TTS(서비스 계정, 목소리 ko-KR-Chirp3-HD-Aoede → Neural2-A, env TTS_VOICE),
  읽는 속도 기본 0.9(2026-11-29, 예전 1.05 — 화면 선택칸 0.75~1.1, 브라우저 기억). 8:00 크론이 리뷰 글 저장과 함께 소리도 미리 만들어 둠(`lib/reviewTts.ts` synthReview, 결과 응답 tts).   한 번 만든 소리는 드라이브(GOOGLE_DRIVE 폴더)에 mp3로 저장, MARK_DB `카톡리뷰_음성`(해시·파일ID·목소리) — 같은 글은 다시 요청 안 함(요금 = 글 하나당 한 번).
  **프로젝트 24347967100에 Cloud Text-to-Speech API 사용 설정 필요**(안 되어 있으면 기기 브라우저 목소리로 대신 읽음). 9:20 점검 알림은 버튼 없음(`sendKakaoMemo(..., {button:false})` = buttons []).
- **무신사 밤 업로드로 아침 일정 당김(2026-11-27 소천님)**: 소천님이 **매일(주말 포함) 밤 10~12시**에 무신사 정산 파일을 받음 → watch-musinsa가 바로 ERP에 올리고, 밤 21:30 이후엔 따로 갱신 안 함(새벽 0:10·2:18 개인시트 → 3:00 PIP·보관 → 4:00 매출탭에 같이 들어감).
  카톡 아침 점검 알림 9:20 → **7:50**(`/api/kakao/digest`, 크론 UTC 22:50, 9:20 import 끝의 digest는 뺌), PC 인샵 검증 2:45·**7:30**·9:40(다시 확인은 7:30 뒤부터 20분마다),
  `checkLateStores` 무신사는 근무일 규칙 없이 **매일 어제 하루** 확인, 매출탭 배너는 새벽 4:00 갱신 뒤면 바로 판정(빠지면 "9:20에 한 번 더 가져와요"). **9:20 아침 갱신은 안전장치로 그대로**(깜빡한 날·늦게 올린 날용, 9:15 뒤 올리면 watch-musinsa가 갱신까지 돌림).
- **2026-11-29 아침 카톡이 안 감**: 7:50 점검·8:00/8:30 리뷰 모두 카카오가 "this access token is already expired"(-401)로 거절(`카톡리뷰_로그` fail, 저장된 만료시각상으론 유효했음).
  → `sendKakaoMemo`가 401이면 refresh 토큰으로 새 access 토큰을 받아 한 번 더 보냄. 발송 기록 점검: GET `/api/kakao/review?log=1`(카톡리뷰_로그·알림_대기 최근 줄).
  **2026-11-30 또 실패**(8:00 리뷰, 401 재시도 후에도 fail, 같은 토큰이 20분 뒤엔 정상 발송) → 실패하면 30초·1분 쉬고 시트 토큰 다시 읽어 재발송(소천님), 10분 뒤는 재시도 크론(점검 8:05 `?retry=1`·리뷰 8:10, 이미 보냈으면 건너뜀, 리뷰 8:30도 그대로)(같은 토큰 2번 실패하면 새로 받음),
  메모리 토큰 캐시는 3분만(전날 따뜻한 서버의 예전 토큰 방지). 카톡리뷰_로그 E열에 실패/재시도 이유, 아침 점검도 종류 "digest"로 기록.
  **2026-12-01 원인 단서**: 카카오 access_token_info로는 토큰이 유효(200)한데 memo 발송만 -401 "already expired" — 밤새 끊긴 토큰을 아침에 처음 새로 받은 직후 몇 분간만 거절(7:50~7:57 실패, 8:00 이후 정상, 오후에 새로 받은 토큰은 바로 됨).
  → 크론 KST 7:20(UTC 22:20) `/api/kakao/test?warm=1`로 미리 새로 받아 둠.
  **2026-12-08 15시 리뷰 안 감**: 15:07·15:22 소천님·팀장님 둘 다 -401 — 이번엔 새로 받은 토큰이 access_token_info로도 401(1시간 뒤에도), 같은 refresh로 다시 받은 토큰은 바로 200.
  → `refreshVerified`(새로 받으면 access_token_info로 확인, 안 되면 3·6초 뒤 다시 받음, 최대 3번)를 소천님·받는 사람 둘 다 씀, 발송 실패 때 토큰이 죽었으면 기다리지 않고 바로 새로 받음.
  저장본 그대로 다시 보내기: `/api/kakao/review?kind=midday|daily&day=YYYY-MM-DD&resend=1`(다시 안 만듦, 로그 "저장본 재발송").
  **2026-12-09 또 15시 실패**(소천님·팀장님, 새로 연결한 한선아님은 성공): 7:20에 받은 토큰이 13:20쯤 만료 → 15:05에 처음 새로 받은 토큰이 거절(아침 12/1과 같은 패턴 — 만료된 뒤 처음 새로 받으면 한동안 안 됨, 새로 받아도 같음).
  같은 시각 새로 받기를 두 번 해도 예전 토큰은 안 죽음(확인). → **만료 전에 미리 새로 받기**: warm 크론 KST 7:20 + **12:50·14:35**(UTC 03:50·05:35), warm이 받는 분 토큰도 같이(`warmRecipients`).
  **2026-12-15 15시 리뷰가 팀장님·한선아님께 안 감**(소천님은 받음): 두 분 기록이 아침 8:00 daily ok에서 멈춰 있었음 — 받는 사람 목록(`카카오_수신자`) 읽기가 시트 읽기 한도(429, 그 시간 재고조사 화면·매출 가져오기 등과 겹침)로 실패하면 `.catch(() => [])`로 빈 목록이 돼 아무에게도 안 보내고 기록도 없이 끝났음.
  → `readAll`이 10·20·30초 뒤 다시 읽고 그래도 안 되면 오류(로그 E열에 "받는분 실패 …"), **재시도 크론(15:20·8:10·8:30)이 "이미 보냄"으로 건너뛸 때 오늘 이 리뷰를 못 받은 분께 저장본 요약을 다시 보냄**(`resendMissingOthers`, `onlyMissing` = 그분 마지막 기록이 "오늘 … 종류 ok"면 건너뜀, 로그 종류 "midday-받는분" 등).
  받는 분 토큰 점검·복구: GET `/api/kakao/recipients?diag=이름`(저장 토큰 확인 → 새로 받아 되는 걸 저장). 그분께만 다시 보내기 = POST `/api/kakao/recipients` {name, test:글, link:"/review?..."}. 점검: GET `/api/kakao/test?diag=1`(저장 토큰 카카오 확인), `?diag=refresh`(새로 받고 바로 확인).
- **배민 한 장(2026-12-24 소천님)**: 15시 리뷰·전일 리뷰 텔레그램에 리뷰 이미지 다음 **배민 이미지 한 장** 더(`sendTelegramReview`, 로그 종류 "midday-telegram-baemin" 등, 배민 매출 없으면 안 보냄). 화면 `/review/baemin-shot?kind=midday|daily&key=` — midday = 실시간 탭 배민 카드(그 시각 `/api/realtime`), daily = 매출탭 배민(전일·이번달·오픈 이후, 매장별) + 전일 잘 팔린 상품. PNG = `/api/review/png?kind&key&baemin=1`.
- **2026-12-24 소천님: 카톡 알림 끔 → 텔레그램만**: `lib/kakao.ts` `kakaoEnabled()`(Vercel `KAKAO_ENABLED=1`일 때만 켜짐) — 꺼져 있으면 `sendKakaoMemo`는 보낸 걸로(ok, skipped) 처리해 재시도 크론이 같은 리뷰를 또 만들거나 텔레그램을 겹쳐 보내지 않음, `sendToRecipients`(팀장님 등)도 안 보냄(연결 시험 "test"만). 토큰 연장 크론은 그대로(다시 켜기 쉽게).
- **텔레그램(2026-12-21 소천님, `lib/telegram.ts`, `/api/telegram`)**: 카톡 "나에게 보내기"는 알림이 안 울려서 같이 보냄. 봇 **@general_so_bot**(토큰 Vercel `TELEGRAM_BOT_TOKEN`, 숫자:문자 46자 — 처음엔 콜론 앞이 빠져 "Not Found"였음).
  받는 곳 MARK_DB `텔레그램_수신`(대화ID·이름·종류·받을알림·연결시각·마지막결과): 팀 채널 **TEAM AEDI**(채널 — 봇이 관리자여야 게시됨) = daily,weekly,midday / 소천님 1:1 = digest(아침 점검).
  새 방 찾기 = 봇 초대 후 `/start@general_so_bot` → GET `/api/telegram?setup=1`(getUpdates). 받을 알림 POST {id, kinds}, 시험 POST {id, test, link, review:{kind,key}}. 토큰 모양 점검 `?diag=1`.
  리뷰(`salesReview.sendSummary`) = 카톡 뒤에 **리뷰 화면 PNG + 요약 글**(`sendTelegramReview`, 같은 리뷰 한 번만 — 로그 종류 "daily-telegram" 등, 재시도 크론의 resendMissingOthers에서 못 간 것 다시). 아침 점검(`dailyDigest`) = 글 한 통("digest-telegram").
  PNG = `/api/review/png?kind&key`(`lib/reviewPng.ts`, Vercel 함수 안 헤드리스 크롬 @sparticuz/chromium 158 + puppeteer-core 26.3, next.config에 external·tracing include — 이 함수에만 크롬 묶임, 다른 곳은 `lib/reviewPngFetch.ts`로 HTTP 호출)
  → 찍는 화면 `/review/shot`(표만, 520px, ×2 = 1040px 폭, localStorage mark_auth로 로그인 통과, body data-shot-ready). 약 7초.
- **2026-12-18 소천님: 한선아님 결혼 덕담**: 12/19(토) 8:01 한선아님께만 한 통(`sendWeddingWish`, GET `/api/kakao/review?kind=wedding`). 크론 두 줄은 2026-12-22에 뺌(코드는 남음).
- 이미 구축되어 있고 **재사용 대상**: 일간매출 스냅샷 누락 알림, PIP 대용량 업로드 실패 알림
  등에서 이미 씀. 새 알림 기능 만들 때 이 인프라 그대로 재사용하면 됨.
- 환경변수: `RESEND_API_KEY`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM`(선택).
- Vercel 크론 개수 이미 여러 개 등록되어 있음(일간/주간/월간 스냅샷, 날씨, 스페셜오퍼실적,
  주간목표캡처, 일간매출체크 등) — 요금제 크론 개수 제한 있을 수 있으니 새 크론 추가 시 확인.

### 실시간재고조회 + 바코드 스캔 (매장탭 하단, StoreBriefV2.tsx)
- `/api/store-stock-lookup`: 품번 입력 → 컬러별(+최근 데이터는 사이즈별) 현재재고.
  재고는 최근 날짜 스냅샷, 합산 아님.
- 이 매장 이력엔 없지만 상품360(전사기준)엔 있는 컬러는 **"이 매장 정보 없음"으로 정직하게
  표시**(숫자 지어내지 않음).
- **2026-08-03 이전 데이터는 사이즈 자리에 판매가가 잘못 들어가있던 버그**가 있었음
  (`looksLikeRealSize()`로 필터링해서 회피) — 오늘 세션에서 발견한 PIP 사이즈컬럼 이슈와는
  별개 건이지만, 비슷한 시기에 데이터 포맷 문제가 반복됐던 걸 보면 원본 데이터 소스 자체가
  종종 구조 변경되는 것으로 보임.
- 오늘(2026-09) 세션에서 사진업로드/카메라스캔 인식률 개선함(qrbox 제한 제거, 9구역 타일링
  재시도) — 이건 기존 `formatsToSupport`(CODE_128 등) 설정과 같이 동작.

## 재고 대량입고 알림 (재고컨트롤 탭, 오늘 신규)

- `재고입고이력` 시트(최근 10일 롤링 보관) + `재고입고알림_활성` 시트(상태 유지) 두 개로 관리.
- **"한번 뜨면 확인 전에 사라지면 안 되고, 재고가 실제로 줄면(투입/판매) 사라져야 한다"**는 요구사항
  때문에, 단순 "2일전 대비 비교"가 아니라 **활성 알림 상태를 저장**하는 방식으로 만듦.
- 기준: 100장 이상 증가, 2일 전 대비, 해제는 peak 대비 30% 감소.
- PIP 파일의 스타일+컬러별 재고(사이즈 합산 필요)를 매일 업로드 시 같이 저장.

## 매장탭(StoreBriefV2.tsx) 히스토리

- 최초 버전(MARK 6.56): 날씨행동지침, 우리매장 특화상품(전사대비 1.8배↑), 재고워닝, 최근입고
  신상품(21일 이내+재고>0). storeOutperformers 최소 3개 이상 판매된 것만 후보(노이즈 방지).
- 오늘(2026-09) 추가/변경: 품번표시, 매출 반올림표시(`man()`, 소수점 없이), 날씨 최저/최고기온
  표시, 판매급증 리뷰(최근3일 vs 이전14일 비교, storeOutperformers와는 다른 개념 — 시간축 비교),
  재고 대량입고 판매어필 카드(신규), 재고확인/재고회전율 카드는 **삭제**(중복/혼란스럽다는 피드백).
- 이번달 진척 카드 아래 평일/주말 필요매출 카드 추가(주말=평일의 1.3배 가중치, 실측 데이터
  생기면 조정 필요).

## 라운딩 탭 재고 점검 (2026-10-28, `lib/roundingInventory.ts`, `components/RoundingInventoryPanel.tsx`)

- 매장 방문 때 그 매장 재고를 전사와 비교: ① 요약(총재고·2주평균 주간판매·재고주수·지난주 대비·순위)
  ②③ 전사 2주 판매 TOP20 중 품절/품절임박(≤2주)/사이즈깨짐(전사 2주 5장↑ SKU가 0) 품번 10개 + SKU별 창고 가용(오프)
  ④ 보충(재고0·2주판매0·누적5↑·전사 2주 2장↑, 재런칭 예전코드 제외) ⑥ 신상품(전사 PIP 누적판매의 85%↑가 최근 3주,
  판매율이 전사의 60% 미만·재고3↑·전사 매장당 3주 판매 2↑이면 저조). RT·정체재고 블록은 소천님 요청으로 뺌.
- **Daily_Sales_History는 하루치에 전 SKU 재고가 담겨 있어 6주를 한 번에 읽으면 문자열 한도 초과**(실측) →
  7일씩 3번 나눠 읽음. 하루 한 번 전 매장 계산(~25초) 후 `라운딩_재고점검` 시트에 저장(meta에 매장별 행 위치),
  매장 열 때는 그 행만 읽음.
- "지난주 대비 재고"는 `매장별_재고_일별합계` 시트(새벽 PIP finish + 계산 때 기록, 90일)로 비교 — 2026-10-28부터 쌓임.
- 조치는 `라운딩_지적사항`에 영역 "재고관리"로 합쳐 저장(L~O열: 대상 STYLE 또는 STYLE|COLOR|SIZE, 조치유형, 기한,
  당시수치 JSON). 다음 방문 때 당시 재고·판매 → 지금 값을 같이 보여줌. 반복 판정은 대상까지 같을 때만.

- 매장별 **라운딩 보고서 엑셀**: `/api/rounding/report?store=&visitId=`(없으면 최근 방문). 예전 `매장방문기록_모듈.xlsx`의
  "입점이력_보고서" 양식(매출·재고 / 점수·직전대비 / 총평 / 영역별 O·X / 미해결 지적 / 사진) + 재고 점검 요약 + 재고 조치(남길 때→지금),
  상세는 "재고점검" 시트. 라운딩 탭 자동입력 카드 오른쪽 위 버튼, 방문 이력 표 "엑셀".

## 매출탭 자동갱신 (2026-10-28)

- **2026-11-22 소천님: 무신사는 근무일(월~금·공휴일 제외) 아침에만 ERP에 올라감** → PC 9:20 PIP 다시 받기는 근무일에만, 보관은 "직전 근무일~어제" 전부 다시 저장
  (월요일 = 금·토·일, `refreshArchiveDates`, 공휴일은 PC `KOREAN_HOLIDAYS` — 대시보드 lib/koreanHolidays.ts와 같이 해마다 추가). 주말 낮 보관은 7:00~21:50 한 구간.
  매출탭 배너 `checkLateStores`: 오늘이 쉬는 날이면 무신사 확인 안 함(musinsaSkipped), 근무일이면 직전 근무일~어제 날짜마다 무신사 매출 있는지(musinsaMissingDates).
- **2026-11-22 소천님: 용인 자동화로 오전 갱신 9:30 → 9:20**(크론 `?slot=0920`, 개인시트 동기화 9:27→9:17, PIP 다시 받기 9:30→9:20, 주간데이터·회의 자동 갱신 9:30 — 9:20 다시 받기·어제 보관이 끝날 때까지 기다림, 주말 보관 첫 구간 ~9:10). 아래 9:30은 예전 기록.
- 매출탭 데이터 = 드라이브 "전체매출" 파일 → `/api/sales-summary-drive-import`. 크론 **KST 4:00(`?slot=0400`)·9:30(`?slot=0930`)**
  두 번(예전 12:45 하나였던 것 대체). 실행마다 `매출탭_자동갱신_로그` 시트에 성공여부·어제 용인/무신사 매출을 남김.
- 매출탭 상단 배너(`components/SalesRefreshBanner.tsx`, `/api/sales-summary-refresh-status`): 9:30 갱신 전엔
  "[용인, 무신사 매출 업데이트 전 · 9:30 자동업데이트예정]", 9:30 갱신 후(또는 10시까지 기록 없음) 어제 용인 매출 0이면
  "용인·무신사 업데이트 확인필요!!!"(어제 매출 0인 것만) + 다시 가져오기 버튼. 9:30에 없으면 메일 알림(Resend 설정 시).
  (2026-11-02 무신사 확인 추가 — 무신사는 매장 중 하나라도 매출이 들어와 있으면 업데이트된 걸로 봄)
- 매출탭 표(2026-11-02): 머리글 고정(표 영역이 화면 높이에 맞춰 세로 스크롤, thead sticky), 구분 소계 줄 바로 아래에
  그 구분 매장들이 나오고 소계 줄 왼쪽 +/− 로 접기(기본 전부 펼침), 합계 줄 +/−는 전체 접기/펼치기. 실적순 정렬은 각 구분 안에서 정렬.
- 객단가(2026-11-02): 인샵(위탁(오프) 구분 전체 + 팩토리아울렛 용인점 42005)은 하루 매출을 한 건으로 올려서 영수건수가 의미 없음 →
  매장별 객단가 "—", 합계/소계 객단가는 인샵 매출·건수를 둘 다 빼고 계산(`StoreSalesSummaryDashboard.tsx` `markInshopNoAvg`).
- 그 시트를 채우는 건 PC의 erp-agent `schedule-personal-sales-sync.js`(→ `sync-personal-sales-sheet.js`):
  0:10, 2:18 + **3:57, 9:27**(매출탭 가져오기 3분 전). 시각을 바꾸면 두 쪽(크론·스케줄러)을 같이 바꿀 것.
- **용인(42005)은 ERP엔 매출이 있는데 개인시트에 날짜별 행이 없어서 못 넣고 있었음**(2026-10-29 실측 로그로 확인).
  `sync-personal-sales-sheet.js`의 `insertStoreDayRow`: 매출이 있는데 행이 없는 매장은 그 날짜 마지막 행 아래에 한 줄
  끼워넣고(윗줄 서식 복사) B구분·C코드·D매장명·E일자·F수량·G금액을 채움. 용인은 `syncYonginRecent`가 최근 7일도 다시
  조회해서 금액 있는 날만 보강. (UPLOAD 시트에서 읽는 방식은 소천님 요청으로 안 씀)
- **무신사 7개 매장도 같은 방식**(2026-11-02, `syncLateShopsRecent`): 예전엔 "무신사 자동화 중단" 때문에 이 스크립트가
  무신사를 통째로 건너뛰었는데, ERP에서 매출만 읽는 건 무신사 사이트 접속이 아니라 안전 → 용인+무신사를 최근 7일
  ERP 조회해서 금액 있는 날만 기록(행 없으면 생성). **무신사 파트너 어드민 자동 접속은 여전히 금지.**
- **신규 매장**: ERP 매장목록(SHOP_GB 2~5)에 새로 생기면 자동 조회 대상이 되고, 매출이 있는데 시트에 행이 없으면 생성.
  새 매장이라 시트에 예전 행이 없으면 B열 구분은 SHOP_GB로 채움(2=로드샵/3=백화점/4=아울렛/5=쇼핑몰, 위탁명은 위탁(오프)).
- **위탁·무신사 매출 없는 날 중복 합산(2026-11-10 수정)**: 원본(개인 매출시트)엔 그날 행이 없는데 `매출_일별_스냅샷`엔 옆 날짜와
  금액·수량이 똑같은 예전 행이 남아 있었음(ERP 그날 0원 확인, 예전에 날짜가 밀려 저장된 행이 upsert라 안 지워짐). 매일 매출 있는 매장은
  덮어써져 티가 안 났고 위탁/무신사/매장주문만 남음 → `saveSalesSummarySnapshot`이 업로드에 있는 날짜에서 "원본에 없고 같은 매장 ±1일과
  금액·수량이 같은" 행을 삭제(보정백업 탭에 기록). 11/10 적용 273행 삭제. 미리보기: POST `/api/sales-summary-drive-import?dryRun=1`.
  점검용 GET `/api/sales-summary?checkSameDays=1`, PC `check-consign-dupes.js`(ERP 대조, 읽기 전용, run-now 허용).
- 무신사 개인시트 동기화 대상(`LATE_SHOPS`)에 91001(백&캡클럽 서울숲, 빠져 있었음)·91002(성수메가스토어, 2026-11 신규) 추가.
  매출탭 화이트리스트에도 `오프라인_무신사(성수메가스토어)` 추가. **2026-11-20 `오프라인_신라면세점`(위탁, 신규) 추가**(짧은 이름 "신라 면세").
  **신라면세(91003)는 이름의 "면세" 때문에 개인시트 대상에서 빠져 매출탭에 안 나왔음(2026-11-21 발견)** → `LATE_SHOPS`에 고정 이름 `오프라인_신라면세점`·구분 위탁(오프)으로 추가(`fixed:true`, ERP 이름으로 안 바꿈), 최근 7일 ERP 조회해 행 생성.
- **예상 매출(2026-11-11 개편, 실제 데이터로 시험해서 고름)**:
  - 매출탭 월 착지(`monthly.landingAmount`, 매장별 계산 후 합계): 실적 + 남은 날 × 그 매장 최근 8주 같은 요일 평균(공휴일 제외,
    남은 공휴일은 일요일 취급). 2026-01~10 시험 평균 오차 10.3%(예전 "실적÷경과일비율") → 6.1%. 목표 기반·작년 패턴은 더 나빴음.
  - 실시간 마감 예상(`readRealtimeHourlyTrend`): 지금까지 + (1 − 지금까지 비율) × 같은 요일 최근 8주 평균. 비율은 정시 배율표를
    분 단위 보간(`getCumulativeShareAt`), 평균은 매출탭 일별(실시간 대상 매장, `readRealtimeStoreDailyTotals`, 1시간 캐시) ×
    보정계수(정시 22:00 기록 ÷ 매출탭 합계 중앙값, 기본 0.93). 9/10~11/10 시험 오차 14.6% → 8.4%, 오픈 직후부터 표시.
  - **2026-12-08 소천님: 인샵(위탁·용인)까지 넣고 다시 검증**(`lib/salesForecast.ts`): 실시간 탭·15시 리뷰 예상 마감 = 실시간 매장 예측 + 인샵 기대치.
    실시간 매장 = 지금까지 + 남은 비율 × 같은 요일 8주 평균 × **최근 7일 흐름**(최근 7일 실적 ÷ 그 날들의 같은 요일 8주 평균, 0.7~1.4) — 9/10~12/7 정시 기록 시험:
    8주 평균만 쓰면 시즌 상승기라 평균 −3% 낮게 잡힘 → 흐름 곱하니 치우침 0%대, 평균 오차 7.4→6.6%, 15시 9.2→7.4%(속도 가중·4주 평균·중앙값은 나빠지거나 같음).
    인샵 = 같은 요일 8주 **중앙값 × 최근 14일 흐름**(중앙값 기준, 그날 매출은 다음 날 들어옴 — 11월부터 인샵이 늘어 중앙값만이면 −17%, 흐름 곱해 −2%·오차 22→19%. 전체의 8%라 합계 오차 약 7%). `readInshopStoreDailyTotals`(dataBuilder, 매출탭 점포 − 실시간 대상).
    실시간 API trend에 momentum·inshopExpected·projectedTotalAmount, 15시 리뷰 data에 predRt·inshopPred·momentum·lw.inshop/finalRt·targetRt(target은 인샵 목표 포함).
  - 공휴일 목록 `lib/koreanHolidays.ts`(해마다 추가 필요). 시험용 데이터: GET `/api/sales-summary?exportDailyTotals=1[&realtimeOnly=1]`,
    `/api/realtime?exportHourly=1`.
  - 점포 목록은 `lib/salesStoreWhitelist.ts`(매출탭·실시간 미발생 매장 공용, 폐점 매장은 `REALTIME_CLOSED_STORES`).
- **동일매장 전년比(2026-11-19)**: 합계·구분 소계 줄 전년比 칸 아래 작은 글씨 "동일 x%" = 그 기간 올해·전년 **둘 다 매출>0**인 매장끼리만
  (`likeYoyOf`, `StoreSalesSummaryDashboard.tsx`). 마우스 올리면 매장 수·금액과 역신장 큰 매장 7곳(전년比·차액, 전년比 낮은 순).
  "전년금액/금액차이 보기"를 켜면 금액차이 칸에도 "동일 …"(동일매장 차액)이 붙고 hover 목록은 빠진 금액 큰 순(전년금액 칸엔 안 붙임 — 소천님 요청). 신규·폐점 매장 때문에
  전체 전년比가 부풀려지는 것(예: 11/18 일간 전체 +47% vs 동일 −4.7%) 보정용.
- ⚠️ PC의 `sync-personal-sales-sheet.js`를 편집기로 열어둔 채 저장하면 원격으로 고친 내용이 덮어써짐(2026-10-29·11-02 두 번 겪음).

- **배달의민족 매장(2026-12-22 소천님)**: 2026-12-20 오픈 ERP 채널 21035 신사·21036 한남·21037 서울숲 플래그십_배달의민족, 42006 현대아울렛 송도점_배달의민족, 52035 스타필드 고양점_배달의민족.
  ① 개인 매출시트: PC `sync-personal-sales-sheet.js` LATE_SHOPS에 5개 추가 → 최근 7일 ERP 다시 조회, 매출 있으면 **따로 줄을 만들어** 넣음(구분 = SHOP_GB). 조회 결과는 `logs/personal-sync.log`(12/22 저녁 기준 12/15~21 ERP 매출 전부 0).
  ② 매출탭·리포트: `readSalesSummarySnapshot`이 `foldBaeminRows`로 배민 줄을 원래 매장(같은 날짜 줄)에 더함(수량·금액·영수건수, 목표는 그대로) — 코드표 `BAEMIN_PARENT_BY_CODE` 1순위, 없으면 이름 끝 "_배달의민족"을 뗀 이름. 합치기 전 줄은 `baeminRows`.
  ③ 매출탭(점포별) 맨 아래 `BaeminSalesCard`(GET `/api/sales-summary?baemin=1[&date=]`, `lib/baeminSales.ts`): 어제·이번주·이번달·오픈 이후, 매장별 건수·객단가·매장 중 배민 비중, 최근 14일 일별. ④ 실시간 탭(같은 날): `salesStoreWhitelist.normalizeWhitelistStoreKey`가 "_배달의민족"을 떼서 원래 매장 키로 맞춤(15시 리뷰·예측도 같이), `readRealtimeOverview` 매장 순위는 원래 매장 줄에 합침(baeminAmount·baeminSales — 화면 "🛵 배민 포함"), 매출 미발생 매장도 배민 판매를 원래 매장 판매로 봄.
     **2026-12-23 소천님: 펼치면 "🏆 배민에서 잘 팔린 상품"** = 기준일 / 오픈(12/20) 이후 누적 두 목록(품번+컬러, 수량 순 TOP10·전체 보기, 사이즈별·매장별 수량, 반품) — GET `/api/sales-summary?baemin=1&items=1&date=`(`buildBaeminItems`, PIP 보관 판매_일별 배민 채널, 상품명 = PIP 시트).
  맨 아래 `RealtimeBaeminCard`(응답 data.baemin: 매장별·팔린 상품(품번+컬러, 사진)·반품·그 매장 중 배민 비중 + hourly = Realtime_Hourly_Snapshot 점포별JSON에서 배민만, `readBaeminHourly`). **영수건수(같은 날)**: Daily_Sales_History엔 없음 → ERP "채널매출 객단가 현황"(Slsh0180 getMainList, from=to=오늘, recp_cnt)이 **당일도 매장별 실시간으로 나옴**(웹 ERP SL1010엔 건수 칸 없음 — `probe-receipts.js`로 확인).
  PC `fetch-receipts.js`(스케줄 10:35~23:05 10분마다 :x5, run-now 허용, logs/receipts.log) → POST `/api/realtime-receipts` → MARK_DB `실시간_영수건수` A2 한 줄(JSON {date,savedAt,s:{코드:[이름,수량,금액,건수]}}, `lib/realtimeReceipts.ts`).
  실시간 API가 매장 순위에 receipts(원래 매장+배민 합)·baeminReceipts, 배민 카드에 주문 건수·객단가를 붙임. 12/22 20:00 첫 실행: 25개 매장 876건, 신사 17건(본매장 14 + 배민 3).
  **개인 매출시트 H열 영수건수(같은 날 소천님)**: 2026년 줄은 H(영수건수)가 비어 있어 매출탭 객단가가 "—"였음(작년 줄은 있음) → `sync-personal-sales-sheet.js`가 Slsh0180 그 하루 recp_cnt를 받아 F·G와 같이 **H**에 씀(본 동기화·LATE_SHOPS 7일·새로 만드는 줄 모두, 조회 실패면 F·G만).
  지난 날짜는 `--receipts-only YYYYMMDD [YYYYMMDD]`(H만, 행 안 만듦, run-now 허용) — 12/21 24줄 시험 → 매출탭 신사 17건·객단가 57,229원.
  12/22 실시간 첫 배민 매출은 19시대(PC run-all이 19:08 재시작하며 매장 목록을 새로 받은 뒤로 보임 — 매장 목록은 시작할 때 받는 것으로 추정).

## 매출탭 "보드" (2026-12-24 소천님, `components/SalesBoard.tsx`, 매출 하위 탭 맨 앞·기본)

- 팀장님 "전체판매상 보드"(muse.ai) 디자인 그대로(살구 바탕·둥근 흰 카드·주황/민트/청록, 색은 일부러 hex로 박음). 새 API 없음 — 매출탭 점포별 데이터(부모 stores), `/api/sales-reports?type=daily`, `/api/realtime`, `/api/schedule`, `/api/industry-events`를 화면에서 모음.
- KPI 4장: 월 달성률(실적/월 전체 목표, 전년·동일매장 신장) · 잔여액(남은 날 = 오늘 포함, 하루 평균) · 착지예측(매장별 landingAmount 합) · 오늘 달성률(실시간 ÷ 오늘 목표, 예상 마감 = 실시간 trend.projectedTotalAmount).
- 일별 그래프: 실적·목표 막대, 서울 평균기온 선, 남은 날 잔여 필요매출 = 잔여 × 그날 목표 비중(평일 보라·휴일(토·일·공휴일) 분홍), 평일/휴일 합계 상자.
- 오늘 진행 중: 캘린더 일정(프로모션·이슈·스오크(목표·이달 실적)·VMD) + 업계(무신사·29CM)를 오늘 vs 전년 동요일(−364일), 막대 = 기간 진행률.
- 매장별 월간누계: 전년 대비(신장 순)·전년 없음(누계 순)·위탁(오프라인_…) 3칸, 전년 = 매출탭 monthly.prevYearAmount(팀장님 보드 매장별 숫자와 일치).

## 매출탭 리포트 3종 (2026-11-17, `lib/salesReports.ts`, `components/SalesReportsPanel.tsx`, `/api/sales-reports`)

- 팀 시트 "📊 매출 통합 대시보드 2026 (NEW)"의 "일별 매출달성"·"연간실적"·"연간실적(점포)"를 매출탭 안 탭으로(점포별/일별/연간/연간(점포)).
  데이터는 매출탭과 같은 `매출_일별_스냅샷`(화이트리스트 점포) — 2026 1~7월 월합계가 팀 시트 O.B 실적과 원 단위까지 일치 확인.
- 일별: 목표·실적·달성·누적·전년(−364일 같은 요일)·전주비·기온(`lib/openWeather` 서울) + **스오크**(스페셜오퍼 세부일정 점포, 이름은
  `matchStore`로 매출탭 점포에 맞춤 — "커넥트 현대 청주"↔"현대커넥트 청주점") + **특이매출**(그 점포 최근 8주 같은 요일 평균 ×1.5 이상 &
  +300만원 이상). 둘 다 커서 올리면 점포별 상세. 오른쪽에 **전년(−364일) 스오크·특이매출**도 같은 방식으로.
- **2026-12-31 소천님: 온라인(E-GI) 실적·전년 = ERP 팀 구분 "온라인팀" 매출**(`lib/onlineTeamSales.ts`, PIP 보관 판매_일별 → 하루 합계를 MARK_DB `온라인매출_일별`에 저장, 원본 저장시각이 바뀐 날만 다시 계산). 직접 입력값은 안 씀(시트에는 남아 있음), 2024년만 입력값.
  예전 입력값보다 22개월 합계 2.3% 낮음(2025-10·11, 2026-03·11에 몰림, 원인 미확인). 온라인은 주말·공휴일 0원이고 다음 영업일에 몰려 잡힘.
- 연간실적: 오프라인 실적·전년 자동(달력 월), 목표·글로벌(G.P) 실적/전년은 MARK_DB `연간실적_입력`에 저장,
  없으면 2026은 팀 시트 값(`SEED_2026`)을 기본값으로. 오프라인 +로 형태별(로드샵·백화점·쇼핑몰·아울렛·위탁) 펼침(형태 목표=매출탭 점포 목표 합).
  연간실적(점포): 매장별 월 실적·전년·신장, 년누계·월평균, 동일매장 신장, 형태별 소계 접기/펼치기.

## 프로모션 품번 목록 (2026-11-17, 주간판매데이터 리포트 준비)

- MARK_DB `프로모션_품번` 탭(`lib/promoGroups.ts`, GET/POST `/api/promo-groups` — POST {items}는 탭 전체 교체).
  열: 구분·순서·품번·품명·출고여부·그룹제목·그룹설명·전년비교·수정시각. 팀 "판매실적" 엑셀의 ①아르노 17 ②에센셜 5(전년비교) ③월레스와그로밋 23
  (GF4UET412만 "BE만") ④온도업 6 ⑤플리스 12 ⑥노르딕 9 = 72개 저장.
  **J열 "사용"(2026-11-23 소천님, 드롭다운 사용/미사용, 빈칸=사용)**: 미사용 줄은 `readPromoItems()`에서 빠져 IMC 현황·회의 프로모션·주간데이터 라인업 집계 안 함. GET `/api/promo-groups`는 미사용까지(active 필드) 돌려줘서 POST 전체 교체 때 안 사라짐.
- **상품 탭(`/product`) "프로모션 결과"**(2026-11-17 매출탭에서 옮김, 위쪽 "조회" 체크박스로 보고 싶은 프로모션만 — **2026-11-27부터 "💾 이 선택 저장·불러오기"로 MARK_DB `IMC_조회설정`(A2 JSON {groups})에 저장, 다음부터 그 프로모션만 계산** `?groups=a|b`(`|` 구분), GET `?view=1`/POST {groups}, 새로 추가된 프로모션은 체크 안 된 채 목록에만, **회의 탭 지난주 프로모션·카톡 주간 리뷰도 이 저장 선택만**(2026-11-27 소천님, 저장 안 했으면 전부))(`components/PromoReportPanel.tsx`, `/api/promo-report?week=월요일`, `lib/promoReport.ts`): 팀 엑셀 "프로모션총요약" 자동판.
  데이터=대시보드 Daily_Sales_History(소천님 결정), 범위=오프라인(위탁·면세 포함)·**매장주문/매장반품 제외**·온라인 제외(팀 판매DB와 같은 37채널 범위).
  11/9주 검증: 온도업 원단위 일치, 월레스 −2개, 아르노 −5개/−1%, 에센셜·플리스 ~1~3% 차이. 노르딕은 팀 파일 판매DB 금액이 깨져 있었음(489원).
  소비자가=PIP 판매가(20열, 19열은 최초 TAG가), 현판가=그 주 판매 줄 개당가 최빈값(ERP 현판가 메뉴 아님). 전년(−364일)·러닝합산(같은 품명 재런칭 코드 합−전년)은
  계산은 넣었지만 Daily_Sales_History에 2025-11이 없어 비어 있음. **생산·판매(2026-11-23 소천님, 계획용)**: 품번·프로모션·합계마다 생산(입고, PIP 22열)·누적판매(26열, 전 채널)·판매율(누적÷입고)·재고(28열) — PIP 최신(어제) 기준이라 주간 기간과 무관, "BE만" 출고는 그 컬러만(`readStylePrices` onlyColor). 요약 표는 프로모션 열 바로 옆, 상세 표는 품번/품명 옆(엑셀도 같은 순서). **재고 상세(2026-11-30 소천님)**: "재고 상세히 보기" 버튼 → 재고(합계 28열) 옆에 물류(25열 물류재고, 온·오프 합)·매장(27열 채널재고)·재고금액(합계재고 × 소비자가(줄마다 PIP 판매가) / × 현판가(그 주 판매가 없으면 소비자가)), 엑셀엔 항상 포함. **2026-11-30 소천님 화면 정리**: 상세 카드는 기본 접힘, 요약에서 프로모션 이름 누르면 그 상세가 열리고 그리로 스크롤, 요약 위 "전체 펼치기/접기". "온라인 판매 보기" 체크 = 채널명 "온라인_…" 판매(PIP 보관 시트, 같은 읽기에서 모음 — `readOfflineSalesRows(dates,{online:true}).onlineRows`, 오프라인 합계·비중엔 안 넣음) 금주·전주·신장률 칸(엑셀도 체크했을 때만). 머리글 누르면 정렬(▼/▲), 상세 기본 = 누적판매 많은 순(엑셀 상세도 같은 순서). **러닝 합산**(같은 날, 기본 켬·브라우저 기억): 같은 프로모션 안에서 상품_기준표 "재런칭"(새→통합 품번)으로 러닝+구품번을 한 줄로(표시 = 새 품번 + 보라 "+구품번", 판매·재고·생산·온라인·전년 합산, 화면·엑셀 상세만 — 요약·구성 개수는 그대로). 판매율(소진율) **기준 미만은 빨간 칸**(기본 70%, 화면 "판매율 ○% 미만 강조" 칸에서 바꾸면 MARK_DB `IMC_조회설정` JSON의 lowSell(0~1)로 저장 — POST `/api/promo-report` {lowSell}, groups 저장과 서로 안 덮음. 소천님 2026-11-30). **엑셀 다운로드(2026-11-19)**: 화면 "⬇ 엑셀" — 체크된 프로모션만, "프로모션총요약" 시트 + "프로모션별 상세" 시트(그룹별 블록·합계, exceljs).

## 상품탭 주간데이터 (2026-11-18, `lib/weeklyProductReport.ts`, `/api/weekly-product`, `components/WeeklyProductPanel.tsx`)

- 상품 탭 하위탭: **IMC 현황(메인, PromoReportPanel) / 주간데이터**(`components/ProductTabs.tsx`). 팀 "주간판매데이터" 엑셀의 품번구분·컬러구분 자동판.
  컬러구분은 그 주 년도(올해) 상품만. 소천님 결정으로 기간한정가·물류 온/오프·초입고/초출고·액션은 뺌, **매장주문 미포함**.
- 판매(주간~4주전 수량, 주간·2주전 금액) = Daily_Sales_History 오프라인(`isPromoExcludedStore`), 상품·가격·기획/입고/판매/재고·물류재고·매장재고 = PIP 시트(최신일).
  랭킹 = 전사 주간 **판매금액**(동점 같은 순위), 매장 RANK = 그 매장 주간 **판매수량**(엑셀과 대조해 확인), 전사비 = 전사순위−매장순위, 주수 = 재고÷주간수량.
  점포 재고 = 오프라인 **직영 매장** 채널 재고 합(오프라인팀 소계·창고·본사·샘플·"오프라인_…" 위탁/면세/무신사/한컬렉션 제외 — 위탁 채널은 판매만 올라가 재고가 마이너스로 쌓임, 확인용 GET `/api/weekly-product?debugStyle=품번`). OFF가 = 판매가×0.9, 프로모션가 = ×0.8.
- 23개 매장·등급(S/A/B/C)은 `WEEKLY_STORES`에 고정(엑셀 순서). ERP Bust0120 shops에 grd_cd/grd_nm(등급)이 있어 나중에 자동화 가능.
- 표시용 목록 MARK_DB `상품_기준표`(`lib/productRefs.ts`, GET/POST `/api/product-refs`): 재런칭(새 코드↔예전 코드) 36쌍, 라인업 107개(엑셀에서 옮김).
  **2026-11-23 소천님: 주간데이터 "라인업" 칸·필터는 IMC 현황 프로모션 품번(MARK_DB `프로모션_품번`)의 프로모션 이름**(`/api/weekly-product` 응답 때 붙임, "BE만"은 컬러구분에서 그 컬러만). 상품_기준표 라인업 107개는 이제 안 씀(시트엔 남음).
  ERP PIP의 main_sty_cd가 재런칭 예전 코드 연결이라 나중에 자동화 가능.
- **매주 월요일 6:00·9:30(2026-11-22부터, 예전 6:50) PC 스케줄러(`schedule-style-channel-upload.js` runWeeklyProduct)가 `/api/weekly-product?refresh=1`로 지난주를 계산·저장**
  → 주마다 "월요일 아침 PIP 재고" 기준 스냅샷으로 고정(판매 숫자는 날짜별 기록이라 언제 계산해도 같지만, 재고·입고·누적판매는 계산 시점 PIP라서).
  화면 "다시 계산"은 확인창 후 지금 재고로 덮어씀.
- 기본 정렬 = 주간 판매금액 높은 순(화면). **11/19 주간 판매가 전부 0인 결과가 캐시에 저장된 적 있음**(Daily_Sales_History 읽기가 순간 빈 결과) →
  빠진 날짜 3번 재시도, 그래도 그 주 날짜를 못 읽으면 에러로 돌려보내고 저장 안 함.
- 계산 약 45초 → MARK_DB `주간데이터_캐시`(주시작·저장시각·조각수·조각…, base64 gzip)에 저장, 다음부터 바로 읽음. "다시 계산" 버튼 = `refresh=1`.
- **금액 누계(2026-11-21)**: `lib/salesCumulative.ts` `readSalesCumulative(그 주 일요일)` = PIP 보관 판매_일별 전체(오프라인팀·isPromoExcludedStore 제외) 품번/품번|칼라별 [수량,금액].
  지난달까지는 MARK_DB `판매누계_월별`(월·저장시각·일수·조각) 저장본, 그 달 일수가 보관 시트와 다르면 다시 계산, 이번 달은 매번 계산(30분 메모리 캐시).
  `/api/weekly-product` 응답 때 rows에 cumQty·cumAmt + meta `cum{from,to,days}`를 붙임(주간 캐시와 무관). 화면 금액판매 "누계" 칸(마우스 올리면 수량).
  보관 시작일이 밤마다 과거로 늘어나서(2026-11-21부터 2025-10-31→2024-01-01 거꾸로 채우는 중) 누계 시작일도 같이 앞당겨짐 — 화면 아래 범위 표시.
  ⚠ 구글 시트 1분당 읽기 한도: 보관 작업과 같은 서비스 계정 → `readArchivedSales(dates,{maxGap:400})`로 한 달을 한 번에 읽고, 429면 15·30·45초 뒤 재시도.
- **러닝 합산(2026-11-19, 화면 기본 켬)**: 상품_기준표 "재런칭"(새 품번→통합 품번, ERP main_sty_cd = 소천님 파일 K열, 39쌍)으로 예전+새 품번을 한 줄로 합쳐 판매·재고·기획/입고/누적판매 합산,
  전사·매장 순위는 합친 뒤 다시 계산(`WeeklyProductPanel` 클라이언트). 컬러구분은 올해 상품만이지만 재런칭 예전 품번 줄은 `extra`로 같이 내려보내 합산에만 씀.
  MARK_PIP_ARCHIVE 상품정보 P열 "통합품번"도 같은 값(새 품목은 ERP main_sty_cd).
- 엑셀과 차이: 수량은 매장주문만큼(GF7LKC501 1440 vs 1444), 재고는 기준일 차이(엑셀은 금요일 기준, 여기는 최신 PIP).
- **엑셀 다운로드(2026-12-03 소천님)**: 화면 "⬇ 엑셀" — 지금 화면 그대로(필터·러닝 합산(합친 구품번은 품번 칸에 "(+…)")·보기 섹션·매장 등급), 행은 "더 보기" 제한 없이 전부, **수식 없이 값만**(소천님).
  머리 2줄(섹션 묶음 + 항목) 섹션별 색, 합계 줄 노랑, 금액판매 칸 연파랑 바탕, 랭킹 변동·전사비 파랑/빨강, 매장 재고 마이너스 빨강, 주간 TOP10 랭킹 칸 노랑, 품명까지·머리 틀고정, 자동 필터.
  **같은 날: 품번구분·컬러구분 두 시트 한 번에**(소천님) — 안 보고 있는 쪽은 같은 주로 `/api/weekly-product?mode=` 불러와 같은 필터·러닝 합산(`buildRows`·`filterRows`·`calcTotals`, 화면과 같은 함수) 적용. 파일명 `주간판매데이터_<주시작>.xlsx`.

- **온라인(참고)·사이즈별 결품(2026-12-21 소천님)**: 온·오프 물류재고가 합쳐진 뒤 "재고가 매장에 묶여 온라인 매출이 안 나온다"를 근거로 보려고.
  ① 보기 "온라인" 체크 → GET `/api/weekly-product?online=1&week=`(`lib/weeklySizeReport.ts` computeWeeklyOnline, PIP 보관 "온라인_…" 채널) 품번/품번|컬러 [주간수량·금액·2주전수량·금액] → 표·합계·엑셀에 온라인 주간/2주전/증감/온라인비중(온라인 ÷ (온+오프) 금액), 랭킹·오프라인 합계엔 안 넣음. 12/14주 온라인 전체 8,804장·3.9억.
  ② 세 번째 구분 **"사이즈별·결품"**(`components/WeeklySizePanel.tsx`, GET `?sizes=품번,품번&group=IMC이름`, computeWeeklySizeReport): 품번(앞자리도) 또는 IMC 프로모션("BE만"은 그 컬러) → 컬러마다 사이즈별 4주 판매·온라인 2주·창고 가용·매장 재고(23개 매장, 매장별_재고_스냅샷) ·
     **결품 = 그 컬러를 취급하는 매장(어느 사이즈든 재고>0 또는 4주 판매) 중 그 사이즈 재고 ≤0**, 결품율 = 결품 매장 ÷ 취급 매장(컬러·전체는 칸 기준), 결품 매장 이름 + 창고로 채울 수 있는 곳 수, "매장별 보기" = 매장×사이즈 재고(4주 판매) 표. 12/14주 GF7LKC501 전체 결품율 40%.
     ⚠ 재고 스냅샷 읽기가 한도에 걸려 빈 결과면 전부 결품 100%로 보였음 → strict 읽기·창고 3번 재시도, 그래도 없으면 오류.
- **캘린더(2026-12-21)**: 들어오면·"오늘" 누르면 오늘 날짜 칸이 가로 스크롤 가운데(`ScheduleDashboard` scrollRef·centerReq).

## 상품탭 구성비 + PIP 보관 상품정보 분류 (2026-11-19)

- 상품 탭 3번째 하위탭 **구성비**(`components/CategoryMixPanel.tsx`): 주간데이터 품번 캐시(`/api/weekly-product?mode=style`)를
  품목(KNIT/OUTER/BOTTOM/INNER(W/O KNIT)/ACC…) → 복종(CARDIGAN/PANTS/JP/JK…) → 아이템으로 묶어 판매금액·수량 비중, 재고 비중(물류/점포),
  재고주수(총재고÷4주 평균), 판매율(PIP 누적판매÷입고), 재고원가(원가×총재고), 원가율을 보여줌. 재고 비중이 판매 비중의 1.5배↑면 빨간 막대.
  ※ 소천님이 말하는 "복종(니트·아우터·바지)"은 ERP 용어로 **품목**(it), ERP **복종**(it_gb)은 그 아래 단계.
- **성별·점포별(2026-11-19)**: 구성비에 성별 필터 + "성별부터 나누기"(성별 → 품목 → 복종 → 아이템). 성별 = `/api/style-sex`(보관 상품정보 L열, 스타일 약 2천 개, 값 여성/공용/남성)
  → 없으면 품번 체계 글자(`parseStyleCode` gender). 아래 **점포별 구성비**(`components/StoreMixChart.tsx`): 23개 점포 합 + 점포마다 100% 막대(품목/성별/복종 × 판매금액/판매수량/매장재고),
  범례 누르면 그 항목 비중 높은 점포 순. 점포 판매금액은 주간데이터 stores 튜플 4번째 칸(2026-11-19 추가) — 그 전 캐시 주는 수량·재고만.
- MARK_PIP_ARCHIVE `상품정보` 탭에 L~O열 **성별·품목·복종·원가** 추가. 예전 줄은 `POST /api/pip-archive-info`(PIP 시트 스타일 정보로 빈 칸만 채움,
  body.map {스타일:[성별,품목,복종,원가]}로 추가 소스, `?dryRun=1`)로 11/19에 10,867줄 채움. 남은 161개 스타일(2022년 등 PIP 시트에 없는 것)은
  `pip-archive.js`가 밤마다 조회에 나오면 채움(로그 "분류 채움 N개"). 새 품목은 처음부터 ERP sex/it/it_gb/cost_prce로 저장.

- **52주 매출추이(2026-11-23, `components/WeeklyTrendChart.tsx`, GET `/api/weekly-trend?end=월요일&weeks=52&ly=8`, `lib/weeklyTrend.ts`)**: 구성비 표와 점포별 구성비 사이.
  주(월~일)마다 품번별 오프라인 실판매 [수량,금액](PIP 보관 판매_일별, 오프라인팀·isPromoExcludedStore 제외)을 MARK_DB `주간추이_캐시`에 저장(다 끝난 주만, 보관 일수 바뀌면 다시 계산).
  처음 60주 계산 약 2분 30초, 저장 뒤엔 몇 초. 분류 = 보관 상품정보(M 품목·N 복종·I 아이템·G 년도). 품목/복종/아이템별 칩(최대 5개 겹침), 주 누르면 그 주 TOP5(금액·수량), 서울 주 평균기온,
  "8주·전년비" = 최근 8주 vs −364일(점선) + 주별 전년비 표, 년도 체크박스(품번 년도).
  같은 날 추가: 툴팁 구성비(그 주 필터된 전체 대비)·전년비·전년 구성비, 8주 기온 차이, 8주 창 ◀▶(52주 안, 전년 52주도 계산 — ly=52), "전체"도 겹쳐 보기,
  **온라인(참고)** 칩 = 채널명 앞 3글자 "온라인" 채널 판매(캐시 v2 {v:2,s:오프라인,o:온라인}, 응답 주마다 on) — 전체·구성비엔 안 넣고 추이·TOP5·온라인 품목 구성비만. ⚠ `pipArchive` 날짜 목록 읽기 실패(429)를 빈 목록으로 10분 캐시하던 버그 → 재시도·실패는 캐시 안 함(같은 날 수정).

## SOW(스페셜오퍼위크) 리뷰·계획 (2026-11-24, `lib/sow.ts`, GET `/api/sow`, `components/SowReviewPanel.tsx`·`SowPlanPanel.tsx`)

- 소천님 요청 + 팀 "행사실적 리뷰" PPT 2~4쪽(일별 매출·점포별 TOP5·다음 행사 프리뷰) 참고. 행사 목록 = 세부일정 시트(H 점포·I/J 시작/종료·L 위치·M VMD·N MNQ·O 매대·P 행거·Q PT·R 목표·S 실적).
  시작일 칸이 깨진 줄(예: −620045)은 종료일로 대신. 점포 매칭 = 매출탭 점포명(글자 순서 달라도 — "커넥트현대 청주"↔"현대커넥트 청주점") → 그 채널코드로 PIP 보관 판매·재고를 거름.
- **상품탭 SOW**(GET `/api/sow[?ids=행,행]`, 기본 = 가장 최근 끝난 행사 묶음): 점포별 일별 매출(매출탭, 11/12~22 3개점 PPT와 원 단위 일치) vs 전주 동요일(−7일),
  행사기간 TOP10 품번(재런칭 구+신 합산, 일별 수량), **이월 리뷰**: 이월 = 행사 시작일 기준 `isCarryover`(품번체계), 시즌별(26 봄·25 겨울…) 판매·비중·전주·할인율(판매금액 ÷ 최초 소비자가)·
  소진율(판매 ÷ (판매 + 행사 끝 재고)) + 품번칼라 상세(재고 = 재고_일별 행사 전날·마지막 날). 아래 진행 예정 행사 프리뷰.
- **재고CTRL SOW 계획**(GET `/api/sow?plan=행&basis=forecast|target&ratio=2&perSku=5&deskSku=20&hangerSku=8[&desks=&hangers=]`):
  ① 매출 예측 = 그 점포 행사일마다 "시작 전 8주 같은 요일 평균(0원·공휴일 제외)" 합 × 증가율. 증가율 = 최근 400일 끝난 SOW마다 실적 ÷ 그때 평상시의 중앙값,
     같은 점포 행사가 있으면 (같은 점포 중앙값×건수 + 전체 중앙값) ÷ (건수+1). 11/24 청주 12/4~10: 평상시 2,456만 × 1.65 = 4,050만(목표 8,000만).
  ② 투입 목표 = 예측(또는 목표) × **1.75배**(2026-11-24 소천님, 처음 2배에서 조정), 금액은 **행사가 기준**(2026-12-03 소천님: 실제 나올 매출 — 예전 현재 판매가(PIP) 기준은 행사가로 팔면 투입이 너무 적었음. 품번마다 ⑥의 행사가 제안을 채우기 전에 먼저 정해 바코드 금액(`val`)에 씀, 화면엔 "현재 판매가로는 ○○"도 같이). ③ 칸 = 매대×20 + 행거×8 **바코드**(품번+칼라+사이즈, 소천님), 아우터(품목 OUTER) = 행거·나머지 = 매대, 바코드당 5장(창고 가용(오프)이 적으면 있는 만큼).
  ④ 후보 = 창고 가용 있는 **계절 맞는 이월**(isCarryover + isSeasonAppropriateNow, 행사 시작일 기준), 러닝(신품번 5~8) **+ 러닝의 구품번**(상품_기준표 재런칭 + 보관 상품정보 P열 통합품번이 다른 품번 — 예: WBD3L04501·04503, 2026-11-24 소천님)·ACC·기타·SHOES·SWIM 제외. 엑셀 출고차수는 화면 입력칸 값.
  ⑤ 순위 = 최근 120일 SOW 기간 그 점포들 판매(품번칼라) → 최근 28일 오프라인 판매 → 창고 가용. 행거를 먼저 칸만큼, 매대는 투입 목표 금액(판매가 기준)까지.
     칸×바코드당 5장 = **기초 재고**, 그래도 투입 목표에 못 미치면 같은 바코드를 유지한 채 수량을 1장씩 더 얹음(순위 높은 품번칼라부터 돌아가며, 창고 가용까지 — 화면 파란 +숫자, 엑셀 기초·추가 칸). **바코드당 최대 20장**(2026-12-03 소천님, 화면 "최대 ○장" 칸·`maxPerSku`) — 배수는 소천님이 화면에서 직접 조정.
  결과 엑셀 = 출고업로드(채널·바코드·출고차수 1·의뢰수량·대분류·비고 "SOW 기간 매대/행거") + 투입상세 + 매출예측.
  ⑥ **행사가 제안·매대 레이아웃**(2026-11-24 소천님): 행사가 = MARK_DB `SOW_가격조정이력`(팀 가격조정 엑셀 의정부 10/30·영등포 11/12·청주 11/13·서울역 11/16 129줄로 시작, 화면 "행사가 이력에 저장"·POST `/api/sow` {prices}로 추가)의
     같은 품번 최근 행사가 → 없으면 **현재가(PIP 판매가)**×0.54(그 129줄 중앙값 — 팀 파일의 "소비자가" 칸은 PIP 판매가와 같은 값, 최초 TAG 아님)를 팀 가격 단계 `SOW_PRICE_TIERS`(9,900·16,000·18,000·20,000·25,000·30,000·35,000·40,000·49,000·59,000·75,000·88,000·99,000…)로(현재 판매가보다 높으면 그 아래 단계).
     바코드 3개 미만 단계는 아래 단계로 합쳐 가격 종류를 줄임(이력 있는 품번 제외). 배치 = 행사가 높은 순으로 매대(20)·행거(8) 바코드 칸에 품번칼라를 통째로, 가격이 바뀔 때 지금 칸이 절반 이상이면 새 칸("3만원 매대"),
     칸이 모자라면 앞 칸 빈자리부터(first-fit), 그래도 모자라면 품번칼라 사이즈를 나눠서. 화면 맨 아래 접힌 "매대·행사 상품 레이아웃" — 엑셀(매대레이아웃 + 팀 양식 가격조정 시트), PDF(인쇄 창), 원가 없음. 아직 저장·ERP 반영은 안 함(다음 단계: 행사계획 자동 작성).
  ⑨ **9로 끝나는 가격 단계(2026-12-09 소천님)**: `SOW_PRICE_TIERS` = 9,900·16,000·18,000·19,000·24,000·29,000·35,000·39,000·49,000·59,000·75,000·89,000·99,000·129,000·159,000
     (20,000→19,000·25,000→24,000·30,000→29,000·40,000→39,000·88,000→89,000, 가격 저항). **16,000·35,000은 메인 어필 가격이라 그대로**(`SOW_KEEP_TIERS` — 가격 종류 줄이기·가격 우선 배치에서 다른 단계로 안 합침, 다른 단계가 거기로 합쳐지는 건 됨).
     지난 행사가 이력의 예전 단계도 새 단계로 바꿔 제안(`remapSowPrice`, 이유에 "30,000→29,000"). 점포 가격조정 제안(storeMarkdown)도 같은 단계를 씀.
  ⑧ **행사가 직접 설정(2026-12-04 소천님)**: SOW 계획 화면 아래 "✏️ 행사가 직접 설정"(`SowManualPrice`) — 재고 털려고 중간에 임의로 정한 가격 기록. 품번 넣으면 GET `/api/sow?lookup=A,B`(`lookupSowStyles`: PIP 상품명·소비자가·현재 판가(컬러별 다르면 범위)·최근 행사가 이력 5개) → 행사가·적용일·점포/메모(기본 "임의 설정(재고소진)") 적고 저장 = 같은 `SOW_가격조정이력`(기준가 칸 = 현재 판가). 최근 저장 내역 40줄 보기. ⚠ 행사가 제안은 품번별 **가장 최근 적용일** 값을 쓰므로 임의 가격도 다음 SOW 제안에 그대로 쓰임.
  ⑦ **배치 기준(2026-11-24 소천님)**: `layout=sku`(기본, 칸당 바코드 수 지킴 — 모자라면 가격 섞임) / `layout=price`(한 칸 한 가격 — 칸당 바코드 `tol`%(기본 20)까지 초과 허용, 그래도 칸이 모자라거나 한 칸의 1/4 미만인 가격 단계는 바코드 가장 적은 단계부터 아래 단계로 합쳐 행사가를 내림(가장 싼 단계면 위로), 같은 가격 칸끼리 바코드 고르게). 합친 내역 응답 priceMerges. 청주 12/4 시험: 행거 99,000·88,000→75,000, 49,000·40,000·25,000→30,000(행거 8대라 2가격), 매대 10대 7가격.

  ⑪ **과거 판매 반영(2026-12-21 소천님)**: 순위 = 품번칼라 점수(점포·하루당 판매로 맞춤) = 이 점포 지난 SOW 판매×2 + 전 점포 SOW 판매(최근 120일 + **작년 같은 시기 ±45일 행사**) + 작년 같은 기간(행사일 −364일 ±7일) 오프라인 판매 + 최근 28일 판매
     (예전 ②→④ 순 정렬은 겨울 이월의 SOW 기록이 여름·가을 행사뿐이라 사실상 28일 판매로만 정해졌음). 고르기는 바코드당 5장으로 어림, **수량 = 투입 목표를 (점수 × 사이즈 비율)로 나눔**(사이즈 비율 = 그 품번칼라 판매 6장↑면 자기 것, 아니면 같은 품목, 없으면 똑같이),
     바코드당 **최소 perSku(기본 2장, 기초)~최대 20장·창고 가용**. 화면 칸 이점포SOW·SOW판매·작년판매·28일판매, 응답 p.score·storeSowQty·lyQty·sizeBasis.
     **같은 날 세부일정 연도 보정**: 2027년 1월 행사(103~106행)가 날짜만 2026-01로 적혀 지난 행사로 빠졌음 → `readSpecialOfferSheet`가 앞 줄 최대 시작일보다 200일↑ 이른 날짜는 해를 올려 읽음(시트는 안 고침, debug.yearFixed).
     **같은 날 창고 가용 버그**: 12/16 16:41부터 ERP 가용(오프)가 0이 아니라 937장(합계 54만)만 와서 "오프 합 0이면 합계 사용" 조건이 안 걸림 → 창고 가용 ≈ 0으로 저장(출고·RT·SOW·VMD 후보 급감) → `/api/onoff-stock-upload`가 오프 합 < 합계의 5%면 합계 사용.
  ⑫ **2026-12-21 용산 행사가 0원**: `readPipInfo`(PIP 시트 N4:U 가격)가 읽기 실패(429·PIP 다시 만드는 중)면 빈 목록을 30분 캐시 → 행사가·금액 전부 0 → 3번 재시도, 그래도 비면 캐시 안 하고 오류(리뷰·점포 가격조정은 빈 값으로 계속).
     같은 날 소천님: **WBC3L04503(GNRL 에센셜 가디건)도 러닝** → 상품_기준표 재런칭에 WBC3L04503 → WBD3L04503 추가(SOW 후보 제외·주간데이터/IMC 러닝 합산에 같이 묶임).
  ⑬ **이월 판매 비중(2026-12-29 소천님)**: 투입 목표 = 예측(또는 목표) × **이월 비중** × 1.75 — SOW 매출 중 우리가 투입하는 이월(행사 시작일 기준 이월 + 계절 맞음, 러닝·러닝 구품번·ACC 등 제외)은 일부라서.
     비중 = 최근 끝난 SOW마다 그 점포·기간 오프라인 매출 중 투입 대상 판매 비중(PIP 보관), 가장 최근에 끝난 행사 기준 30일 안 행사(3건 미만이면 60일, 그다음 120일)의 중앙값 — 시즌이 넘어가면 비중이 확 바뀌어서(처음 60일로 했더니 10~11월 행사가 섞여 8%), 같은 점포 기록은 증가율과 같은 방식으로 섞음. 화면 "이월 비중 ○%" 칸(비우면 자동, 100 = 예전 방식), 응답 carryShare.
     12/29 실측: 12월 행사 49~73%(26 가을이 12월부터 이월), 10~11월 5~48%.
  ⑩ **물량 요약(2026-12-10 소천님)**: 팀 보고 양식 "요약_물량"(김해 11/12 파일 — 일정·장소·규모·매출 목표 머리말 + 시즌/성별/카테고리(CAT.1)/세부(CAT.2)별 STY·COL·SKU·재고수량·재고금액·비중)을 SOW 계획에서 바로 만들게 함.
     `buildSowSummary(picked, ev, {desks,hangers}, 행사연도)`(`lib/sow.ts`) → 응답 `summary`(header·seasons·genders·cats·detail·total). STY = 품번 수, COL = 품번칼라 수, SKU = 투입수량>0인 바코드 수, **재고금액 = 행사가(sowPrice) × 투입수량**(양식의 "행사가 재고금액"),
     비중 = 금액 ÷ 합계. 성별 = 품번체계(`parseStyleCode().gender`), CAT.1 = 품목, CAT.2 = 상품정보 아이템(`item`, 없으면 복종). 시즌은 23봄~26겨울 전부(0 포함) + 그 밖은 뒤에 덧붙임. 세부 CAT.2 목록은 양식의 고정 순서(`SOW_SUM_CAT2`), 목록에 없는 아이템은 해당 CAT.1 끝에 추가(합계는 항상 같음).
     화면: SOW 계획 결과의 "📋 물량 요약"(`SowSummary`, 펼침) + "⬇ 물량 요약 엑셀"(exceljs로 양식 그대로 — B2~B6 머리말, 8·9행 회색 머리글(D8:I8 "제품" 병합), CAT.1 병합, 블록 굵은 테두리, Noto Sans KR 9pt, 합계 연회색, 시트명 "요약_물량(매장 끝 단어)").
     **2026-12-10 같은 날 개편**: 엑셀은 팀 원본 파일을 틀로 씀(`public/templates/sow-summary-template.xlsx` = 원본에서 값·수식만 비움, 서식·테두리·병합 그대로) → `lib/sowSummaryExcel.ts` `downloadSowSummaryExcel`이 브라우저에서 값만 채움.
     직접 그리던 테두리가 CAT.1마다 굵은 선이라 원본(세부 CAT.2 전체가 한 덩어리)과 달랐음 → 원본 틀로 바꿔 테두리 차이 0 확인. 시트 2 "<매장>(값)" = 원본 "김해(값)" 행사리스트 양식으로 **투입 바코드 한 줄씩**(품번·년도시즌·성별·CAT.1/2·품명·컬러·사이즈·TAG가(최초가)·오프라인가(현재 판매가)·행사가·구분(매대/행거)·할인율·오프라인 물류(창고 가용)·요청 합계/요청(기초)/추가·현재고(그 매장)·행사가 재고금액, 6행 합계), 원가·온라인 물류·판매 칸은 비움. 정렬 = 년도시즌 최근→ CAT.1 → 품번·컬러·사이즈. 요약 줄 위치는 C열 이름으로 찾아 씀(양식에 없는 시즌·아이템은 표 아래 메모).
     성별은 양식과 같이 **ERP 성별(보관 상품정보 L열)** 우선, 없을 때만 품번체계(김해 원본에서 GF2UTS017 등 U 품번도 여성으로 잡혀 있음). 가격·수량을 바꿔 다시 계산하면 요약도 같이 바뀜(투입 계획 그대로 집계).

## VMD 탭 = 주차별 착장 지시 (2026-12-01, `/vmd`, `lib/vmdOutfit.ts`, `/api/vmd-outfit`, `components/VmdOutfitBoard.tsx`)

- 메뉴 회의 위. 예전 VMD 화면(VmdDashboard, gi-board 교차검증)은 `/vmd/legacy`로 옮김(메뉴엔 없음).
- 슬롯 메인1·메인2·서브1·서브2, 슬롯마다 코디 한 벌 = 품번+컬러 여러 개(소천님 결정). 주차 = 월요일(주차 이름은 그 주 목요일의 달 기준).
- 품번 조회(GET `?style=A,B`): 매장별_재고_스냅샷(PIP 매장 재고, 사이즈별) + 물류가용재고_스냅샷 가용(오프). 착장 사이즈 = S·M(없으면 가장 작은 두 사이즈),
  S·M 중 0인 매장을 위로(빨강), 그 사이즈가 창고에 있으면 "창고 투입가능", 없으면 "RT 필요".
- **팔 재고 충분한지(2026-12-01 소천님: 디피하면 팔아야 하니까)**: 최근 2주 오프라인 판매(readOfflineSalesRows, isPromoExcludedStore 제외, 매장은 출고RT_설정 채널코드→스냅샷 이름).
  디피 후 판매 여유 = 매장+창고 재고 − 매장수×착장 사이즈 수(1장씩) → ÷ 주판매 = 주수. **넉넉 4주↑ · 보통 2~4주 · 부족 2주 미만 또는 매장당 2장 미만**(판매 없으면 매장당 5장↑ 넉넉, `STOCK_RULE`).
  매장별 2주 판매·디피 후 주수, 디피 빼면 3장 미만 매장 표시. 부족 컬러를 넣으면 확인창.
  **2026-12-02 소천님**: 기준을 **3주**로(착장은 보통 2주 유지) — 넉넉 3주↑ · 빠듯 2~3주 · 부족 2주 미만. 칸마다 "+ 상품 추가" 버튼, "+ 메인/서브 칸 추가"(메인3·서브3…, 빈 추가 칸은 지우기),
  상품마다 "재고 펼치기" → 아래 "📦 재고 상황"에 독립 카드(착장 칸 순서, 전체 펼치기/접기): 대응 요약(창고 투입 / 일부만 창고 + RT / RT 필요 / 디피 빼면 3장 미만 매장) + 요약 + 매장 표.
- 저장 MARK_DB `VMD_착장지시`(A 주차 월요일·B 저장시각·C JSON {slots, memo}), GET `?list=1`·`?week=`, POST {week,slots,memo}.
- **2026-12-02 하위 탭(`components/VmdTabs.tsx`, SideSubTabs)**: **착장**(VmdOutfitBoard, 칸 머리 오른쪽 "+ 상품 추가", 재고 펼치면 카드로 스크롤) / **성과**(`components/VmdPerformancePanel.tsx`, GET `?perf=주차` =
  저장된 착장의 지시 주·다음 주·다다음 주 품번+컬러 오프라인 판매, 지시 주 대비 증감 — 소천님: 지시하면 다음 주에 반영되니까). 예전 `?trend=`(−2~+3주)는 API에 남음.
  판매 읽기(보관 시트, 30초쯤)는 서버 메모리 10분 캐시(`cachedSales`).
- **2026-12-02 칸 이름 변경(소천님)**: M1·M2·S1(한 줄에 하나, 안에서 상품 두 개씩) + 그 밑에 **여MQ1~3·남MQ1~3**(마네킹, 한 줄에 셋). 종류별 색(M 파랑·S 회색·여MQ 분홍·남MQ 청록), 각 종류 "+ 칸 추가".
  예전 이름 메인/서브도 읽음. 상품 이미지 크게(칸 120/100px, 재고 카드 180px, 성과 72px) — ProductThumb는 100px↑이면 썸네일 대신 원본.
- **팩토리아울렛 용인점(42005) 제외(2026-12-02 소천님)**: 마네킹·디피 없는 이월 매장 → VMD 재고 조회·디피분·판매 계산에서 뺌(`isVmdExcluded`, 이름에 "용인"), 성과 탭 판매에서도 뺌.
- **컬러별 사진(2026-12-02)**: gi-board `/api/archive/images` 응답 product.colors[].hero(BK_0.jpg 등)를 `ProductThumb color=` prop으로 씀(없으면 대표 사진). VMD 칸·컬러 고르기·재고 카드·성과 표에 적용.
  (hero URL에 ?v= 붙어 있어 .thumb.jpg 치환은 원래 안 먹고 있었음 — 늘 원본이 나옴)
- **컬러 탭(2026-12-02 소천님)**: 칸에 넣은 상품마다 그 품번 컬러 칩 — 누르면 그 상품 컬러를 바로 바꿈(태그 유지, 재고 카드 펼침도 따라감, 같은 칸에 이미 있는 컬러로는 안 바뀜, 재고 부족 컬러는 빨간 글씨).
- **VM 가이드 PPT 자동 작성(2026-12-02 소천님, `lib/vmdPpt.ts`, POST `/api/vmd-outfit/ppt`(화면 그대로) / GET `?week=`(저장본), 화면 "📑 가이드 PPT")**: 팀 "VM 가이드(11월 4주차)" 양식 —
  1장 HG DISPLAY GUIDE(왼쪽 위 주차·적용기간(기본 = 지시 주 월~다음 주 일)·매장 도면(원본 광양점 그림 `public/vmd/floorplan-default.png` + M1·M2·S1 점)·범례 /
  오른쪽 M·S 칸별 행거 전개(머리 색 M1 초록·M2 주황·S1 파랑, 소제목·컬러칩·상품 사진+품번컬러·태그·하단 문구) / 운영 가이드·유의사항(+메모)),
  2장 HG DISPLAY RULE(상시 적용 — 원본 슬라이드 그림 `display-rule.jpg`), 3·4장 MNQ GUIDE WOMAN/MAN(여MQ·남MQ 상품 있을 때, MNQ 1~3, TOP/IN 태그, 하단 문구 기본 "FW 신상 및 시즌 상품연출").
  입력 = 착장 화면 "PPT 정보"(매장 도면 이름·적용기간), 칸마다 소제목·컬러칩(색 고르기)·하단 문구, 상품마다 태그(M·S 필수/코디/예시, MQ TOP/IN) — MARK_DB VMD_착장지시 JSON {slots, slotInfo, meta, memo}.
  **상품 사진**: gi-board에 누끼는 없고 제품컷(productCuts, `shot=cut`, cut_0=전신)은 일부 품번만(예 GF1USH002·WBE4L92519) + **컬러 구분 없음** → (2026-12-02 소천님: 모델컷은 PPT에서 잘 안 보임) **제품컷 있으면 첫 장(cut_0) 무조건**, 없으면 그 컬러 모델컷.
  **사진 직접 고르기(같은 날)**: 착장 칸 상품마다 "📷 PPT 사진" 펼치면 그 품번 제품컷 전부 + 그 컬러 모델컷 10장(펼칠 때만 불러옴) → 누르면 item.pic으로 저장, PPT는 pic 1순위
  (서버는 그 품번 사진 목록에 있는 주소만 받음), 다시 누르거나 "자동으로 되돌리기" = 자동. 컬러 바꾸면 pic 지움.
  응답 헤더 X-Pic-Kinds(제품컷/모델컷/없음 개수). 글꼴 Pretendard. pptxgenjs 4.0.1.
- **이사님 갤러리 정리(2026-12-02, 이사님 안내 PDF "상품 이미지(프로덕트 갤러리) 변경 안내")**: 26FW 260품번 중 210품번 제품컷(누끼), 제품컷마다 컬러(`productCutColors`, `colors[].productCuts`, 모르면 null),
  `shot=cut` 대표 hero = 잘 팔린 밝은 컬러 누끼(`heroColor`), `?color=` 한 컬러만. 26SS 이전 컬러는 사진 색 추정(틀릴 수 있음 — 틀리면 품번·cut 번호를 이사님께).
  → **기본 사진 = 제품컷 1번**(소천님): `ProductThumb`(대시보드 전체 상품 사진)이 `shot=cut`으로 받아 color 있으면 그 컬러 제품컷 첫 장 → 공통(컬러 null) 제품컷 → 그 컬러 착장컷, color 없으면 대표 누끼.
  누끼는 object-contain·흰 바탕. `.thumb.jpg`는 `?v=` 앞에 끼움(예전엔 안 먹었음). VMD PPT도 같은 순서(직접 고른 pic 1순위). 사진 고르기 = 이 컬러/공통/다른 컬러 제품컷 + 그 컬러 모델컷.

## 캘린더 = 판매전체상 + 입고 스케줄 + 구글캘린더 (2026-12-17 소천님, `/schedule`, 메뉴 "📅 캘린더" 라운딩 밑)

- 예전 판매전체상(가로 = 날짜, 세로 = 구분) 레이아웃 그대로 + 줄 추가: 맨 위 구글캘린더(캘린더마다 한 줄, 남색 막대), 매출 줄 밑 **입고 · 메인 / 입고 · 리오더**(날짜 칸에 ✓완료·◷예정·!납기 지남 수량, 누르면 아래 상세 — 사진·차수·생산처·컬러별 수량), 26FW/27SS 칩. 데이터 = GET `/api/schedule-extra?from&to[&fresh=1]`(`lib/intakeSchedule.ts`, `lib/googleCalendar.ts`, `components/ScheduleExtras.tsx`).
- 입고 원본 = 기획생산팀 production-hub(PIP TEAM): **26FW** 구글시트 `1Ju2e1Kih…`(메인 gid 969977087·리오더 717752562) CSV(구글 export → 안 되면 hub `/api/sheet-csv` 중계), 열 위치는 hub fw-intake `BRANDS.gi.im` 그대로. **27SS** = hub `/ss27/intake/intake-data.js`(엑셀에서 만든 파일, node vm으로 읽음, 리오더 아직 없음 — `SS27_REORDER` 생기면 같이).
  날짜 규칙 = hub 입고 캘린더 `calEvents()` 그대로(파샬입고계획 1~5차: 오늘 이후 예정·지난 날 완료, 남은 수량은 상태 메모 "12/23" 날짜에 잔량 예정) + 소천님 요청으로 **메모 날짜 없는 남은 수량은 예정일(납기) 칸**(지났으면 "납기 지남", 종결 줄 제외). 12/17 대조: 26FW 11월 메인 완료 21,748·리오더 26,940, 12월 리오더 완료 3,190·예정 2,975 = hub 캘린더와 같음, 줄 수 633/118.
  27SS 예정일이 2026-01~06으로 적힌 줄(GG1UJP010 등 10줄)은 2027 오타로 보고 고침(응답 ss27FixedDates). 10분 서버 캐시, 새로고침 버튼 = fresh.
- 같은 날 2차(소천님): 오늘 날짜 머리 칸이 흰 글씨+흰 바탕으로 안 보이던 것(bg 클래스 충돌) 수정, 매출 줄은 어제까지만(오늘 집계 중 "3만 −100%" 숨김), VMD 줄 → **IMC**(분류에 imc 글자도 포함, 프로모션 밑·스페셜오퍼위크 위),
  팀원 = 지승현·최다은·손민지·한선아·소재천·**이주은**(이용훈·조지현 뺌 — 그 이름 일정은 "기타 일정" 줄로), **팀원 일정은 기본 접힘**("팀원 일정 N명·N건 ▼" 한 줄, 누르면 펼침).
- **IMC 줄 = 팀 IMC_OBT 시트**(2026-12-17 소천님, `1Z6Oo4G1u9new27PaByw6270BzIAYS5vM_7KlCurhOP4` IMC 탭 gid 625465896, 서비스 계정 공유됨, `lib/imcSchedule.ts`, GET `/api/imc-schedule[?fresh=1]`): 프로모션 = 10줄 묶음(머리 줄 D열 "스타일", C = 메인 타이틀(○로 시작하면 설명의 "타이틀 :" 값), 다음 줄 B = 시작일·C = 설명, +3줄 B = 종료일 — 날짜는 셀 원값(날짜 일련번호)이라 연도 정확, 종료가 시작보다 앞이면 해를 올림(12/28 클리어런스 종료 2024-02-28 → 2027)).
  시작일 없는 묶음은 안 나옴(12/17 기준 27개). 막대에 커서 올리면 **M열(VM·POP A3 ①순위) 그림** + 기간·설명. 그림은 셀 값이 아니라 떠 있는 개체라 API로 못 읽음 → xlsx 내보내기(약 57MB, 15초)의 drawing1.xml 위치로 M열·그 묶음 10줄 안 가장 큰 그림을 골라
  250KB↑면 긴 변 700px JPEG로 줄여(pngjs·jpeg-js) MARK_DB **`IMC_이미지`**(머리줄·타이틀·해시·형식·저장시각·조각수·base64 조각)에 저장 — **서비스 계정은 드라이브 저장 용량이 없어 파일 업로드가 안 됨**("Service Accounts do not have storage quota"; 리뷰 TTS mp3 저장도 같은 이유로 실패하고 있을 것).
  그림은 12시간마다(또는 캘린더 새로고침) 다시 뽑음, `?img=해시`로 내려줌(브라우저 7일 캐시). 열 위치는 L+160px처럼 오프셋이 열 너비를 넘으면 다음 열로 계산(COL_W_PX). 12/17: 27개 중 26개 그림(125 클리어런스만 없음).
- **같은 날 3차(소천님)**: 팀원 일정·기타 일정 줄 뺌 → 그 자리(회의 밑)에 구글캘린더 **"일정" 한 줄**(캘린더마다 줄 나누지 않음), 막대 = [캘린더 이름표] + 제목(시간 표시 안 함, 시간은 커서 올리면),
  이름표 색 세일즈 남색·VMD 초록·팀공통 노랑·전사 빨강(그 밖은 차례 색), 여러 캘린더에 같은 일정(날짜·시간·제목 같음)은 한 번만(설정 순서 앞 캘린더 이름표).
  소천님 개인 캘린더(소재천)는 세일즈 캘린더와 같은 일정이라 표시 이름을 "세일즈"로 바꿔 저장(MARK_DB 캘린더_설정 B열). 앞으로 세일즈·VMD·팀공통·전사 캘린더 추가 예정.
- **같은 날 4차(소천님)**: 메뉴 맨 위(매출 위)로. 일정 줄 막대 높이 키우고 제목 2줄까지(잘림 줄임), 캘린더별로 따로 쌓아 **팀공통 → 전사 → 세일즈 → VMD** 순서로 위에서부터(`stackByCalendar`).
  스페셜오퍼위크 막대 = 상태별 오렌지 차등(완료 진한 바탕·진행 테두리·준비 점선, 상태 = 세부일정 G열, 비면 날짜) + 점포명 밑 "실적 / 목표 달성%", 달성률만큼 막대를 칠함. 목표 = 세부일정 "목표" 열, 실적 = 매출 기록(점포명 매칭 안 되면 시트 실적 열) — `buildSpecialOfferEvents` targetAmount·status.
- **같은 날 5차(소천님)**: 날짜 머리 줄 틀고정(표 영역이 창 높이만큼 세로 스크롤, 머리 sticky top), 매출 칸 = 금액 + 주(전주 동요일)·년(전년 −364일 동요일) 신장률(API dailyRevenue lyDate·lyAmount·lyGrowthRate, 읽는 범위 760일), "휴무 숨김" 버튼 뺌(휴무는 계속 숨김).
- **2026-12-18 소천님: VMD**: 이름표 VMD 색 = **분홍**(세일즈 밑 순서 그대로). VMD팀 대시보드(daeun31.github.io/vmd-dashboard) **라운딩 일정**을 "일정" 줄에 이름표 "VMD 라운딩"으로(`lib/vmdRounding.ts`, schedule-extra가 합침, 읽기만, 10분 캐시) —
  그 대시보드와 같이 ① 일정 시트(웹 게시 CSV gid 2038188993: 날짜·구분(민지/다은/전체/기타)·내용) ② 업무일지 Apps Script `?action=list`의 kind "라운딩"(date·who·text) 합침, 휴가·반차·기타 제외, 같은 날·매장 한 번. 제목 = 매장명(담당) — 이름표가 "VMD 라운딩"이라 "라운딩" 글자 안 붙임, 공동/전체는 담당 생략. 연결 카드엔 "VMD 대시보드에서 자동"으로 표시(저장 목록엔 안 들어감).
- 구글캘린더 = 서비스 계정(`general-so@mark-dash-board.iam.gserviceaccount.com`)에 캘린더 공유(일정 세부정보 보기) → 화면 아래 "🗓 구글캘린더 연결"에 캘린더 ID 추가 → MARK_DB `캘린더_설정`(ID·이름·저장시각). Calendar API(calendar.readonly) — GCP 프로젝트에 **Google Calendar API 사용 설정** 필요(안 돼 있으면 카드에 오류 그대로).

- **2026-12-24 소천님: 캘린더 위쪽 정리** — 큰 제목·검은 "MARK 4.80" 카드·도구 카드·맨 아래 "4.80 운영 메모"를 빼고 한 줄 도구막대(‹ 월 › · 오늘 · 새로고침 · 입고 26FW/27SS · 건수 칩 · 검색)로, 바탕은 매출 보드와 같은 살구색. 표는 창 높이(100vh−90px) 안에서 날짜 머리·왼쪽 구분 칸 틀고정 그대로.

## 판매전체상 "업계" 줄 (2026-12-23 소천님, `lib/industryEvents.ts`, GET/POST `/api/industry-events`)

- 캘린더 맨 위 "업계" 줄(기본 무신사·29CM만, "+ 나머지"로 펼침) = 플랫폼 프로모션(무신사·29CM·지그재그·에이블리) + 비교 브랜드 오프라인 오픈·팝업(커버낫·마르디메크르디·시엔느·앤더슨벨·인사일런스·드로우핏·유라고·쿠어·마리떼 프랑소와 저버·마뗑킴 — 에스피오나지·디스이즈네버댓은 소천님이 뺌).
- MARK_DB `업계동향`(ID·구분·대상·종류·제목·시작·종료·장소·출처URL·상태(확정/확인필요/숨김)·메모·저장시각·처음본날). POST {items} = 합치기(대상|종류|시작|제목 앞 12자, 확정·숨김 상태는 유지), POST {id,status|memo|start|end|remove} = 편집. 막대 누르면 기사 열기·확정·숨김.
- 12/23 첫 채움 27건(2025~2026 무진장·이구위크·직잭팟·에블프, 브랜드 오픈 등, 출처 URL 포함). **매일 5:43 KST 클라우드 예약 작업**("업계동향 매일 조사")이 웹 검색 → POST로 새 소식 추가(공개 뉴스·소비자 페이지만, 무신사 파트너 어드민 금지).

## 회의 탭 (2026-11-20, `/meeting`, `lib/meetingReport.ts`, `/api/meeting`, `components/MeetingBoard.tsx`)

- 팀 "주간 리더 회의" PPT(O.B 오프라인 브랜딩팀, 지난주/이번주/이번달 3칸, 16:9 한 장) 양식을 그대로 화면에. 메뉴 라운딩 밑.
- 지난주 칸 자동 초안(`?auto=1`): 매출실적(매출탭 주간 합·전주·전년(−364일)·동일매장·목표 달성, 인샵 "오프라인_…"은 신장/부진에서 뺌),
  기온(날씨 기록 서울 실측 (최고+최저)/2, 비 온 요일 — 전년 기온은 기록 없음), 프로모션(IMC 현황 promoReport 그룹별, 제목은 앞부분만),
  스오크(세부일정 R열 "목표"(원) · 행사기간 매출 지난주 말까지 · 진척). 이번주 칸은 금주·차주 스오크 일정만 자동.
  11/16주 시험: 스오크 목표 200백·실적 92백·진척 46% = 팀 PPT(91백·46%), 프로모션 수량 ±1%.
- 이번달 과업(P1/P2·분류·진척%·완료)은 직접 입력, 새 주를 열면 지난 회의에서 이어받음(달 바뀌면 완료 과업 뺌). 머리글·발표자·협조요청도 이어받음.
- **자동 갱신(2026-11-22 소천님)**: PC `schedule-style-channel-upload.js` 월요일 **6:00·9:30**(`WEEKLY_PRODUCT_TIMES`, 2026-11-22 9:50→9:30 — 9:20 PIP 다시 받기·어제 보관 뒤, 덜 끝났으면 `morningRefreshBusy` 풀릴 때까지 기다림)에
  ① 상품탭 주간데이터 `/api/weekly-product?refresh=1` 저장 ② 회의 POST `/api/meeting?autoSave=1`(지난주, `autoUpdateMeeting`). 회의는 지난주·이번주 칸이 비었거나
  마지막 자동 초안(doc.autoLastWeek/autoThisWeek)과 같을 때만 새 초안으로 바꾸고, 손으로 고친 칸은 그대로(skipped). 화면 초안 채우기도 autoLast*를 같이 저장. 화면에 "숫자 자동 갱신 시각" 표시.
  IMC 현황은 저장 없이 열 때마다 계산이라 따로 할 것 없음.
- 저장 MARK_DB `회의_주간리더`(A 리뷰 주 월요일·B 저장시각·C JSON). **회의자료 다운**(2026-11-20): PNG 1920×1080(html-to-image, 1280×720 × 1.5),
  HTML 파일(페이지 CSS를 통째로 넣은 독립 파일, 열어서 '인쇄 · PDF 저장' — @page 1280×720), 텍스트 복사(메신저용, **·[n] 표시 풀어서). 글이 넘치면 칸마다 글자 크기 자동 축소(최소 8px).
- **화면 주차(오른쪽 위 기간) = 지난주 칸 매출 기간**(2026-11-20 소천님, 팀 PPT와 같음) — 저장 키·`?week=`도 그 리뷰 주 월요일, 이번주 칸은 그다음 주, 기본은 다 끝난 지난주.
  주차 이름 = 그 주 목요일이 속한 달 기준(10/26~11/1 = 10월 5주차). 팀장님 앱(OBT SALES MAP, 앱스스크립트) 회의록 "전주 리뷰"와는 별개 — 나중에 연결 검토.

## 2026-11-20 묶음 변경(소천님 요청 7가지)

- **전년 날씨**: OpenWeather 무료는 과거 실측이 없어 **Open-Meteo 과거자료**(archive-api.open-meteo.com, 키 없음)로 채움 — `backfillWeatherArchive`(lib/openWeather.ts),
  POST `/api/weather?from=YYYY-MM-DD&to=YYYY-MM-DD&regions=서울[,부산…][&dryRun=1]`. Weather_History에 source "actual"·저장시간 "open-meteo"로, 이미 있는 날짜·지역은 안 건드림.
  (주의: 그 시트의 기존 "actual"은 사실 마지막 예보를 실측으로 옮긴 값.)
- 매출탭 **일별**: 전년비(동매장)·누적(동매장)(그날·전년 같은 요일 둘 다 매출>0 점포끼리), 전년기온(−364일)·기온차(평균기온 차).
- 회의: 글자 자동축소 없앰, 칸별 고정 크기(기본 **7pt**, 1pt = 1280/720 px — 팀 PPT 10인치 기준), 수정 화면 슬라이더로 칸별 조절(doc.fontPt), 넘치면 "⚠ 칸 넘침".
- IMC: 프로모션마다 "N품번 M컬러"(컬러 = PIP 칼라 수, 출고여부 "BE만"이면 1), 요약 표 구성 칸 + 맨 아래 **합계** 줄(엑셀도).
- 주간데이터: 품번·컬러·품명 틀고정(고정폭 110/72/170px), 머리에 주간 평균기온 vs 전년 같은 주.
- 구성비: 판매금액 2주전 옆 **전년·전년비**(GET `/api/weekly-product?ly=1&week=` = 전년 같은 주(−364일) 품번별 오프라인팀 판매, PIP 보관 시트 — 보관에 빠진 날은 n/7일 표시),
  년도 필터를 체크박스(여러 개)로. **러닝(재런칭) 품번은 묶인 품번(상품_기준표 main)들의 년도 전부로 집계**(가장 이른~늦은 년도 사이 모든 해, 예: WBD3L04503(2024)+GF7LKC503(2026) → 2024·2025·2026. 소천님 요청).

## 스페셜오퍼위크 세부일정 자동 기록 (대시보드 크론, erp-agent 아님)

- Vercel 크론 `/api/auto-special-offer-actuals`(매일 05:00 KST, 수동은 POST) → `lib/specialOfferWeek.ts` `updateSpecialOfferActuals`.
  2026-07-01 이후 시작 이벤트만: R열(실적) = Daily_Sales_History 기간 매출. **2026-11-13부터 G열(완료유무)도 날짜로 자동**:
  오늘 < 시작 "준비", 시작~종료 "진행", 종료 뒤 "완료"(칸이 비었거나 이 세 값일 때만 바꿈, 바뀐 내역은 응답 debug.statusChanges).
- **2026-11-18 7월 실적이 0으로 지워지던 문제**: Daily_Sales_History가 31,396행이 되면서 "최근 3만 행만 읽기" 창 밖으로 6~7월이 밀려나
  7/3~8/6 이벤트 8건이 0으로 덮어써짐. → `readDailyHistoryRowsForDateRangeInternal`이 창이 시작일까지 못 닿으면 앞 행(A~E)도 읽음,
  그 기간 데이터를 하루도 못 읽으면 기존 값을 0으로 안 덮음. **실적 소스도 매출탭 `매출_일별_스냅샷`(ERP 실제 금액) 1순위로 바꿈**
  (Daily_Sales_History는 8월 중순 전 금액이 추정치 — 7월 광복 8,109만 vs 실제 6,087만), 매출탭에 없는 점포·날짜만 Daily_Sales_History→일간매출(26년).
  점검: POST `/api/auto-special-offer-actuals?dryRun=1`(안 쓰고 eventBreakdown에 currentValue·salesAmount·compareAmount(예전 방식)).

## 상품 이미지 (`components/ProductThumb.tsx`)

- gi-board 이미지 API를 서버 프록시로 호출(`GI_BOARD_TOKEN` 환경변수, 브라우저에 토큰 노출 안 함).
- 세션 내 캐싱, 썸네일 우선 시도 후 원본 폴백, 없으면 "No Img" 플레이스홀더.
- 매장별 TOP10/재고컨트롤 RT카드/주간매출 TOP상품 등 이미 여러 곳에 적용되어 있음 — 새 카드
  만들 때 그냥 `<ProductThumb styleCode={...} size={...} />` 재사용하면 됨.

## 과거 데이터 정리 도구 (일회성 스크립트, 스케줄에는 안 들어감, erp-agent 폴더)

- `fix-old-barcodes.js`: 기존 인샵매출 형식 파일의 바코드만 일괄 자동수정(같은 파일에 덮어씀, `.bak` 백업).
- `convert-maechul-to-upload.js`: ERP 원본 "매출일보" 파일(헤더가 10번째줄, 스타일/칼라/사이즈
  분리형)을 인샵매출업로드 형식으로 변환. 바코드 없으면 스타일+칼라+사이즈로 직접 조합. 반품(마이너스
  수량) 포함. 여러 파일을 날짜 상관없이 파일 하나로 합쳐서 저장.
- `download-lotte-range.js`: 롯데면세 **기간 백필**용. `fetchLotte`에 기간을 통째로 넘기면
  응답에 날짜가 없어서 전부 시작일로 뭉뚱그려지는 문제가 있어서, **하루씩 개별 조회하면서
  로그인/화면진입은 한 번만** 하고 날짜만 바꿔가며 반복(느린 매번-재로그인 방식에서 개선함).
  옛날 데이터는 조회에 1분20초 정도 걸려서 결과 대기시간을 2분으로 넉넉하게 잡음. 결과는
  날짜 상관없이 파일 하나로 합쳐서 저장(수기 요청사항). OneDrive 바탕화면 경로 자동 감지 +
  저장 실패 시 JSON으로 백업하는 안전장치 있음.
- `sgerp-login-only.au3`(→ `sgerp-login-only.exe`): ERP 로그인만 하고 **ERP는 켜둔 채로**
  종료(위 "파워오토메이트 자체 로그인 문제" 섹션 참고). `login-then-pa.au3`가 이걸 먼저
  실행한 다음 PA를 실행함.

## 알려진 스프레드시트 ID (참고용, 바뀔 수 있음)

| 용도 | ID |
|---|---|
| 스페셜오퍼위크 세부일정 | `1KfiwexgTnPIrBaV4G7B2c_aXtvhvUoCnjyXAxc_cZN4` |
| 인샵매출 UPLOAD 시트 | `1531ifBVtAkMWSl2IGLcydLfYRe2_L8V-xHLvGQXLd3M` |
| 주간전용(MARK_WEEKLY_HISTORY, 예전 시스템, 지금은 비활성) | `19cSF8l67-qHl6s3MhEXwGzDaIFVQVg2WS6EWHLyB57A` |

## 메뉴 레이아웃 (2026-11-19, `components/NavTabs.tsx`, `components/SideSubTabs.tsx`)

- 탭 순서: 매출 · 상품 · 실시간 · 재고CTRL · 주간 · 매장 · 라운딩(소천님 요청). PC 메뉴바는 ‹/› 버튼으로 접기(아이콘만, w-16, `body.sidenav-collapsed`, localStorage `sidenavCollapsed`).
- PC(lg↑): 왼쪽 고정 메뉴바(남색, 진짜 로고 `public/gi-logo-white.png` — 소천님이 준 로고를 흰색 투명 PNG로 변환, 검정판 `gi-logo-black.png`),
  `body.has-sidenav`가 본문을 14rem 밀어냄(globals.css). 모바일: 위쪽 로고 + 가로 스크롤 메뉴 + 하위 탭 줄 — **body에 포털로 붙인 fixed 바**(페이지마다 NavTabs 위치가 달라 실시간 탭에서 깨졌음), 높이는 ResizeObserver로 `--mnav-h`에 넣어 body padding-top.
- 페이지 안 하위 탭은 `SideSubTabs`가 메뉴바(#sidenav-sub-desktop / #sidenav-sub-mobile)로 포털 — 지금 상품(IMC/주간데이터/구성비)·매출(점포별/일별/연간/연간(점포)).
- 매장 탭(StoreBriefV2): 휴대폰은 그대로 440px 한 줄, PC는 `.store-brief-wide`로 카드 2열(1600px↑ 3열, CSS columns). 라운딩 등에 끼워 쓸 땐(hideNavTabs) 안 바뀜.

- **메뉴 이름(2026-12-22 소천님·팀장님: 글자수 맞추고 한글로)**: 큰 메뉴 일정·매출·상품·오늘(실시간)·재고(재고CTRL)·주간·매장·방문(라운딩)·진열(VMD)·회의·리뷰.
  하위 탭: 매출 점포별·일별·연간·연간점포 / 상품 IMC 현황·**판매**(주간데이터, 큰 메뉴 "주간"과 안 겹치게)·구성비·SOW / 재고 출고·RT·온라인결품·아울렛·저소진·SOW 계획·실사·성과·데이터.
  **RT·SOW·IMC는 팀이 쓰는 말이라 그대로**(소천님). 주소(/inventory, /rounding, /vmd …)와 탭 키는 안 바꿈 — 링크·텔레그램 버튼 그대로.

## 디자인 톤다운 (2026-12-21 소천님·팀장님)

- 팀장님 보드(전체판매상 보드) 느낌으로 전체 한 번에: **구버전 = git 브랜치 `ui-v1-before-redesign`**(a3b3936, 되돌릴 땐 이 브랜치 기준). 태그 push는 프록시가 막아 브랜치로 저장.
- `tailwind.config.ts`: 색 17종(blue·rose·emerald·amber …) 채도를 낮춘 값으로 덮어씀(진한 칸 ×0.55·연한 칸 ×0.8, 회색 계열 그대로), 모서리 lg 4·xl 5·2xl 6·3xl 8px, 그림자 거의 없이, font-sans = Pretendard.
- `app/layout.tsx`: Pretendard Variable(jsdelivr) + **Noto Emoji**(구글 폰트, 흑백 선 이모티콘) — 글꼴 목록에서 Pretendard 다음에 Noto Emoji라 컬러 이모티콘 대신 흑백으로 나옴, `font-variant-emoji: text`, 숫자 폭 일정(tnum).
- 컴포넌트 안 하드코딩 색(#2563eb 등 93곳)도 같은 톤다운 값으로 바꿈. 새 화면 만들 때 원색 hex 직접 쓰지 말고 Tailwind 색 이름을 쓸 것(자동으로 톤다운됨).

## 일반 원칙

- **"이사님이라도 못 믿는다"**: gi-board VMD 데이터도 MARK에서 교차검증
  (`lib/vmdCrossCheck.ts`, 차이가 절대2개↑ 그리고 30%↑일 때만 "불일치"로 판정, 사소한 시차는 무시).
- 요일별 매출 비교 규칙: 화/수/목/일요일엔 "어제"와 비교, 금/토/월요일엔 "전주 같은 요일"과 비교
  (`getComparisonDateForDaily`, MARK 6.40).
- 모든 자동화 스크립트는 실패해도 프로세스가 안 죽고 다음날 재시도되도록 설계(재시도 로직,
  MsgBox 타임아웃, 에러 시 조용히 넘어가되 로그는 남김).
- 새 기능 만들 때는 항상 **실제 파일로 미리 검증**(파싱 결과, 청크 크기 등)하고 배포.
- 큰 시트 업로드는 "지우고 다시쓰기" 패턴(스테이징 방식은 순간적으로 2배 용량 필요해서 위험).
