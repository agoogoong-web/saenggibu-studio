import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { AREAS, LIMIT, NAME } from "../lib/rules";
import { useAppState } from "../lib/state";
import { Button, ErrorLine, field, label, Panel } from "../ui";

type RosterRow = { sid: string; name: string; ban?: string; club?: number; sport?: number };
const yes = (v: unknown) => { const s = String(v ?? "").trim(); return s && !/^(x|X|0|아니오|-|n|N)$/.test(s) ? 1 : 0; };

/** 머리글 줄에 학번·이름이 있는 표를 학생 목록으로 */
function toRoster(table: unknown[][]): RosterRow[] {
  const hi = table.findIndex(r => r.some(c => String(c).includes("학번")) && r.some(c => String(c).includes("이름") || String(c).includes("성명")));
  if (hi < 0) throw new Error("첫 줄(머리글)에 '학번'과 '이름' 칸이 있어야 해요.");
  const head = table[hi].map(c => String(c ?? "").trim());
  const col = (...names: string[]) => head.findIndex(h => names.some(n => h.includes(n)));
  const [cs, cn, cb, cc, cp] = [col("학번"), col("이름", "성명"), col("반"), col("동아리"), col("스포츠")];
  return table.slice(hi + 1).map(r => ({
    sid: String(r[cs] ?? "").trim(), name: String(r[cn] ?? "").trim(),
    ...(cb >= 0 && cb !== cs ? { ban: String(r[cb] ?? "").trim() } : {}),
    ...(cc >= 0 ? { club: yes(r[cc]) } : {}),
    ...(cp >= 0 ? { sport: yes(r[cp]) } : {}),
  })).filter(r => r.sid && r.name);
}

async function readFile(f: File): Promise<unknown[][]> {
  const XLSX = await import("xlsx");
  const buf = await f.arrayBuffer();
  let wb;
  if (f.name.toLowerCase().endsWith(".csv")) {
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("\ufffd")) text = new TextDecoder("euc-kr").decode(buf);
    wb = XLSX.read(text, { type: "string" });
  } else wb = XLSX.read(buf);
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
}

