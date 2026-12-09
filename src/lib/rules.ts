// 영역·글자 수·기재 금지어 등 기재 규칙. 화면(실시간 점검)과 서버(초안 채점·최종 점검)가 같이 쓴다.
// 학교 기준이 다르면 LIMIT 만 바꾸면 된다.

export const AREAS = ["수학", "자율", "진로", "행특", "통신문", "동아리", "스포츠"] as const;
export type Area = (typeof AREAS)[number];

export const LIMIT: Record<Area, number> = { 수학: 500, 자율: 500, 진로: 500, 행특: 300, 통신문: 500, 동아리: 500, 스포츠: 500 };

export const NAME: Record<Area, string> = {
  수학: "수학 교과 세특(중학교 2·3학년 수학)",
  자율: "자율·자치활동 특기사항",
  진로: "진로활동 특기사항",
  행특: "행동특성 및 종합의견",
  통신문: "개별통신문(가정으로 보내는 학생별 종합 의견)",
  동아리: "동아리활동 특기사항",
  스포츠: "학교스포츠클럽활동 특기사항",
};

export const isArea = (v: unknown): v is Area => typeof v === "string" && (AREAS as readonly string[]).includes(v);

export type StudentFlags = { ban: string; club: number; sport: number; math: number; homeroom: number };

/** 학생이 받는 영역: 수학(수학 수강), 담임 반이면 자율·진로·행특·통신문, 동아리·스포츠는 표시한 학생만. */
export function areasFor(s: StudentFlags, homeroomBan: string): Area[] {
  const mine = s.homeroom === 1 || (!!homeroomBan && s.ban === homeroomBan);
  return AREAS.filter(a =>
    a === "수학" ? s.math === 1 : a === "동아리" ? s.club === 1 : a === "스포츠" ? s.sport === 1 : mine,
  );
}

export const BANNED: Record<string, RegExp> = {
  "교외 대회·수상": /교외\s*대회|경시대회|올림피아드|[금은동]상|대상을\s*받|수상/,
  "논문·학회": /논문을?\s*(투고|게재|등재|발표)|학회|학술지에/,
  "특허·출판": /특허|실용신안|출간|출판/,
  "공인어학·인증시험": /TOEIC|TOEFL|TEPS|HSK|JLPT|토익|토플|한자능력|한국사능력/,
  "대학·기관명": /[가-힣]{2,}대학교|KAIST|POSTECH|카이스트|포스텍/,
  "학교명": /[가-힣]{2,}(고등학교|중학교)/,
  "가족·사회경제적 지위": /아버지|어머니|아빠|엄마|부모님?|친척|삼촌|이모/,
  "모의고사 성적": /모의고사|전국연합|학력평가/,
};
export const CAUTION: Record<string, RegExp> = {
  "1인칭·자기소개서식": /(^|\s)(나는|저는|내가|제가|나의|저의)\s/,
  "추천서식": /추천함|추천합니다|적극\s*추천/,
  "상투어·과장": /탁월한|남다른|깊이\s*있는|매우\s*우수|돋보임|두각을|뛰어남|함양함|역량을\s*키움/,
  "수치": /\d+(?:[.,]\d+)?\s*(?:kg|g|원|일|회|%|명|분|시간|개|배|ppm|cm|m)?/,
  "수식·기호": /[=²³ωπθαβγΔ∫∑√×÷^]|d[A-Za-z]\/d[A-Za-z]|[A-Za-z]\s*=/,
};
export const PLACEHOLDER = /\[교사 (?:관찰|확인|입력)[^\]]*\]\.?/g;
const ENDING = /(함|임|음|됨|보임|냄|짐|김|림|줌|움|봄|옴|힘|침|킴|함\))$/;
/** 빈칸 하나에 선생님이 채울 것으로 보는 글자 수 */
export const BLANK_CHARS = 40;

export type Finding = { kind: "위반" | "주의" | "글자 수 초과" | "근거 없음" | "중복"; where: string; problem: string; fix: string };

export const blanks = (body: string) => (body.match(PLACEHOLDER) ?? []).length;
export const bare = (body: string) => body.replace(PLACEHOLDER, "").trim();

export function sentences(body: string) {
  return bare(body)
    .split(/(?<=[가-힣)])\.\s+|(?<=[가-힣)])\.$/)
    .map(s => s.trim())
    .filter(s => s.length > 3);
}

/** 나이스 기준 바이트: 한글 3, 영문·숫자·공백 1 */
export const bytes = (s: string) => new TextEncoder().encode(s).length;

export function mechanical(area: Area, body: string): Finding[] {
  const rows: Finding[] = [];
  const limit = LIMIT[area];
  const len = bare(body).length;
  const expected = len + BLANK_CHARS * blanks(body);
  if (len <= limit && limit < expected)
    rows.push({ kind: "주의", where: "(전체)", problem: `빈칸을 채우면 약 ${expected}자로 상한 ${limit}자를 넘을 것 같아요`, fix: "본문을 줄이거나 빈칸을 짧게" });
  if (len > limit) rows.push({ kind: "글자 수 초과", where: "(전체)", problem: `빈칸 빼고 ${len}자 > ${limit}자`, fix: "문장을 줄이세요" });
  else if (expected < limit * 0.9)
    rows.push({ kind: "주의", where: "(전체)", problem: `분량 부족: 빈칸을 채워도 약 ${expected}자 (목표 ${Math.floor(limit * 0.9)}~${limit}자)`, fix: "관찰 내용을 채우거나 사실을 더 구체적으로" });
  for (const s of sentences(body)) {
    for (const [kind, rules] of [["위반", BANNED], ["주의", CAUTION]] as const) {
      for (const [name, re] of Object.entries(rules)) {
        const m = s.match(re);
        if (m) rows.push({ kind, where: s.slice(0, 60), problem: `${name} ('${m[0].trim()}')`, fix: "해당 표현을 지우거나 바꿔 쓰기" });
      }
    }
    if (!ENDING.test(s.replace(/\.$/, "").trim()))
      rows.push({ kind: "주의", where: s.slice(0, 40) + "…", problem: "종결어미(~함·~임 권장)", fix: "명사형 종결로" });
  }
  return rows;
}

/** 3글자 묶음 겹침 정도 0~1 (중복 점검) */
export function sim(a: string, b: string) {
  const g = (s: string) => {
    const t = s.replace(/\s/g, "");
    const set = new Set<string>();
    for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
    return set;
  };
  const A = g(a), B = g(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return n / Math.min(A.size, B.size);
}

/** 여러 학생에게 3번 이상 나온 4어절 표현 */
export function commonPhrases(texts: string[], min = 3) {
  const count = new Map<string, number>();
  for (const t of texts) {
    const words = bare(t).replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    for (let i = 0; i + 4 <= words.length; i++) seen.add(words.slice(i, i + 4).join(" "));
    for (const p of seen) count.set(p, (count.get(p) ?? 0) + 1);
  }
  return [...count.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).map(([p]) => p);
}
