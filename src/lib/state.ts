import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { Area } from "./rules";

export type Student = {
  id: number; sid: string; name: string; ban: string; math: number; club: number; sport: number; homeroom: number;
  career: string; traits: string; keywords: string; areas: Area[];
};
export type UnitSummary = {
  student_id: number; area: Area; stage: string; verdict: string; draft_len: number; final_len: number;
  check_json: string; final_at: string | null; updated_at: string; note_len: number;
};
export type AppState = {
  homeroom: string; clubName: string; students: Student[]; units: UnitSummary[];
  counts: { student_id: number; area: Area; n: number }[]; limits: Record<Area, number>;
};

export type Cell = "off" | "none" | "file" | "work" | "draft" | "done" | "warn";
export const CELL_LABEL: Record<Cell, string> = { off: "", none: "자료 없음", file: "자료 있음", work: "만드는 중", draft: "초안", done: "완성", warn: "점검 필요" };

export function cellOf(st: AppState, s: Student, area: Area, running?: string): Cell {
  if (!s.areas.includes(area)) return "off";
  if (running === `${s.id}:${area}`) return "work";
  const u = st.units.find(x => x.student_id === s.id && x.area === area);
  const n = st.counts.find(x => x.student_id === s.id && x.area === area)?.n ?? 0;
  if (u?.final_len) {
    const bad = (() => { try { return (JSON.parse(u.check_json || "[]") as { kind: string }[]).some(r => r.kind === "위반" || r.kind === "글자 수 초과"); } catch { return false; } })();
    return bad ? "warn" : "done";
  }
  if (u?.draft_len) return "draft";
  if (u?.verdict === "반려") return "warn";
  if (u?.stage) return "work";
  return n ? "file" : "none";
}

export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      setState(await api<AppState>("/api/state"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { state, error, reload };
}
