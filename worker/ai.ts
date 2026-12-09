// AI 호출과 단계별 지시문. 희정T 생기부 에이전트(tools/*.py)의 규칙을 그대로 옮겼다.
// 쓰는 모델은 MODELS 한 곳에서 바꾼다.
import { type Area, LIMIT, NAME, mechanical, PLACEHOLDER, BLANK_CHARS, bare, sentences, sim, type Finding } from "../src/lib/rules";
import { GUIDE_CORE, REFS } from "./refs";

export const MODELS = {
  verify: "gpt-6.1-sol", // 1 사전 검증
  research: "gpt-6.1-sol", // 2 사실확인 정리
  card: "claude-sonnet-5-5", // 3 활동 카드
  writerA: "claude-sonnet-5-5", // 4 초안 A
  writerB: "gemini-4-argon", // 4 초안 B
  judge: "gpt-6.2-astra", // 4 두 안 평가(입학 면접위원 관점)
  grounding: "gpt-6-luna", // 5 문장별 근거 확인
  ocr: "gemini-4-argon", // 사진 속 글자 읽기
};
export const WRITER_LABEL: Record<"A" | "B", string> = { A: "Claude", B: "Gemini" };

export type Env = { BAZE_API_KEY?: string; BAZE_API_BASE?: string };

export class AiError extends Error {}

type Msg = { role: "system" | "user"; content: string | unknown[] };

export async function chat(env: Env, model: string, messages: Msg[], maxTokens = 4000): Promise<string> {
  if (!env.BAZE_API_KEY || !env.BAZE_API_BASE) throw new AiError("AI 연결 정보가 없어요. 앱 키를 만든 뒤 다시 시도해 주세요.");
  const base = env.BAZE_API_BASE.replace(/\/$/, "");
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.BAZE_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
    });
    if (r.ok) {
      const j = (await r.json()) as { choices?: { message?: { content?: string }; finish_reason?: string }[]; usage?: unknown };
      const text = j.choices?.[0]?.message?.content ?? "";
      if (j.choices?.[0]?.finish_reason === "length") console.warn(`[ai] ${model} 답이 길이 한도에서 끊김 ${JSON.stringify(j.usage)}`);
      if (text.trim()) return text;
    } else {
      console.error(`[ai] ${model} ${r.status} ${(await r.text()).slice(0, 300)}`);
      if (r.status < 500 && r.status !== 429) break;
    }
  }
  throw new AiError("AI 요청을 완료하지 못했어요. 다시 시도해 주세요. 계속되면 앱 관리자에게 알려 주세요.");
}

const ask = (env: Env, model: string, prompt: string, maxTokens?: number) => chat(env, model, [{ role: "user", content: prompt }], maxTokens);

/** ```markdown … ``` 껍데기 벗기기 */
export const unfence = (s: string) => s.trim().replace(/^```(?:markdown|md)?\s*\n?/, "").replace(/\n?```\s*$/, "").trim();

/** "## 1." 처럼 시작하는 장 하나(다음 같은 단계 제목 전까지) */
export function section(doc: string, head: string, until = "\n## ") {
  const i = doc.indexOf(head);
  if (i < 0) return "";
  const rest = doc.slice(i);
  const j = rest.indexOf(until, head.length);
  return (j < 0 ? rest : rest.slice(0, j)).trim();
}

// --- 개인정보 가리기: 밖으로 보내기 전 이름·학번·연락처·학교명 ---------------------------------
export function mask(text: string, who: { name: string; sid: string }, roster: { name: string; sid: string }[] = []) {
  let t = text;
  const people = [who, ...roster];
  for (const p of people) {
    if (p.sid && p.sid.length >= 4) t = t.split(p.sid).join("[학번]");
    const n = p.name.replace(/^예시:\s*/, "").trim();
    if (n.length >= 2) {
      t = t.split(n).join("학생");
      if (n.length === 3) t = t.replace(new RegExp(`${n.slice(1)}(?=\\s*(?:이가|이는|이의|이|가|는|학생))`, "g"), "학생");
    }
  }
  return t
    .replace(/01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/g, "[연락처]")
    .replace(/\d{6}[-\s]?[1-4]\d{6}/g, "[주민번호]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[이메일]")
    .replace(/[가-힣]{2,}(초등학교|중학교|고등학교)/g, "[학교]");
}

