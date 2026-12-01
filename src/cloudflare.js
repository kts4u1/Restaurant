// Cloudflare Pages Functions 에서 /api/* 요청을 처리한다 (functions/api/[[path]].js 가 부른다).
// 화면 파일(public/)은 Cloudflare Pages 가 바로 보낸다.
// 카카오 키는 Cloudflare 비밀값 KAKAO_REST_API_KEY (GitHub Actions 가 GitHub 시크릿에서 넣어 준다).
import { baseConfig } from './configCore.js';
import { createServices, createSharedCaches } from './services.js';
import { createGoodPriceIndex } from './goodprice.js';
import { createApi } from './api.js';
import estimates from '../data/price-estimates.json';
import goodpriceEntries from '../data/goodprice.json';

// Cloudflare 무료 플랜: 요청 하나에서 바깥으로 50번까지만 물어볼 수 있다 (Pages Functions 도 같음)
const FREE_PLAN_SUBREQUESTS = 45;
const DETAIL_BATCH = 4;

// 메뉴·식당 목록 저장본(단순 데이터)만 요청 사이에 같이 쓴다.
// 진행 중인 작업(대기열, fetch)은 Cloudflare 에서 요청끼리 공유하면 안 되므로 서비스는 요청마다 새로 만든다.
let shared = null;
// 착한가격업소 색인은 데이터만 담으므로 앱이 시작될 때 한 번 만들어 계속 쓴다
// (요청 처리 시간이 아니라 시작 시간에 계산되게)
const goodpriceIndex = createGoodPriceIndex(goodpriceEntries);
function getApi(env) {
  const config = {
    ...baseConfig(env),
    kakaoMaxRequests: Number(env.KAKAO_MAX_REQUESTS) || FREE_PLAN_SUBREQUESTS,
    menuConcurrency: DETAIL_BATCH,
  };
  if (!shared || shared.key !== config.kakaoRestKey) shared = { key: config.kakaoRestKey, caches: createSharedCaches(config) };
  const services = createServices(config, { estimates, goodpriceIndex, caches: shared.caches });
  return createApi({ config, getServices: () => services, keySource: 'secret', detailBatch: DETAIL_BATCH });
}

export async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const { status, body } = await getApi(env)({
    method: request.method,
    pathname: url.pathname,
    searchParams: url.searchParams,
    readBody: async () => {
      const text = await request.text();
      if (text.length > 512 * 1024) throw Object.assign(new Error('요청이 너무 큽니다.'), { status: 413 });
      try {
        return text ? JSON.parse(text) : {};
      } catch {
        throw Object.assign(new Error('잘못된 요청 형식입니다.'), { status: 400 });
      }
    },
    isLocal: false,
  });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
