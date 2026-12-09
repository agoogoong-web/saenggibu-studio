import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { AREAS, type Area, bare, blanks, commonPhrases, type Finding, LIMIT, sentences, sim } from "../lib/rules";
import { Button, ErrorLine, Panel } from "../ui";

type Row = { student_id: number; sid: string; name: string; area: Area; final_text: string; draft: string; check_json: string; stage: string };
type Filter = "all" | "todo" | "blank" | "warn";

export default function Results() {
  const [area, setArea] = useState<Area>("수학");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [dup, setDup] = useState(false);

  useEffect(() => {
    setRows(null);
    api<{ rows: Row[] }>(`/api/results?area=${encodeURIComponent(area)}`).then(r => setRows(r.rows), e => setErr((e as Error).message));
  }, [area]);

  const view = useMemo(() => (rows ?? []).map(r => {
    const text = r.final_text || r.draft;
    let warn = false;
    try { warn = (JSON.parse(r.check_json || "[]") as Finding[]).some(f => f.kind === "위반" || f.kind === "글자 수 초과" || f.kind === "근거 없음"); } catch { /* */ }
    return { ...r, text, done: !!r.final_text, blank: blanks(text) > 0, warn };
  }).filter(r => r.text && (filter === "all" || (filter === "todo" ? !r.done : filter === "blank" ? r.blank : r.warn))), [rows, filter]);

  const dups = useMemo(() => {
    if (!dup) return null;
    const done = view.filter(r => r.done);
    const pairs: { a: Row; b: Row; s1: string; s2: string; score: number }[] = [];
    for (let i = 0; i < done.length; i++)
      for (let j = i + 1; j < done.length; j++)
        for (const s1 of sentences(done[i].text))
          for (const s2 of sentences(done[j].text)) {
            const sc = sim(s1, s2);
            if (sc >= 0.55) pairs.push({ a: done[i], b: done[j], s1, s2, score: sc });
          }
    return { pairs: pairs.sort((x, y) => y.score - x.score).slice(0, 40), common: commonPhrases(done.map(r => r.text)).slice(0, 20) };
  }, [dup, view]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">결과 모아보기</h1>
        <a href={`/api/export.csv?area=${encodeURIComponent(area)}`} className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white">{area} 완성본 엑셀로 받기</a>
      </div>
      <div className="mb-3 flex flex-wrap gap-1">
        {AREAS.map(a => (
          <button key={a} onClick={() => setArea(a)} className={`rounded px-3 py-1.5 text-sm ${a === area ? "bg-ink font-semibold text-white" : "bg-white text-ink-2 ring-1 ring-slate-300"}`}>{a}</button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {([["all", "전체"], ["todo", "미완성"], ["blank", "빈칸 남음"], ["warn", "경고"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 ${filter === k ? "bg-ink text-white" : "bg-white text-ink-2 ring-1 ring-slate-300"}`}>{l}</button>
        ))}
        <Button className="ml-auto" onClick={() => setDup(d => !d)}>{dup ? "중복 검토 닫기" : "완성본끼리 비슷한 문장 찾기"}</Button>
      </div>
      <ErrorLine>{err}</ErrorLine>

      {dups && (
        <Panel title="비슷한 문장" className="mb-4">
          {dups.pairs.length === 0 && dups.common.length === 0 ? <p className="text-sm text-ok">학생끼리 겹치는 문장이 없어요.</p> : null}
          {dups.common.length > 0 && <p className="mb-3 text-sm [word-break:keep-all]">세 명 이상에게 나온 표현: {dups.common.map(c => <mark key={c} className="mr-1 rounded bg-hl/70 px-1">{c}</mark>)}<br /><span className="text-xs text-ink-3">다음에 만드는 초안은 이 표현을 피해서 써요.</span></p>}
          <ul className="space-y-2">
            {dups.pairs.map((p, i) => (
              <li key={i} className="rounded-md border border-slate-200 p-2 text-sm">
                <p className="text-xs text-ink-3">겹침 {Math.round(p.score * 100)}%</p>
                <p><Link className="font-semibold hover:underline" to={`/s/${p.a.student_id}/${encodeURIComponent(area)}`}>{p.a.name}</Link>: {p.s1}</p>
                <p><Link className="font-semibold hover:underline" to={`/s/${p.b.student_id}/${encodeURIComponent(area)}`}>{p.b.name}</Link>: {p.s2}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full min-w-[680px] border-collapse text-sm">
          <thead><tr className="border-b border-slate-300 text-left text-ink-2">
            <th className="px-3 py-2.5 font-medium">학번</th><th className="px-3 py-2.5 font-medium">이름</th><th className="px-3 py-2.5 font-medium">상태</th>
            <th className="px-3 py-2.5 font-medium">글자</th><th className="px-3 py-2.5 font-medium">내용</th>
          </tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={5} className="px-3 py-6 text-center text-ink-3">불러오는 중…</td></tr>}
            {rows && view.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-ink-3">{area} 영역에 보여 줄 기록이 없어요.</td></tr>}
            {view.map(r => (
              <tr key={r.student_id} className="border-b border-slate-200 align-top last:border-0">
                <td className="px-3 py-2.5 tabular-nums text-ink-2">{r.sid}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold"><Link className="hover:underline" to={`/s/${r.student_id}/${encodeURIComponent(area)}`}>{r.name}</Link></td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${r.done ? "bg-ok text-white" : "bg-hl"}`}>{r.done ? "완성" : "초안"}</span>
                  {r.blank && <span className="ml-1 rounded bg-hl/60 px-1.5 py-0.5 text-xs">빈칸</span>}
                  {r.warn && <span className="ml-1 rounded bg-pen px-1.5 py-0.5 text-xs text-white">경고</span>}
                </td>
                <td className={`px-3 py-2.5 tabular-nums ${bare(r.text).length > LIMIT[area] ? "font-bold text-pen" : ""}`}>{r.text.length}</td>
                <td className="px-3 py-2.5 leading-relaxed [word-break:keep-all]">{r.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
