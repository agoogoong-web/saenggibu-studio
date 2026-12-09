import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { runPipeline, STAGES } from "../lib/pipeline";
import { AREAS, type Area } from "../lib/rules";
import { cellOf, useAppState, type Cell } from "../lib/state";
import { Button, CellBadge, ErrorLine } from "../ui";

type Filter = "all" | "homeroom" | "club" | "sport";

export default function Home() {
  const { state, error, reload } = useAppState();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [running, setRunning] = useState<{ key: string; stage: string; done: number; total: number } | null>(null);
  const [runErr, setRunErr] = useState<string[]>([]);

  const list = useMemo(() => {
    if (!state) return [];
    return state.students.filter(s =>
      (filter === "all" || (filter === "homeroom" ? s.areas.includes("자율") : filter === "club" ? s.club : s.sport)) &&
      (!q || s.name.includes(q) || s.sid.includes(q)),
    );
  }, [state, filter, q]);

  if (error) return <ErrorLine>{error}</ErrorLine>;
  if (!state) return <p className="text-ink-3">불러오는 중…</p>;

  const cells = list.flatMap(s => AREAS.map(a => ({ s, a, c: cellOf(state, s, a) })));
  const count = (c: Cell) => cells.filter(x => x.c === c).length;
  const ready = cells.filter(x => x.c === "file");

  const runAll = async () => {
    setRunErr([]);
    const errs: string[] = [];
    for (let i = 0; i < ready.length; i++) {
      const { s, a } = ready[i];
      const r = await runPipeline(s.id, a as Area, "verify", stage => setRunning({ key: `${s.id}:${a}`, stage, done: i, total: ready.length }));
      if (!r.ok) errs.push(`${s.sid} ${s.name} ${a}: ${r.error}`);
      await reload();
    }
    setRunning(null);
    setRunErr(errs);
  };

  if (!state.students.length)
    return (
      <div className="max-w-xl">
        <h1 className="text-2xl font-bold tracking-tight">명렬표부터 넣어 주세요</h1>
        <p className="mt-3 leading-relaxed text-ink-2 [word-break:keep-all]">
          학번과 이름이 있는 엑셀·CSV를 올리거나 엑셀에서 복사해 붙여 넣으면 학생마다 수학·자율·진로·행특·통신문·동아리·스포츠 칸이 생겨요. 칸을 눌러 학생 보고서를 올리면 초안을 만들 수 있어요.
        </p>
        <Link to="/setup" className="mt-6 inline-flex rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white">명렬표 넣으러 가기</Link>
      </div>
    );

  const stageLabel = running ? STAGES.find(s => s.id === running.stage)?.label : "";

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-ink-2">{state.homeroom ? `담임 ${state.homeroom}반` : "담임 반 미설정"} · 학생 {list.length}명</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            완성 {count("done")}칸 · 초안 {count("draft")}칸 · 자료만 {count("file")}칸
          </h1>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button tone="primary" disabled={!ready.length || !!running} onClick={() => void runAll()}>
            {running ? `${running.done + 1}/${running.total} 만드는 중` : `자료 있는 ${ready.length}칸 초안 만들기`}
          </Button>
          {running && <p className="text-xs text-ink-2" aria-live="polite">{stageLabel} 단계 · 이 화면을 닫으면 멈춰요</p>}
        </div>
      </div>
      {runErr.length > 0 && (
        <div className="mb-4 rounded-md border border-pen/40 bg-white p-3 text-sm">
          <p className="font-semibold text-pen">{runErr.length}칸은 끝내지 못했어요. 칸을 눌러 확인해 주세요.</p>
          <ul className="mt-1 list-disc pl-5 text-ink-2">{runErr.map(e => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([["all", "전체"], ["homeroom", "담임 반"], ["club", "동아리"], ["sport", "스포츠"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-sm ${filter === k ? "bg-ink text-white" : "bg-white text-ink-2 ring-1 ring-slate-300"}`}>{l}</button>
        ))}
        <label className="sr-only" htmlFor="q">학생 찾기</label>
        <input id="q" value={q} onChange={e => setQ(e.target.value)} placeholder="이름·학번 찾기" className="ml-auto w-40 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm" />
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-left text-ink-2">
              <th className="sticky left-0 bg-white px-4 py-3 font-medium">학번</th>
              <th className="px-3 py-3 font-medium">이름</th>
              {AREAS.map(a => <th key={a} className="px-1 py-3 text-center font-medium">{a}</th>)}
            </tr>
          </thead>
          <tbody>
            {list.map(s => (
              <tr key={s.id} className="border-b border-slate-200 last:border-0">
                <td className="sticky left-0 bg-white px-4 py-2 tabular-nums text-ink-2">{s.sid}</td>
                <td className="whitespace-nowrap px-3 py-2 font-semibold">{s.name}</td>
                {AREAS.map(a => {
                  const c = cellOf(state, s, a, running?.key);
                  return (
                    <td key={a} className="px-1 py-1.5 text-center">
                      {c === "off" ? <CellBadge cell={c} /> : (
                        <button onClick={() => nav(`/s/${s.id}/${encodeURIComponent(a)}`)} className="rounded focus-visible:outline-2 focus-visible:outline-ink" aria-label={`${s.name} ${a}`}>
                          <CellBadge cell={c} className="w-20" />
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-3">칸을 누르면 자료를 올리고 초안을 보고 고칠 수 있어요. ‘·’는 그 학생이 받지 않는 영역이에요.</p>
    </div>
  );
}