// --- 1 사전 검증 ---------------------------------------------------------------------------------
export function verifyPrompt(area: Area, report: string) {
  return `너는 중학교 생활기록부팀 검증관이다. 아래 학생 제출 자료를 읽고 '${NAME[area]}' 초안을 쓰기 전에 사전 검증하라. 개인정보는 가려져 있다.
규칙: 자료에 있는 내용만 근거로 삼는다. 지어내지 않는다. 학생 이름·학교명·가족·연락처는 어디에도 쓰지 않는다.
판정 기준: 통과(바로 진행 가능) / 보류(확인 후 진행) / 반려(기재 금지 활동이 핵심이거나 자료가 사실상 없음).
${GUIDE_CORE.slice(0, 2500)}

정확히 아래 형식의 마크다운으로만 답하라.
# 사전 검증
판정: 통과 / 보류(확인 후 진행) / 반려 중 하나
영역: ${area}

## 1. 문제점
| 구분 | 내용 | 이유 |
|---|---|---|
(구분: 기재 금지 / 모순 / 수준 의심 / 표절 의심 / 기타. 없으면 '| 없음 | | |')

## 2. 활동 요약 (개인정보 가림)
- 무엇을:
- 왜(동기):
- 어떻게(과정·역할):
- 결과·배운 점:
- 후속 탐구:
- 보고서에 나온 근거 문장: (원문 그대로 「」로 2~4개)

## 3. 사실확인관에게 넘길 것
### 확인할 항목
| 종류(도서/논문/영상/대회/기관/개념/활동 사실) | 이름 | 보고서에서 어떻게 쓰였나 |
|---|---|---|
(최대 4줄. 없으면 '| 없음 | | |')
### 조사 질문
1. 이 활동을 중학생이 정규 수업·학교 활동 안에서 할 수 있는가?
2. (활동과 관련해 세특에 쓸 만한 공식·학술 자료는 무엇인가)
3. (이 학생 자료에서 확인이 필요한 점 하나)

[학생 제출 자료]
${report.slice(0, 12000)}`;
}

export const verdictOf = (md: string) => {
  const line = md.split("\n").find(l => l.startsWith("판정")) ?? "";
  return line.includes("반려") ? "반려" : line.includes("보류") ? "보류" : line.includes("통과") ? "통과" : "";
};

// --- 2 사실확인 (웹 검색 + 정리) ----------------------------------------------------------------
type Hit = { title: string; url: string; text: string };

async function exaSearch(env: Env, query: string): Promise<Hit[]> {
  const base = env.BAZE_API_BASE!.replace(/\/$/, "");
  const r = await fetch(`${base}/exa/search/`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.BAZE_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ query, numResults: 4, contents: { highlights: { numSentences: 3 } } }),
  });
  if (!r.ok) {
    console.error(`[exa] ${r.status} ${(await r.text()).slice(0, 200)}`);
    return [];
  }
  const j = (await r.json()) as { results?: { title?: string; url?: string; highlights?: string[]; text?: string }[] };
  return (j.results ?? []).map(x => ({ title: x.title ?? "", url: x.url ?? "", text: (x.highlights ?? []).join(" ").slice(0, 600) || (x.text ?? "").slice(0, 600) }));
}

