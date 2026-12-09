import { api } from "./api";
import type { Area } from "./rules";

export const STAGES = [
  { id: "verify", label: "사전 검증", help: "자료가 기재 가능한지, 무엇을 확인할지 봐요" },
  { id: "factcheck", label: "사실확인", help: "책·개념·활동을 웹에서 찾아 확인해요" },
  { id: "card", label: "활동 카드", help: "확인된 사실과 키워드만 모아요" },
  { id: "draft", label: "두 초안 비교", help: "두 AI가 따로 쓰고 면접위원 관점으로 골라요" },
  { id: "check", label: "최종 점검", help: "금지어·글자 수·근거 없는 문장을 찾아요" },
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