export default function Setup() {
  const { state, error, reload } = useAppState();
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [paste, setPaste] = useState("");
  const [homeroom, setHomeroom] = useState("");
  const [one, setOne] = useState({ sid: "", name: "", club: false, sport: false, homeroom: false, math: true });
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (state) setHomeroom(state.homeroom); }, [state]);

  if (error) return <ErrorLine>{error}</ErrorLine>;
  if (!state) return <p className="text-ink-3">불러오는 중…</p>;

  const flash = (m: string) => { setMsg(m); setErr(""); setTimeout(() => setMsg(""), 3000); };
  const importRows = async (rows: RosterRow[]) => {
    if (!rows.length) throw new Error("학생을 찾지 못했어요. 학번·이름 칸을 확인해 주세요.");
    const r = await api<{ added: number; updated: number }>("/api/students/import", { json: { rows } });
    await reload();
    flash(`새 학생 ${r.added}명을 넣고 ${r.updated}명을 고쳤어요`);
  };
  const fail = (e: unknown) => setErr((e as Error).message);
  const bans = [...new Set(state.students.map(s => s.ban).filter(Boolean))].sort((a, b) => Number(a) - Number(b));

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight">명렬표·설정</h1>
      {msg && <p className="rounded-md bg-ok/10 px-3 py-2 text-sm font-semibold text-ok" role="status">{msg}</p>}
      <ErrorLine>{err}</ErrorLine>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="명렬표 넣기">
          <p className="text-sm leading-relaxed text-ink-2 [word-break:keep-all]">머리글에 <b>학번·이름</b>이 있으면 돼요. <b>반·동아리·스포츠</b> 칸이 있으면 같이 읽어요(동아리·스포츠는 칸이 비어 있지 않으면 참여로 봐요). 다시 넣으면 새 학생만 더해져요.</p>
          <input ref={file} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void readFile(f).then(toRoster).then(importRows).catch(fail).finally(() => { if (file.current) file.current.value = ""; }); }} />
          <Button tone="primary" className="mt-3" onClick={() => file.current?.click()}>엑셀·CSV 파일 올리기</Button>
          <label htmlFor="paste" className={`${label} mt-4`}>또는 엑셀에서 복사해 붙여 넣기</label>
          <textarea id="paste" rows={4} className={`${field} font-mono text-xs`} value={paste} onChange={e => setPaste(e.target.value)} placeholder={"학번\t이름\t동아리\n20301\t예시: 김민지\tO"} />
          <Button className="mt-2" disabled={!paste.trim()} onClick={() => void importRows(toRoster(paste.trim().split(/\r?\n/).map(l => l.split(/\t|,/)))).then(() => setPaste(""), fail)}>붙여 넣은 명렬표 넣기</Button>
        </Panel>

        <Panel title="담임 반">
          <p className="text-sm text-ink-2 [word-break:keep-all]">담임 반 학생에게는 자율·진로·행특·통신문 칸이 생겨요. 반은 학번 둘째·셋째 자리로 정해요(20301 → 3반).</p>
          <div className="mt-3 flex items-end gap-2">
            <div>
              <label htmlFor="hr" className={label}>반</label>
              <select id="hr" className={`${field} w-32`} value={homeroom} onChange={e => setHomeroom(e.target.value)}>
                <option value="">담임 아님</option>
                {bans.map(b => <option key={b} value={b}>{b}반</option>)}
              </select>
            </div>
            <Button onClick={() => void api("/api/settings", { method: "PUT", json: { homeroom } }).then(reload).then(() => flash("담임 반을 저장했어요"), fail)}>저장</Button>
          </div>
          <h4 className="mt-6 text-sm font-bold">학생 한 명 더하기</h4>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div><label htmlFor="osid" className={label}>학번</label><input id="osid" className={field} value={one.sid} onChange={e => setOne({ ...one, sid: e.target.value })} /></div>
            <div><label htmlFor="oname" className={label}>이름</label><input id="oname" className={field} value={one.name} onChange={e => setOne({ ...one, name: e.target.value })} /></div>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            {([["math", "수학"], ["homeroom", "담임 반 영역"], ["club", "동아리"], ["sport", "스포츠"]] as const).map(([k, l]) => (
              <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={one[k]} onChange={e => setOne({ ...one, [k]: e.target.checked })} />{l}</label>
            ))}
          </div>
          <Button className="mt-3" disabled={!one.sid || !one.name} onClick={() => void api("/api/students", { json: { ...one, math: one.math ? 1 : 0, club: one.club ? 1 : 0, sport: one.sport ? 1 : 0, homeroom: one.homeroom ? 1 : 0 } }).then(async () => { setOne({ sid: "", name: "", club: false, sport: false, homeroom: false, math: true }); await reload(); flash("학생을 더했어요"); }, fail)}>더하기</Button>
        </Panel>
      </div>

      <Panel title={`학생 ${state.students.length}명`}>
        {state.students.length === 0 ? <p className="text-sm text-ink-3">아직 학생이 없어요.</p> : (
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white"><tr className="border-b border-slate-200 text-left text-ink-2">
                <th className="py-2 pr-3 font-medium">학번</th><th className="py-2 pr-3 font-medium">이름</th>
                {["수학", "담임 반 영역", "동아리", "스포츠"].map(h => <th key={h} className="px-2 py-2 text-center font-medium">{h}</th>)}<th />
              </tr></thead>
              <tbody>
                {state.students.map(s => (
                  <tr key={s.id} className="border-b border-slate-100">
                    <td className="py-1.5 pr-3 tabular-nums">{s.sid}</td><td className="py-1.5 pr-3">{s.name}</td>
                    {(["math", "homeroom", "club", "sport"] as const).map(k => (
                      <td key={k} className="px-2 text-center">
                        <input type="checkbox" aria-label={`${s.name} ${k}`} checked={k === "homeroom" ? s.areas.includes("자율") : !!s[k]}
                          disabled={k === "homeroom" && !!state.homeroom && s.ban === state.homeroom}
                          onChange={e => void api(`/api/students/${s.id}`, { method: "PATCH", json: { [k]: e.target.checked ? 1 : 0 } }).then(reload, fail)} />
                      </td>
                    ))}
                    <td className="text-right"><button className="text-xs text-pen hover:underline" onClick={() => { if (confirm(`${s.name} 학생과 그 학생의 자료·초안을 모두 지울까요?`)) void api(`/api/students/${s.id}`, { method: "DELETE" }).then(reload, fail); }}>지우기</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <AreaNotes />
      <Password onDone={() => flash("비밀번호를 바꿨어요")} />
    </div>
  );
}

function AreaNotes() {
  const [notes, setNotes] = useState<Record<string, string> | null>(null);
  const [area, setArea] = useState<string>("수학");
  const [msg, setMsg] = useState("");
  useEffect(() => { void api<{ notes: Record<string, string> }>("/api/area-notes").then(r => setNotes(r.notes)); }, []);
  if (!notes) return null;
  return (
    <Panel title="영역별 작성 자료">
      <p className="text-sm leading-relaxed text-ink-2 [word-break:keep-all]">학교 방침, 꼭 넣을 표현, 좋은 예시 문장을 적어 두면 활동 카드와 초안을 쓸 때 기본 자료집과 함께 참고해요. 둘이 맞지 않으면 여기 적은 것을 따라요.</p>
      <div className="mt-3 flex flex-wrap gap-1">
        {AREAS.map(a => <button key={a} onClick={() => setArea(a)} className={`rounded px-3 py-1.5 text-sm ${a === area ? "bg-ink font-semibold text-white" : "bg-white text-ink-2 ring-1 ring-slate-300"}`}>{a}{notes[a] ? " •" : ""}</button>)}
      </div>
      <p className="mt-2 text-xs text-ink-3">{NAME[area as keyof typeof NAME]} · 최대 {LIMIT[area as keyof typeof LIMIT]}자</p>
      <label htmlFor="an" className="sr-only">{area} 작성 자료</label>
      <textarea id="an" rows={6} className={`${field} mt-2`} value={notes[area]} onChange={e => setNotes({ ...notes, [area]: e.target.value })} placeholder="예시: 우리 학교는 수행평가 주제를 '생활 속 함수'로 통일함. 모둠 활동 장면을 한 문장 넣음." />
      <div className="mt-2 flex items-center gap-2">
        <Button onClick={() => void api(`/api/area-notes/${encodeURIComponent(area)}`, { method: "PUT", json: { body: notes[area] } }).then(() => { setMsg("저장했어요"); setTimeout(() => setMsg(""), 2000); })}>{area} 자료 저장</Button>
        {msg && <span className="text-sm text-ok" role="status">{msg}</span>}
      </div>
    </Panel>
  );
}

function Password({ onDone }: { onDone: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [err, setErr] = useState("");
  return (
    <Panel title="비밀번호 바꾸기">
      <div className="grid max-w-md gap-2 sm:grid-cols-2">
        <div><label htmlFor="pc" className={label}>지금 비밀번호</label><input id="pc" type="password" autoComplete="current-password" className={field} value={cur} onChange={e => setCur(e.target.value)} /></div>
        <div><label htmlFor="pn" className={label}>새 비밀번호</label><input id="pn" type="password" autoComplete="new-password" className={field} value={next} onChange={e => setNext(e.target.value)} /></div>
      </div>
      <ErrorLine>{err}</ErrorLine>
      <Button className="mt-3" disabled={!cur || next.length < 4} onClick={() => void api("/api/auth/password", { json: { current: cur, next } }).then(() => { setCur(""); setNext(""); setErr(""); onDone(); }, e => setErr((e as Error).message))}>바꾸기</Button>
    </Panel>
  );
}
