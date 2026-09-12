# Vertex AI 전용 서비스 계정 구성

대상 Google Cloud 프로젝트: `gen-lang-client-0311522474`. 여러 앱이 이 프로젝트를 함께 사용하므로 탈모판독기 서버의 호출 주체와 사용량을 분리한다.

## 권장 구성

- 전용 계정 ID: `hair-loss-vertex`. 예상 이메일: `hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com`.
- 추론용 사용자 정의 역할: `aiplatform.endpoints.predict`와 필요한 quota project 사용 권한 `serviceusage.services.use`. 프로젝트 Owner/Editor나 데이터셋·모델 배포·Storage 관리 권한은 앱에 필요하지 않다.
- 로컬: 기존 개발자 ADC를 출발점으로 전용 서비스 계정을 impersonation해 짧은 토큰을 받는다. 허용할 개발자에게만 해당 서비스 계정의 Token Creator 권한을 부여한다. 전역 gcloud/ADC 설정을 변경하거나 개인 refresh token을 레포로 복사하지 않는다.
- `VERTEX_SERVICE_ACCOUNT`가 설정되면 그 계정으로만 호출한다. 토큰 발급 실패 시 원래 개인 계정으로 우회하지 않는다.
- Google Cloud 배포 시 해당 서비스 계정을 런타임에 부착한다. Vercel 배포에서는 프로젝트·환경을 제한한 Workload Identity Federation을 연결한다. 장기 JSON 서비스 계정 키를 기본 배포 방식으로 사용하지 않는다.

## 비용과 한도

Vertex 요청에 `service=hair-loss-diagnostic`와 신뢰된 환경 라벨을 붙인다. 사용자 ID·분석 ID·개인정보를 라벨에 넣지 않는다. Google 청구 보고서는 서비스 라벨별로 확인할 수 있고, 관리자 화면은 이 앱의 요청 원장을 기준으로 USD 추정 비용을 집계한다.

서비스 계정 분리는 프로젝트별 할당량이나 청구 계정을 새로 만들지 않는다. 다른 앱과 프로젝트 자원을 함께 사용한다. 예산과 할당량 관리까지 분리할 필요가 생기면 별도 Google Cloud 프로젝트를 고려한다. 앱 자체 요청 상한은 공급자 전체 프로젝트의 상한을 변경하지 않는다.

## 확인 상태

2026-09-12 기존 ADC 사용 가능, 지정 프로젝트 Vertex API ENABLED 확인. `hair-loss` 계정명 검색 결과 없음. 사용자 승인 후 전용 계정과 추론용 custom role을 생성했다. 해당 계정의 프로젝트 역할은 이 custom role 하나이며, 선택한 개발자에게 대상 계정 한정 Token Creator를 부여했다. IAM 전파 직후의 토큰 거부는 이후 해소됐고 CLI 및 실제 앱의 ADC → 전용 계정 impersonation을 모두 검증했다. `.env.local`에 `VERTEX_SERVICE_ACCOUNT`를 저장했다. 전역 설정·ADC 파일·다른 계정 권한은 변경하지 않았고 장기 키도 만들지 않았다. 전용 계정으로 실제 Vertex 요청1회를 검증했고 사용량 원장에 기록했다. 작성한 머리 도식은 재촬영 대상으로 분류됐다. 이는 연결 검증이며 사진 분석의 정확도 검증은 아니다.

## 근거

- [추론 IAM 권한](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/access-control)
- [서비스 계정 impersonation](https://docs.cloud.google.com/docs/authentication/use-service-account-impersonation)
- [요청 비용 라벨](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/add-labels-to-api-calls)
- [프로젝트 할당량](https://docs.cloud.google.com/vertex-ai/docs/quotas)

## 검토 가능한 적용 도구

`scripts/vertex-identity.mjs`는 기본적으로 구성안만 출력하며 IAM을 변경하지 않는다.

```sh
node scripts/vertex-identity.mjs --project=gen-lang-client-0311522474
```

실제 적용은 사용자의 승인 후, 명시적으로 확인한 개발자 Google 계정 이메일과 `--apply`를 함께 지정해야 한다. 도구는 추론용 custom role, 전용 service account, 대상 계정 한정 Token Creator binding만 추가하며 기존 IAM bindings를 보존한다. `--account`와 `--project`를 명령별로 사용한다. JSON 키를 만들지 않고 전역 기본 프로젝트나 ADC 파일을 변경하지 않는다. IAM 전파 지연으로 토큰 확인이 실패하면 적용된 항목을 먼저 확인하며 권한을 무작정 늘리지 않는다.

이 도구의 CLI 계정 토큰 확인과 실제 앱의 ADC 기반 impersonation 검증은 서로 다른 단계다. 최종 `.env.local`에 `VERTEX_SERVICE_ACCOUNT`를 넣은 다음 앱이 사용한 대상 계정으로 추론하는지 확인한다.


## Vercel production federation — applied, runtime check pending

User's approved dedicated-account connection and Vercel hosting choice were applied with repository-scoped script scripts/vercel-vertex-identity.mjs. After the user corrected the Vercel account, pool hair-loss-vercel/provider vercel-production now trust team issuer https://oidc.vercel.com/0minseouls-projects, owner team_USVQhzAzs57gIGsmuHIRKv3f, exact project prj_p18qAtA4P5N0iGsJkGE28ldt3VW7 and environment production. The former team principal was removed from this service account; other bindings were preserved. Both owner/project IDs and the exact subject are required. Custom audience is the full provider resource URL. Only roles/iam.workloadIdentityUser on the existing inference-only SA was added; no broad project roles or keys. Preview/development deployments do not qualify. Project number919163272964. Vercel project has OIDC enabled, team issuer, Fluid enabled and Node24. Runtime exchange still requires deployment verification.