export function itemsToCheck(verifyMd: string) {
  const sec = section(verifyMd, "### 확인할 항목", "\n### ");
  return sec
    .split("\n")
    .filter(l => l.startsWith("|") && !l.includes("---") && !l.includes("종류"))
    .map(l => l.split("|").map(c => c.trim()).filter(Boolean))
    .filter(c => c.length >= 2 && c[0] !== "없음")
    .map(c => ({ kind: c[0], name: c[1] }))
    .slice(0, 4);
}

export async function factcheck(env: Env, area: Area, verifyMd: string) {
  const items = itemsToCheck(verifyMd);
  const summary = section(verifyMd, "## 2.");
  const questions = section(verifyMd, "### 조사 질문");
  const queries = [...items.map(i => `${i.name} ${i.kind === "개념" ? "중학교 수학" : ""}`.trim()), `중학교 ${NAME[area]} ${summary.split("\n")[1]?.replace(/^- 무엇을:\s*/, "") ?? ""}`.slice(0, 120)];
  const results = await Promise.all(queries.map(q => exaSearch(env, q)));
  const hits = results.flat().filter(h => h.url);
  const urls = new Set(hits.map(h => h.url));
  const listing = hits.map((h, i) => `[${i + 1}] ${h.title}\n주소: ${h.url}\n발췌: ${h.text}`).join("\n\n") || "검색 결과 없음";
  const prompt = `너는 중학교 생기부팀 사실확인관이다. 아래 [검색 결과]만 근거로, 정확히 아래 형식의 마크다운 문서를 한국어로 써라.
규칙: 검색 결과에 없는 자료·링크를 지어내지 마라. 근거(제목·출처)가 없는 것은 '확인됨'으로 쓰지 마라. 블로그·영상은 '아이디어용'이라고 표시하라. '출처 종류' 칸에는 공식/학술/블로그·영상 중 하나만 쓴다. 링크는 [검색 결과]의 주소를 한 글자도 바꾸지 말고 그대로 적어라. 없으면 '링크 없음'.

[형식]
# 사실확인
종합: 사실로 볼 수 있음 / 일부 확인 필요 / 사실로 보기 어려움 (하나만)

## 1. 항목별 확인
| 항목 | 판정(확인됨/확인 안 됨/불확실) | 근거(제목·출처·링크) | 출처 종류 |
|---|---|---|---|

## 2. 활동 가능성 판단
(중학생이 정규 수업·학교 활동 안에서 할 수 있는지, 근거와 함께 3~5줄)

## 3. 세특에 쓸 수 있는 관련 자료
| 자료 | 종류 | 활동과의 연결 | 출처 종류 | 링크 |
|---|---|---|---|---|

## 4. 선생님 확인 필요
(확인 안 됨·불확실 항목. 없으면 "없음")

[활동 요약]
${summary}

[확인할 항목]
${items.map(i => `- ${i.kind}: ${i.name}`).join("\n") || "없음"}

[조사 질문]
${questions}

[검색 결과]
${listing}`;
  let out = unfence(await ask(env, MODELS.research, prompt, 6000));
  // 검색 결과에 없는 주소는 지운다
  out = out.replace(/https?:\/\/[^\s|)\]>]+/g, u => (urls.has(u) ? u : "(링크 확인 필요)"));
  return out;
}

