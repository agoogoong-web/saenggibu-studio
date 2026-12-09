// AI 호출과 단계별 지시문. 희정T 생기부 에이전트(tools/*.py)의 규칙을 그대로 옮겼다.
// 쓰는 모델은 MODELS 한 곳에서 바꾼다.
import { type Area, LIMIT, NAME, mechanical, BLANK_CHARS, sentences, sim, type Finding } from "../src/lib/rules";
import { GUIDE_CORE, REFS } from "./refs";

// 작성과 확인은 모두 선생님이 쓰는 Claude 한 모델로 한다.
const CLAUDE = "claude-sonnet-5-5";
export const MODELS = {
  verify: CLAUDE, // 2 사전 검증
  card: CLAUDE, // 3 정리(활동 카드)
  writer: CLAUDE, // 4 초안 작성
  grounding: CLAUDE, // 5 검증관(문장별 근거 확인)
  ocr: CLAUDE, // 1 글자 변환(사진)
};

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

## 3. 선생님 확인 필요
- (모순·수준 의심·날짜가 맞지 않는 기록 등 선생님이 확인할 점을 '종류'로. 없으면 '없음')

[학생 제출 자료]
${report.slice(0, 12000)}`;
}

export const verdictOf = (md: string) => {
  const line = md.split("\n").find(l => l.startsWith("판정")) ?? "";
  return line.includes("반려") ? "반려" : line.includes("보류") ? "보류" : line.includes("통과") ? "통과" : "";
};

// --- 3 활동 카드 --------------------------------------------------------------------------------
export function cardPrompt(area: Area, p: { verify: string; report: string; teacher: string; areaNote: string }) {
  const ref = REFS[area];
  const s1 = area === "수학" ? ref.s1.split("\n").filter(l => l.startsWith("- [9")).join("\n") : ref.s1.slice(0, 1500);
  const mats = `[1. 공식 기준]\n${s1}${p.areaNote ? `\n\n[7. 선생님 자료]\n${p.areaNote.slice(0, 1500)}` : ""}`;
  return `너는 중학교 생기부팀 정리관이다. 아래 자료만 근거로, 정확히 아래 형식의 활동 카드를 한국어 마크다운으로 써라.
규칙:
- 자료에 없는 사실을 지어내지 마라.
- [검증결과 — 문제점]의 기재 금지·모순·수준 의심 내용과 [선생님 확인 필요] 항목은 1장에 절대 쓰지 말고 3장에 종류로만 적어라.
- [선생님이 입력한 학생 특성·관찰]은 선생님이 직접 본 것이므로 사실로 쓴다.
- 2장 '활동 내용'은 1장에 쓴 사실만 옮겨라.
- 성취기준 코드가 없는 영역(창체·행특·통신문)은 2장 코드 칸에 '해당 없음'이라고 써라. 2장 성취기준 코드는 [자료집]에 있는 코드만 그대로 써라.
- 학생 이름·학교명·가족·대학·기관 이름은 어디에도 쓰지 마라.

[형식]
# 활동 카드
영역: ${area}
키워드: (이 학생 기록에서 드러나야 할 핵심어 3~5개를 ' · '로. [선생님이 정한 키워드]가 있으면 그것을 그대로 먼저 쓰고 모자라면 보탠다. 보고서에서 학생이 실제로 한 일에서 뽑은 구체적 말만(예: 비용 최적화 · 단위 점검 · 제약조건 해석). '성실', '열정', '우수' 같은 흔한 말 금지)

## 1. 활동 사실 (확인된 것만)
- (6~10줄. 학생이 실제로 한 과정을 순서대로: 문제 설정 → 방법·모델 세우기 → 시행착오와 고친 내용 → 판단 근거 → 결과 → 한계·후속. 각 줄 끝에 근거: [보고서] 또는 [선생님])
- 생각: (2~4줄. 보고서에 학생이 직접 쓴 생각의 변화만: 처음 생각·의문 → 왜 바꿨는지 → 깨달은 점 [보고서])

## 2. 연결
| 활동 내용 | 성취기준 코드 | 역량(학업·진로·공동체) |
|---|---|---|

## 3. 쓰면 안 되는 것 · 확인 필요
- (기재 금지 사항, 확인 안 된 내용, 모순·확인 필요 항목을 '종류'로만. 구체적 이름·기관명은 쓰지 마라)

## 4. 선생님 관찰 칸
- ([선생님이 입력한 학생 특성·관찰]이 있으면 그 내용을 그대로 옮겨 적어라. 없으면 '- 수업 중 질문·태도: [ ]', '- 발표·협업 장면: [ ]', '- 변화·성장: [ ]' 세 줄만 둔다)

[선생님이 입력한 학생 특성·관찰]
${p.teacher || "없음"}

[검증결과 — 문제점]
${section(p.verify, "## 1.") || "없음"}

[검증결과 — 활동 요약]
${section(p.verify, "## 2.")}

[선생님 확인 필요]
${section(p.verify, "## 3.") || "없음"}

[보고서 원문 — 1장의 구체적 과정은 여기서 뽑아라. 원문에 없는 내용은 쓰지 마라]
${p.report.slice(0, 9000)}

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
1. 사실은 카드 1장(활동 사실)에 있는 것만 쓴다. 2장(연결)은 성취기준·역량을 참고하는 용도일 뿐 새 사실의 근거가 아니다. 3장(쓰면 안 되는 것·확인 필요)의 내용은 한 글자도 쓰지 않는다.
2. 카드 4장(선생님 관찰 칸)에 선생님이 입력한 관찰·특성이 있으면 그 내용을 사실로 보고 자연스럽게 녹여 쓴다(진로 희망은 진로·교과 연결에만, 억지로 붙이지 않음).
   4장에 없는 관찰 부분(질문, 태도, 발표, 협업, 변화)은 지어내지 말고 "[교사 관찰: 무엇을 적을지]" 형태로 빈칸을 남긴다.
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

/** 문체·중복검사관: 같은 영역 다른 학생 기록과 많이 겹치는 문장 */
export function dupFindings(body: string, others: { name: string; text: string }[]): Finding[] {
  const rows: Finding[] = [];
  for (const s of sentences(body)) {
    let best = { score: 0, name: "" };
    for (const o of others) for (const t of sentences(o.text)) {
      const sc = sim(s, t);
      if (sc > best.score) best = { score: sc, name: o.name };
    }
    if (best.score >= 0.55) rows.push({ kind: "중복", where: s.slice(0, 60), problem: `${best.name} 학생 기록과 ${Math.round(best.score * 100)}% 겹쳐요`, fix: "이 학생만의 장면으로 바꿔 쓰기" });
  }
  return rows;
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
export const factLines = (card: string) => section(card, "## 1.").split("\n").filter(l => /\[(보고서|선생님)\]/.test(l)).length;

export const cardFacts = (card: string) => section(card, "## 1.") + "\n" + section(card, "## 4.");

/** 검증관(근거) + 문체·중복검사관(기계 점검·다른 학생과 겹침) */
export async function fullCheck(env: Env, area: Area, body: string, card: string, others: { name: string; text: string }[] = []): Promise<Finding[]> {
  const rows: Finding[] = [];
  if (card) {
    for (const g of await grounding(env, cardFacts(card), body))
      rows.push({ kind: "근거 없음", where: g.sentence.slice(0, 60), problem: g.why || "활동 카드에 없는 내용", fix: "지우거나 근거 확인" });
  }
  return [...rows, ...mechanical(area, body), ...dupFindings(body, others)];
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
