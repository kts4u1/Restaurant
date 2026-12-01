#!/usr/bin/env node
// 공공데이터포털에서 "행정안전부_착한가격업소 현황"(전국, 분기별) CSV 를 받는다.
//   node scripts/fetch-goodprice.js [저장할폴더]   (기본 .goodprice-raw)
// 저장: <폴더>/goodprice.csv, <폴더>/meta.json { date, title, url }
// GitHub Actions(.github/workflows/update-goodprice.yml)가 매달 실행한다.
import fs from 'node:fs';
import path from 'node:path';
import { decodeCsv } from '../src/goodprice.js';

const DATASET = '3045247';
const BASE = 'https://www.data.go.kr';
const PAGE = `${BASE}/data/${DATASET}/fileData.do`;
const outDir = process.argv[2] || '.goodprice-raw';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; hankki-choijeoga/1.1; +https://github.com/kts4u1/Restaurant)',
  Accept: 'text/html,application/json,text/csv,*/*',
  Referer: PAGE,
};

async function get(url, options = {}) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { ...options, headers: { ...HEADERS, ...options.headers }, signal: AbortSignal.timeout(60000) });
      return res;
    } catch (err) {
      console.log(`  (${attempt}번째 연결 실패: ${err.message})`);
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
}

/** 받은 파일이 착한가격업소 CSV 인지 확인 (첫 줄에 업소명 컬럼).
 *  파일 전체로 글자 인코딩을 판단한다 (앞부분만 자르면 한글이 중간에 잘려 인코딩을 잘못 짐작한다) */
function csvHeader(buffer) {
  if (!buffer || buffer.length < 200) return '';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return '(ZIP/엑셀 파일)';
  return decodeCsv(buffer).split(/\r?\n/)[0] || '';
}

const uniq = (list) => [...new Set(list)];

async function main() {
  console.log(`▶ ${PAGE}`);
  const pageRes = await get(PAGE);
  if (!pageRes.ok) throw new Error(`데이터 페이지를 열지 못했습니다 (HTTP ${pageRes.status})`);
  const html = await pageRes.text();

  const title = (html.match(/행정안전부_착한가격업소[^<"']{0,40}/) || [''])[0].trim();
  const date8 = (title.match(/(20\d{6})/) || html.match(/착한가격업소[^<]{0,30}(20\d{6})/) || [])[1];
  const date = date8 ? `${date8.slice(0, 4)}-${date8.slice(4, 6)}-${date8.slice(6, 8)}` : null;
  const uddis = uniq(html.match(/uddi:[0-9a-f-]{20,}/gi) || []);
  const fileIds = uniq(html.match(/FILE_\d{9,}/g) || []);
  console.log(`  제목: ${title || '(못 찾음)'} / 기준일: ${date || '(못 찾음)'}`);
  console.log(`  uddi: ${uddis.join(', ') || '없음'} / FILE: ${fileIds.join(', ') || '없음'}`);

  // 다운로드 주소 후보: 페이지에 파일 ID 가 바로 있으면 그것, 없으면 다운로드 정보 조회 후
  const candidates = fileIds.map((id) => `${BASE}/cmm/cmm/fileDownload.do?atchFileId=${id}&fileDetailSn=1`);
  for (const uddi of uddis) {
    const query = `publicDataPk=${DATASET}&publicDataDetailPk=${encodeURIComponent(uddi)}&fileDetailSn=1`;
    for (const method of ['GET', 'POST']) {
      try {
        const res =
          method === 'GET'
            ? await get(`${BASE}/tcs/dss/selectFileDataDownload.do?${query}`)
            : await get(`${BASE}/tcs/dss/selectFileDataDownload.do`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
                body: query,
              });
        const text = await res.text();
        console.log(`  다운로드 정보 조회(${method}) HTTP ${res.status}: ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
        const id = (text.match(/FILE_\d{9,}/) || [])[0];
        const sn = (text.match(/"fileDetailSn"\s*:\s*"?(\d+)/) || [])[1] || '1';
        if (id) candidates.push(`${BASE}/cmm/cmm/fileDownload.do?atchFileId=${id}&fileDetailSn=${sn}`);
      } catch (err) {
        console.log(`  다운로드 정보 조회(${method}) 실패: ${err.message}`);
      }
    }
  }

  for (const url of uniq(candidates)) {
    console.log(`  받는 중: ${url}`);
    try {
      const res = await get(url);
      const buffer = Buffer.from(await res.arrayBuffer());
      console.log(`    HTTP ${res.status}, ${buffer.length.toLocaleString()} bytes, ${res.headers.get('content-type')}`);
      const header = csvHeader(buffer);
      console.log(`    첫 줄: ${header.slice(0, 120)}`);
      if (res.ok && header.includes('업소명')) {
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'goodprice.csv'), buffer);
        fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({ date, title, url, fetchedAt: new Date().toISOString() }, null, 1));
        const lines = decodeCsv(buffer).split(/\r?\n/).filter(Boolean).length;
        console.log(`✔ 저장: ${path.join(outDir, 'goodprice.csv')} (${lines.toLocaleString()}줄, 기준일 ${date || '모름'})`);
        return;
      }
    } catch (err) {
      console.log(`    실패: ${err.message}`);
    }
  }
  throw new Error('착한가격업소 CSV 파일을 받지 못했습니다. 위 기록을 확인해 주세요.');
}

main().catch((err) => {
  console.error(`\n✖ ${err.message}`);
  process.exit(1);
});
