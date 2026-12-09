import { api } from "./api";
import type { Area } from "./rules";

// 자동으로 도는 단계(2~6). 1 글자 변환은 자료를 올릴 때, 7 확정은 선생님이 한다.
export const STAGES = [
  { id: "verify", label: "사전 검증", help: "기재할 수 있는 자료인지, 확인할 점이 있는지 봐요" },
  { id: "card", label: "정리", help: "확인된 사실과 키워드만 활동 카드로 모아요" },
  { id: "draft", label: "초안 작성", help: "Claude가 활동 카드로 초안을 써요" },
  { id: "ground", label: "검증관", help: "문장마다 카드에 근거가 있는지 확인해요" },
  { id: "style", label: "문체·중복 검사", help: "금지어·종결어미·글자 수·다른 학생과 겹침을 봐요" },
] as const;
export type StageId = (typeof STAGES)[number]["id"];

export type RunResult = { ok: true } | { ok: false; stage: StageId; error: string; stopped?: boolean };

/** from 단계부터 끝까지 차례로 돌린다. 반려 판정이면 멈춘다(force 로 계속). */
export async function runPipeline(studentId: number, area: Area, from: StageId, onStage: (s: StageId) => void, force = false): Promise<RunResult> {
  const start = STAGES.findIndex(s => s.id === from);
  for (const s of STAGES.slice(start)) {
    onStage(s.id);
    try {
      const r = await api<{ stop: boolean }>(`/api/units/${studentId}/${encodeURIComponent(area)}/run/${s.id}${force ? "?force=1" : ""}`, { method: "POST" });
      if (r.stop) return { ok: false, stage: s.id, error: "사전 검증에서 반려됐어요. 검증 결과를 보고 계속할지 정해 주세요.", stopped: true };
    } catch (e) {
      return { ok: false, stage: s.id, error: (e as Error).message };
    }
  }
  return { ok: true };
}
