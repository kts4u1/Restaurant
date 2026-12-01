#!/usr/bin/env node
// 착한가격업소 CSV(공공데이터포털에서 받은 파일)를 앱 데이터로 가져온다.
//
//   node scripts/import-goodprice.js 받은파일1.csv 받은파일2.csv ...
//   node scripts/import-goodprice.js --geocode 받은파일.csv   (좌표 없는 업소는 주소로 좌표 찾기)
//   node scripts/import-goodprice.js --reset 받은파일.csv     (기존 데이터를 지우고 새로)
//
// 결과는 data/goodprice.json 에 합쳐서 저장된다.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { decodeCsv, parseCsv, rowsToEntries } from '../src/goodprice.js';
import { createKakaoLocal } from '../src/providers/kakaoLocal.js';
import { createOsm } from '../src/providers/osm.js';
import { readJsonFile, writeJsonFile } from '../src/fsUtil.js';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const dateArg = option('--date');
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--date');
const geocode = args.includes('--geocode');
const reset = args.includes('--reset');

if (!files.length) {
  console.log(`사용법: node scripts/import-goodprice.js [--geocode] [--reset] [--date YYYY-MM-DD] 파일.csv ...

공공데이터포털(data.go.kr)에서 "착한가격업소"로 검색해 CSV 파일을 받은 뒤 실행하세요.
(행정안전부 전국 파일은 node scripts/fetch-goodprice.js 로 자동으로 받을 수 있습니다)
--geocode : 위도/경도가 없는 업소를 주소로 좌표 변환 (카카오 키가 있으면 카카오, 없으면 OpenStreetMap)
--reset   : 기존 data/goodprice.json 을 비우고 새로 만듭니다 (전에 찾은 좌표는 다시 씁니다)
--date    : 파일에 기준일 컬럼이 없을 때 쓸 데이터 기준일`);
  process.exit(1);
}

const config = loadConfig();
const outFile = path.join(config.dataDir, 'goodprice.json');
const previous = readJsonFile(outFile, []);
// 전에 찾아 둔 좌표는 --reset 이어도 다시 쓴다 (분기마다 새 업소만 좌표를 찾으면 된다)
const knownCoords = new Map(previous.filter((e) => e.lat != null).map((e) => [e.id, [e.lat, e.lng]]));
const byId = new Map((reset ? [] : previous).map((e) => [e.id, e]));

let added = 0;
for (const file of files) {
  const text = decodeCsv(fs.readFileSync(file));
  const stats = {};
  const entries = rowsToEntries(parseCsv(text), { sourceName: path.basename(file), stats });
  for (const e of entries) {
    if (!byId.has(e.id)) added++;
    const old = byId.get(e.id);
    const [lat, lng] = e.lat != null ? [e.lat, e.lng] : old?.lat != null ? [old.lat, old.lng] : knownCoords.get(e.id) || [null, null];
    byId.set(e.id, { ...old, ...e, lat, lng, date: e.date || dateArg || old?.date || null });
  }
  console.log(`✔ ${path.basename(file)}: 음식점 ${entries.length}곳 읽음`);
  console.log('  업종별: ' + Object.entries(stats).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' | '));
}

if (geocode) {
  const kakao = Boolean(config.kakaoRestKey);
  const geocoder = kakao
    ? createKakaoLocal({ apiKey: config.kakaoRestKey, baseUrl: config.kakaoApiBase })
    : createOsm({ overpassUrls: [], nominatimUrl: config.nominatimUrl, userAgent: config.userAgent });
  const missing = [...byId.values()].filter((e) => e.lat == null && e.address);
  console.log(`좌표 찾는 중: ${missing.length}곳 (${kakao ? '카카오, 8곳씩 동시에' : 'OpenStreetMap - 1초에 1곳'})`);
  let ok = 0;
  let done = 0;
  let failed = 0;
  const workers = Array.from({ length: kakao ? 8 : 1 }, async () => {
    while (missing.length) {
      const e = missing.shift();
      try {
        const [hit] = await geocoder.geocode(e.address);
        if (hit) {
          e.lat = Math.round(hit.lat * 1e6) / 1e6;
          e.lng = Math.round(hit.lng * 1e6) / 1e6;
          ok++;
        }
      } catch (err) {
        failed++;
        // 키 오류처럼 계속해도 소용없는 오류면 멈춘다
        if (err.status === 401 || err.status === 403) throw err;
      }
      if (!kakao) await new Promise((r) => setTimeout(r, 1100));
      if (++done % 500 === 0) console.log(`  ${done}곳 처리 (좌표 ${ok}곳)`);
    }
  });
  await Promise.all(workers);
  console.log(`✔ 좌표 ${ok}곳 찾음${failed ? ` (오류 ${failed}곳)` : ''}`);
}

const all = [...byId.values()];
writeJsonFile(outFile, all);
const withCoords = all.filter((e) => e.lat != null).length;
console.log(`\n저장 완료: ${outFile}\n  전체 ${all.length}곳 (새로 추가 ${added}곳), 좌표 있음 ${withCoords}곳`);
if (withCoords < all.length) {
  console.log('  ※ 좌표가 없는 업소는 지도 검색 결과와 이름·주소가 같을 때만 연결됩니다. --geocode 옵션을 쓰면 더 많이 연결됩니다.');
}