// --- 3 활동 카드 --------------------------------------------------------------------------------
export function cardPrompt(area: Area, p: { verify: string; fact: string; report: string; teacher: string; areaNote: string }) {
  const ref = REFS[area];
  const s1 = area === "수학" ? ref.s1.split("\n").filter(l => l.startsWith("- [9")).join("\n") : ref.s1.slice(0, 1500);
  const mats = `[1. 공식 기준]\n${s1}\n\n[3. 주제 아이디어]\n${ref.s3.slice(0, 1800)}${p.areaNote ? `\n\n[7. 선생님 자료]\n${p.areaNote.slice(0, 1500)}` : ""}`;
  return `너는 중학교 생기부팀 정리관이다. 아래 자료만 근거로, 정확히 아래 형식의 활동 카드를 한국어 마크다운으로 써라.
규칙:
- 자료에 없는 사실을 지어내지 마라. '사실로 보기 어려움'·'확인 안 됨'·'불확실' 판정을 받은 내용은 1장에 쓰지 말고 4장에 종류로만 적어라.
- [검증결과 — 문제점]에 있는 모순·수준 의심 내용과 [선생님 확인 필요] 항목은 1장에 절대 쓰지 말고 4장에 '확인 필요'로 적어라.
- [선생님이 입력한 학생 특성·관찰]은 선생님이 직접 본 것이므로 사실로 쓴다.
- 2장 '활동 내용'은 1장에 쓴 사실만 옮겨라. [사실확인]의 관련 자료·추천 탐구는 학생이 한 일이 아니므로 2장에 넣지 말고 3장에만 넣어라.
- 성취기준 코드가 없는 영역(창체·행특·통신문)은 2장 코드 칸에 '해당 없음'이라고 써라. 2장 성취기준 코드는 [자료집]에 있는 코드만 그대로 써라.
- 3장 링크는 [사실확인]에 있는 주소만 그대로 옮겨라. 없으면 '링크 없음'.
- 학생 이름·학교명·가족·대학·기관 이름은 어디에도 쓰지 마라.

[형식]
# 활동 카드
영역: ${area}
키워드: (이 학생 기록에서 드러나야 할 핵심어 3~5개를 ' · '로. [선생님이 정한 키워드]가 있으면 그것을 그대로 먼저 쓰고 모자라면 보탠다. 보고서에서 학생이 실제로 한 일에서 뽑은 구체적 말만(예: 비용 최적화 · 단위 점검 · 제약조건 해석). '성실', '열정', '우수' 같은 흔한 말 금지)

## 1. 활동 사실 (확인된 것만)
- (6~10줄. 학생이 실제로 한 과정을 순서대로: 문제 설정 → 방법·모델 세우기 → 시행착오와 고친 내용 → 판단 근거 → 결과 → 한계·후속. 각 줄 끝에 근거: [보고서] 또는 [사실확인] 또는 [선생님])
- 생각: (2~4줄. 보고서에 학생이 직접 쓴 생각의 변화만: 처음 생각·의문 → 왜 바꿨는지 → 깨달은 점 [보고서])

## 2. 연결
| 활동 내용 | 성취기준 코드 | 역량(학업·진로·공동체) |
|---|---|---|

## 3. 활용할 자료 (사실확인관이 확인한 것)
| 자료 | 활동과의 연결 | 출처 종류 | 링크 |
|---|---|---|---|

## 4. 쓰면 안 되는 것 · 확인 필요
- (기재 금지 사항, 확인 안 된 내용, 모순·확인 필요 항목을 '종류'로만. 구체적 이름·기관명은 쓰지 마라)

## 5. 선생님 관찰 칸
- ([선생님이 입력한 학생 특성·관찰]이 있으면 그 내용을 그대로 옮겨 적어라. 없으면 '- 수업 중 질문·태도: [ ]', '- 발표·협업 장면: [ ]', '- 변화·성장: [ ]' 세 줄만 둔다)

[선생님이 입력한 학생 특성·관찰]
${p.teacher || "없음"}

[검증결과 — 문제점]
${section(p.verify, "## 1.") || "없음"}

[검증결과 — 활동 요약]
${section(p.verify, "## 2.")}

[보고서 원문 — 1장의 구체적 과정은 여기서 뽑아라. 원문에 없는 내용은 쓰지 마라]
${p.report.slice(0, 9000)}

[선생님 확인 필요]
${section(p.fact, "## 4.") || "없음"}

[사실확인]
${p.fact.slice(0, 6000) || "없음"}

[자료집]
${mats}`;
}

