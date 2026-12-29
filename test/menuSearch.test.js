import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMenu, withMenu } from '../public/menuSearch.js';

const place = (over = {}) => ({
  name: '우리식당',
  category: '음식점 > 한식',
  menuSource: 'menu',
  menuUpdatedAt: '2026-12-01',
  price: { amount: 4000, menuName: '라면', source: 'menu', isEstimate: false },
  menu: [
    { name: '라면', price: 4000, meal: true },
    { name: '치즈돈가스', price: 9500, meal: true },
    { name: '등심 돈까스', price: 8500, meal: true },
    { name: '부대찌개(2인분)', price: 18000, meal: true, servings: 2, perPerson: 9000 },
    { name: '김치찌개', price: 4000, meal: false, note: '고기 주문 후 추가 메뉴' },
    { name: '찹쌀순대', price: 5000, meal: false, note: '사이드 메뉴' },
    { name: '순대 추가', price: 2000, meal: false, note: '추가·음료 메뉴' },
  ],
  ...over,
});

test('메뉴 찾기: 표기가 달라도 찾고, 그 메뉴 중 가장 싼 가격을 쓴다', () => {
  for (const q of ['돈까스', '돈가스', '돈카츠', ' 돈 까스 ']) {
    const p = withMenu(place(), q);
    assert.equal(p.price.menuName, '등심 돈까스', q);
    assert.equal(p.price.amount, 8500);
    assert.equal(p.price.source, 'menu');
  }
  assert.equal(normalizeMenu('자장면'), normalizeMenu('짜장면'));
  assert.equal(normalizeMenu('김치 찌게'), normalizeMenu('김치찌개'));
});

test('메뉴 찾기: 2인분 메뉴는 1인 가격으로', () => {
  const p = withMenu(place(), '부대찌개');
  assert.deepEqual([p.price.amount, p.price.rawPrice, p.price.servings], [9000, 18000, 2]);
});

test('메뉴 찾기: 고기 뒤에 시키는 메뉴·추가 메뉴는 빼고, 사이드는 직접 찾을 때만', () => {
  assert.equal(withMenu(place(), '김치찌개'), null);
  const p = withMenu(place(), '순대');
  assert.equal(p.price.menuName, '찹쌀순대');
  assert.equal(p.price.menuNote, '사이드 메뉴');
});

test('메뉴 찾기: 메뉴가 없으면 빼고, 메뉴판 없는 전문점은 추정 가격으로 남긴다', () => {
  assert.equal(withMenu(place(), '냉면'), null);
  const estimate = { amount: 8000, menuName: '국수', source: 'estimate', isEstimate: true };
  const shop = place({ name: '할매칼국수', menu: [], menuSource: null, price: estimate });
  assert.equal(withMenu(shop, '칼국수'), shop);
  assert.equal(withMenu(place({ menu: [], menuSource: null, price: estimate }), '칼국수'), null);
  assert.equal(withMenu(shop, ''), shop, '찾는 메뉴가 없으면 그대로');
});

test('메뉴 찾기: 내가 입력한 가격이 그 메뉴면 그 가격을 쓴다', () => {
  const mine = place({ price: { amount: 7000, menuName: '돈까스', source: 'user', isEstimate: false } });
  assert.equal(withMenu(mine, '돈가스').price.amount, 7000);
});
