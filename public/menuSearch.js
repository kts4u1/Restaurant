// 먹고 싶은 메뉴로 찾기: 식당 메뉴판에서 그 메뉴를 찾아 그 가격으로 보여준다 (화면과 테스트에서 같이 쓴다)

/** 띄어쓰기·표기 차이를 없앤다 (돈가스=돈까스=돈카츠, 자장면=짜장면) */
export function normalizeMenu(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^0-9a-z가-힣]/g, '')
    .replace(/돈(?:가스|까스|카츠|가츠|까츠)/g, '돈까스')
    .replace(/자장/g, '짜장')
    .replace(/떡볶기|떡뽁이|떡볶이/g, '떡볶이')
    .replace(/찌게/g, '찌개')
    .replace(/육계장/g, '육개장')
    .replace(/햄버거/g, '버거');
}

// 한 끼는 아니어도 그 메뉴를 직접 찾았다면 보여줄 만한 것 (예: 순대, 군만두). 고기 주문 후 추가, 반 인분 등은 뺀다
const ORDERABLE_ALONE = /^(?:사이드 메뉴|추가·음료 메뉴|너무 싼 곁들이 메뉴|한 끼로 보기엔 싼 메뉴|곁들이 메뉴로 추정)$/;
const ADD_ON = /추가|사리|곱빼기|공기\s*밥|토핑/;

/** 상호나 업종에 그 메뉴가 들어 있는지 (예: '돈까스' → 돈까스 전문점) */
export function nameMatches(place, query) {
  const q = normalizeMenu(query);
  return Boolean(q) && normalizeMenu(`${place.name} ${place.category}`).includes(q);
}

/**
 * 그 메뉴를 파는 식당이면 가격을 그 메뉴 가격으로 바꾼 식당을, 아니면 null 을 준다.
 * 메뉴판이 없는 식당은 상호·업종에 메뉴 이름이 있을 때만 추정 가격 그대로 준다.
 */
export function withMenu(place, query) {
  const q = normalizeMenu(query);
  if (!q) return place;
  const has = (name) => normalizeMenu(name).includes(q);
  if (place.price.source === 'user' && has(place.price.menuName)) return place;

  const items = (place.menu || []).filter((m) => m.price && has(m.name));
  const meals = items.filter((m) => m.meal !== false);
  const pool = meals.length ? meals : items.filter((m) => ORDERABLE_ALONE.test(m.note || '') && !ADD_ON.test(m.name));
  let best = null;
  for (const m of pool) {
    const amount = m.perPerson ?? m.price;
    if (!best || amount < best.amount) best = { m, amount };
  }
  if (best) {
    const source = place.menuSource === 'goodprice' ? 'goodprice' : 'menu';
    return {
      ...place,
      price: {
        amount: best.amount,
        rawPrice: best.m.price,
        servings: best.m.servings || 1,
        menuName: best.m.name,
        menuNote: best.m.meal === false ? best.m.note : '',
        source,
        sourceLabel: source === 'goodprice' ? '착한가격업소' : '카카오맵 메뉴',
        updatedAt: source === 'goodprice' ? place.goodprice?.date || null : place.menuUpdatedAt,
        isEstimate: false,
      },
    };
  }
  return !place.menu?.length && place.price.isEstimate && nameMatches(place, query) ? place : null;
}