export function keywords(card: string) {
  const line = card.split("\n").find(l => l.startsWith("키워드")) ?? "";
  return (line.split(":")[1] ?? "")
    .split(/[·,|#]/)
    .map(w => w.trim())
    .filter(w => w.length > 1 && w.length < 20)
    .slice(0, 6);
}

// --- 4 초안 두 개 + 평가 ------------------------------------------------------------------------
export function draftPrompt(area: Area, card: string, areaNote: string, avoid: string[]) {
  const guide = REFS[area].s4.slice(0, 2500) + (areaNote ? `\n\n[선생님이 준 추가 자료 — 위 원칙과 함께 반영. 서로 맞지 않는 부분만 이 자료를 따름]\n${areaNote.slice(0, 1500)}` : "");
  return `너는 중학교 교사를 돕는 학교생활기록부 초안 작성자야. 아래 활동 카드만 근거로 초안을 써 줘. 개인정보는 가려져 있어.

반드시 지킬 것:
1. 사실은 카드 1장(활동 사실)에 있는 것만 쓴다. 2장(연결)은 성취기준·역량을 참고하는 용도일 뿐 새 사실의 근거가 아니다. 3장 자료(블로그·논문)의 내용을 학생이 한 일처럼 쓰지 않는다. 4장(쓰면 안 되는 것·확인 필요)의 내용은 한 글자도 쓰지 않는다.
2. 카드 5장(선생님 관찰 칸)에 선생님이 입력한 관찰·특성이 있으면 그 내용을 사실로 보고 자연스럽게 녹여 쓴다(진로 희망은 진로·교과 연결에만, 억지로 붙이지 않음).
   5장에 없는 관찰 부분(질문, 태도, 발표, 협업, 변화)은 지어내지 말고 "[교사 관찰: 무엇을 적을지]" 형태로 빈칸을 남긴다.
3. 문장은 명사형 종결(~함, ~임, ~보임). 학생 1인칭·추천서식·과장 수식어 금지.
4. 사실을 나열하지 말고 '학생이 어떤 생각을 가지고 무슨 활동을 했는지'가 보이게 쓴다. 흐름: 학생의 의문·처음 생각 → 그 생각 때문에 한 활동(어떤 판단을 하고 무엇을 고쳤는지) → 활동하며 바뀐 생각·깨달음.
   학생의 생각은 카드 1장의 [보고서] 근거가 있는 것만 쓴다. 주제 소개나 역량 총평으로 채우지 않는다.
4-1. 가정·조건·변수를 쉼표로 늘어놓지 않는다. 학생이 왜 그 조건을 넣었는지 한 구절로만 쓴다.
4-2. 수치(양·금액·날짜·횟수·소수 등 숫자)는 쓰지 않는다. 예: '하루 2kg, 7일' → '하루 소비량과 신선도 유지 기간을 가정하고'.
4-3. 카드 맨 위 '키워드:'의 낱말들이 초안에서 분명히 드러나게 쓴다. 키워드마다 학생이 실제로 한 구체적 행동과 함께 최소 한 번 쓰고, 가장 중요한 키워드는 첫 문장이나 마지막 문장에 둔다. '#'을 붙이거나 키워드만 늘어놓지 않는다.
5. 흔한 생기부 문장 틀("~을 통해 ~역량을 함양함", "~에 대한 깊은 관심을 바탕으로")을 쓰지 말고, 이 학생 활동에서만 나올 수 있는 문장으로 쓴다.
6. 분량: 선생님이 빈칸을 채운 뒤 전체가 상한(${LIMIT[area]}자)의 90~100%가 되게 쓴다. 빈칸 하나는 선생님이 약 ${BLANK_CHARS}자를 채운다고 보고, 본문(빈칸 제외)은 '상한 − 빈칸 수×${BLANK_CHARS}자' 근처로 쓴다.
   분량을 채우려고 사실이나 해석을 덧붙이지 않는다. 카드에 없는 비교·결론·의미 부여는 쓰지 않는다. 카드에 있는 과정을 순서대로 자세히 풀어 쓰는 것만 허용한다. 그래도 모자라면 작성 메모에 '사실 부족으로 ○자'라고 적는다.
   빈칸은 꼭 필요한 것만 최대 2개, 짧게(예: [교사 관찰: 발표 장면]) 남긴다.
6-1. 수식과 기호(=, ², π, ∫, ×, 그리스 문자, 영문 변수)는 쓰지 않고 말로 풀어 쓴다.
6-2. 같은 대상은 한 가지 용어로 통일한다.
7. 아래 형식 그대로, 다른 말 없이 답한다.

[형식]
## 본문
(초안 한 문단)
## 작성 메모
- (교사가 채울 빈칸 목록, 근거가 약해 뺀 내용)

[활동 카드]
${card}

[${NAME[area]} 작성 원칙]
${guide}
${avoid.length ? `\n[다른 학생 기록에 이미 여러 번 쓴 표현 — 쓰지 말 것]\n${avoid.slice(0, 30).map(a => `- ${a}`).join("\n")}` : ""}`;
}

export function splitDraft(raw: string) {
  const t = unfence(raw);
  const body = section(t, "## 본문").replace(/^## 본문\s*/, "").trim() || t.split("## 작성 메모")[0].trim();
  const memo = section(t, "## 작성 메모").replace(/^## 작성 메모\s*/, "").trim();
  return { body: body.replace(/\n+/g, " ").replace(/\s{2,}/g, " ").trim(), memo };
}

export function judgePrompt(area: Area, kws: string[], a: string, b: string) {
  return `너는 고등학교 입학전형(특목고·자사고 자기주도학습전형) 면접위원이다. 중학생 기록이다. 같은 학생의 '${NAME[area]}' 기록 두 안(A, B)을 읽고 평가하라. 개인정보는 없다.
평가 기준:
1. 특성: 이 학생만의 생각·태도·역량(${kws.join(" · ")})이 구체적인 행동 장면으로 드러나는가 (1~5, 소수 첫째 자리까지)
2. 매력: 아래 평가 관점에서 뽑고 싶은 학생으로 읽히는가, 흔한 기록과 구별되는 희소한 내용이 있는가 (1~5, 소수 첫째 자리까지)
두 안의 점수가 같아지지 않도록 차이를 분명히 매겨라. 답은 JSON 한 줄로만.
형식: {"A": {"특성": 숫자, "매력": 숫자}, "B": {"특성": 숫자, "매력": 숫자}, "더나은안": "A 또는 B", "이유": "한 문장"}
[평가하는 쪽이 보는 점]
${REFS[area].s2.slice(0, 900)}
[A안]
${a}
[B안]
${b}`;
}

type Judge = { A: { 특성: number; 매력: number }; B: { 특성: number; 매력: number }; 이유?: string };
export function parseJudge(raw: string): Judge | null {
  for (const m of raw.matchAll(/\{[^{}]*"A"\s*:\s*\{[^{}]*\}[^{}]*"B"\s*:\s*\{[^{}]*\}[^{}]*\}/g)) {
    try {
      const j = JSON.parse(m[0]) as Judge;
      if (Number.isFinite(Number(j.A.특성)) && Number.isFinite(Number(j.B.매력))) return j;
    } catch { /* 다음 후보 */ }
  }
  return null;
}

const hasKw = (raw: string, kw: string) => { const body = bare(raw); return body.replace(/\s/g, "").includes(kw.replace(/\s/g, "")) || kw.split(/\s+/).filter(w => w.length > 1).every(w => body.includes(w)); };

/** 두 안을 같은 기준으로 채점. 높을수록 좋음 (draft.py score 와 같은 식) */
export function score(area: Area, body: string, ungrounded: number, kws: string[]) {
  const rows = mechanical(area, body);
  const bad = rows.filter(r => r.kind === "위반" || r.kind === "글자 수 초과").length;
  const warn = rows.filter(r => r.kind === "주의" && !r.problem.startsWith("분량") && !r.problem.startsWith("빈칸을 채우면")).length;
  const cov = kws.filter(w => hasKw(body, w)).length;
  const expected = bare(body).length + BLANK_CHARS * (body.match(PLACEHOLDER) ?? []).length;
  const lenpen = Math.min(20, Math.abs(expected - LIMIT[area] * 0.95) / 10) + (bare(body).length < LIMIT[area] * 0.4 ? 40 : 0);
  return { total: Math.round((100 - 15 * bad - 8 * ungrounded - 3 * warn + 6 * cov - lenpen) * 10) / 10, bad, warn, cov: `${cov}/${kws.length}`, expected };
}

/** 같은 영역 다른 학생 기록과 다른 정도 0~10 */
export function rarity(body: string, others: string[]) {
  const mine = sentences(body);
  const theirs = others.flatMap(sentences);
  if (!mine.length || !theirs.length) return 10;
  const avg = mine.reduce((s, x) => s + Math.max(...theirs.map(o => sim(x, o))), 0) / mine.length;
  return Math.round(10 * (1 - avg) * 10) / 10;
}

// --- 5 근거 확인 -------------------------------------------------------------------------------
export async function grounding(env: Env, facts: string, body: string) {
  const sents = sentences(body);
  if (!sents.length) return [] as { n: number; sentence: string; why: string }[];
  const listing = sents.map((s, i) => `${i + 1}. ${s}`).join("\n");
  const raw = await ask(env, MODELS.grounding, `아래 [근거]만 보고, [문장] 각각이 근거에 있는 사실인지 판정하라.
근거에 없는 사실(숫자, 장비, 결과, 행동)이 들어 있으면 '없음'. 표현만 다르고 사실이 같으면 '있음'.
한 줄에 하나씩 JSON으로만 답하라. 예: {"n": 1, "판정": "있음", "이유": ""}

[근거]
${facts}

[문장]
${listing}`, 3000);
  const out: { n: number; sentence: string; why: string }[] = [];
  for (const line of raw.split("\n")) {
    try {
      const j = JSON.parse(line.trim().replace(/,$/, "")) as { n?: number; 판정?: string; 이유?: string };
      if (typeof j.n === "number" && j.n >= 1 && j.n <= sents.length && j.판정 === "없음") out.push({ n: j.n, sentence: sents[j.n - 1], why: j.이유 ?? "" });
    } catch { /* JSON 아닌 줄 */ }
  }
  return out;
}

/** 활동 카드 1장에 근거 표시가 붙은 사실 줄 수 */
export const factLines = (card: string) => section(card, "## 1.").split("\n").filter(l => /\[(보고서|사실확인|선생님)\]/.test(l)).length;

export const cardFacts = (card: string) => section(card, "## 1.") + "\n" + section(card, "## 5.");

export async function fullCheck(env: Env, area: Area, body: string, card: string): Promise<Finding[]> {
  const rows = mechanical(area, body);
  if (card) {
    for (const g of await grounding(env, cardFacts(card), body))
      rows.push({ kind: "근거 없음", where: g.sentence.slice(0, 60), problem: g.why || "활동 카드에 없는 내용", fix: "지우거나 근거 확인" });
  }
  return rows;
}

// --- 사진 속 글자 ---------------------------------------------------------------------------------
export async function ocr(env: Env, dataUrl: string) {
  return chat(env, MODELS.ocr, [
    {
      role: "user",
      content: [
        { type: "text", text: "이 사진에 있는 글을 빠짐없이 그대로 옮겨 적어라. 설명·요약 없이 글만. 손글씨도 읽어라. 글이 없으면 '(글 없음)'." },
        { type: "image_url", image_url: { url: dataUrl } },
      ],
    },
  ], 6000);
}
