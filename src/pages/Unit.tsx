import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../lib/api";
import { ACCEPT, extractText } from "../lib/extract";
import { Markdown } from "../lib/md";
import { runPipeline, STAGES, type StageId } from "../lib/pipeline";
import { bare, blanks, bytes, type Finding, isArea, mechanical, PLACEHOLDER } from "../lib/rules";
import type { Student } from "../lib/state";
import { Button, ErrorLine, field, label, Panel } from "../ui";

type Source = { id: number; title: string; kind: string; body: string; created_at: string };
type UnitRow = {
  stage: string; verdict: string; verify_md: string; factcheck_md: string; card_md: string; draft: string; draft_alt: string;
  draft_meta: string; memo: string; note: string; check_json: string; final_text: string; final_at: string | null;
};
type Data = { student: Student; unit: UnitRow; sources: Source[]; limit: number; name: string };
type Meta = { keywords?: string[] };

const parse = <T,>(s: string, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const KIND_STYLE: Record<string, string> = { 위반: "bg-pen text-white", "글자 수 초과": "bg-pen text-white", "근거 없음": "bg-warn text-white", 중복: "bg-info text-white", 주의: "bg-hl text-ink" };

export default function Unit() {
  const { studentId, area: rawArea } = useParams();
  const area = isArea(rawArea) ? rawArea : null;
  const sid = Number(studentId);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"verify" | "card">("card");
  const [stage, setStage] = useState<StageId | null>(null);
  const [runErr, setRunErr] = useState<{ msg: string; stopped?: boolean } | null>(null);
  const [saved, setSaved] = useState("");
  const [checkRows, setCheckRows] = useState<Finding[] | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    if (!area) return;
    try {
      const d = await api<Data>(`/api/units/${sid}/${encodeURIComponent(area)}`);
      setData(d);
      setText(d.unit.final_text || d.unit.draft);
      setCheckRows(d.unit.check_json ? parse<Finding[]>(d.unit.check_json, []) : null);
      setTab(d.unit.card_md ? "card" : "verify");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sid, area]);
  useEffect(() => { void load(); }, [load]);

  const live = useMemo(() => (area ? mechanical(area, text) : []), [area, text]);
  if (!area) return <ErrorLine>없는 영역이에요.</ErrorLine>;
  if (error) return <ErrorLine>{error}</ErrorLine>;
  if (!data) return <p className="text-ink-3">불러오는 중…</p>;
  const { student, unit, sources, limit } = data;
  const meta = parse<Meta | null>(unit.draft_meta, null);

  const run = async (from: StageId, force = false) => {
    if (unit.final_at && STAGES.findIndex(s => s.id === from) <= STAGES.findIndex(s => s.id === "draft") && !confirm("확정한 글이 새 초안으로 바뀌어요. 계속할까요?")) return;
    setRunErr(null);
    const r = await runPipeline(sid, area, from, setStage, force);
    setStage(null);
    if (!r.ok) setRunErr({ msg: r.error, stopped: r.stopped });
    await load();
  };
  const put = async (body: Record<string, unknown>) => {
    const r = await api<{ unit: UnitRow }>(`/api/units/${sid}/${encodeURIComponent(area)}`, { method: "PUT", json: body });
    setData(d => (d ? { ...d, unit: r.unit } : d));
    return r.unit;
  };
  const saveFinal = async () => {
    const u = await put({ final_text: text.trim() });
    setCheckRows(parse<Finding[]>(u.check_json, []));
    setSaved("확정했어요. 결과 모아보기에서 전체 중복 검토와 완성본 받기를 할 수 있어요");
    setTimeout(() => setSaved(""), 2500);
  };
  const fullCheck = async () => {
    setChecking(true);
    try {
      const r = await api<{ rows: Finding[] }>(`/api/units/${sid}/${encodeURIComponent(area)}/check`, { json: { text } });
      setCheckRows(r.rows);
    } catch (e) {
      setRunErr({ msg: (e as Error).message });
    } finally {
      setChecking(false);
    }
  };

  const len = text.length, bareLen = bare(text).length, nBlank = blanks(text);
  const over = bareLen > limit;
  const busy = stage !== null;
  const doneIdx = STAGES.findIndex(s => s.id === unit.stage);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/" className="text-sm text-ink-2 hover:text-ink">← 학생 목록</Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">{student.name} <span className="text-ink-3">{student.sid}</span> · {area}</h1>
          <p className="text-sm text-ink-2">{data.name} · 최대 {limit}자</p>
        </div>
        {unit.final_at && <p className="rounded bg-ok px-2.5 py-1 text-sm font-semibold text-white">확정됨</p>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-5">
          <Sources studentId={sid} area={area} sources={sources} onChange={load} disabled={busy} />

          <Panel title="초안 만들기">
            <ol className="space-y-1.5">
              {[
                { id: "text", label: "글자 변환", help: "올린 파일을 글자로 바꿔요", done: sources.length > 0, now: false },
                ...STAGES.map((s, i) => ({ id: s.id, label: s.label, help: s.help, now: stage === s.id, done: stage !== s.id && i <= doneIdx })),
                { id: "final", label: "선생님 확인·확정", help: "고쳐 쓰고 ‘확정’을 눌러요", done: !!unit.final_at, now: false },
              ].map((s, i) => (
                <li key={s.id} className="flex items-start gap-3 text-sm">
                  <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${s.now ? "animate-pulse bg-hl text-ink" : s.done ? "bg-ink text-white" : "bg-slate-200 text-ink-3"}`}>{i + 1}</span>
                  <span><b className={s.now || s.done ? "" : "text-ink-3"}>{s.label}</b> <span className="text-ink-3">{s.now ? "· 진행 중…" : s.help}</span></span>
                </li>
              ))}
            </ol>
            {unit.verdict && <p className="mt-3 text-sm">사전 검증 판정: <b className={unit.verdict === "반려" ? "text-pen" : unit.verdict === "보류" ? "text-warn" : "text-ok"}>{unit.verdict}</b></p>}
            {runErr && (
              <div className="mt-3 rounded-md bg-pen/5 p-3 text-sm text-pen">
                {runErr.msg}
                {runErr.stopped && <div className="mt-2"><Button tone="danger" onClick={() => void run("card", true)}>그래도 계속 만들기</Button></div>}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button tone="primary" disabled={busy || !sources.length} onClick={() => void run("verify")}>
                {busy ? "만드는 중… 화면을 닫지 마세요" : unit.draft ? "처음부터 다시 만들기" : "초안 만들기"}
              </Button>
              {unit.card_md && !busy && <Button onClick={() => void run("draft")}>카드로 초안만 다시 쓰기</Button>}
              {doneIdx >= 0 && doneIdx < STAGES.length - 1 && !busy && <Button onClick={() => void run(STAGES[doneIdx + 1].id)}>멈춘 단계부터 이어서</Button>}
            </div>
            {!sources.length && <p className="mt-2 text-xs text-ink-3">먼저 위에 학생 자료를 올려 주세요.</p>}
            <p className="mt-3 text-xs leading-relaxed text-ink-3 [word-break:keep-all]">한 칸에 1~2분 걸려요. 작성과 검사는 모두 Claude가 해요. AI로 보내기 전에 이름·학번·연락처·학교 이름은 가려요.</p>
          </Panel>

          <NoteBox note={unit.note} onSave={async note => { await put({ note }); }} onRedraft={() => void run("card")} disabled={busy || !unit.verify_md} />
        </div>

        <div className="space-y-5">
          <Panel
            title="초안 고치기"
            action={!!meta?.keywords?.length && <span className="text-xs text-ink-2">키워드: {meta.keywords.join(" · ")}</span>}
          >
            {!text && !unit.draft ? (
              <p className="py-8 text-center text-sm text-ink-3">초안을 만들면 여기에 나와요. 직접 써도 돼요.</p>
            ) : null}
            <label htmlFor="body" className="sr-only">초안</label>
            <textarea id="body" value={text} onChange={e => setText(e.target.value)} rows={12}
              className={`${field} text-[15px] leading-[1.85] [word-break:keep-all] ${over ? "border-pen" : ""}`} placeholder="초안이 여기에 들어와요" />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className={over ? "font-bold text-pen" : "text-ink-2"} aria-live="polite">
                {len}자{nBlank ? ` (빈칸 빼면 ${bareLen}자)` : ""} / {limit}자 · {bytes(text)}바이트
                {nBlank > 0 && <span className="ml-2 rounded bg-hl px-1.5 py-0.5 text-xs font-semibold text-ink">채울 빈칸 {nBlank}개</span>}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button tone="quiet" onClick={() => void navigator.clipboard.writeText(text)}>복사</Button>
                <Button disabled={checking || !text} onClick={() => void fullCheck()}>{checking ? "검사 중…" : "고친 글 다시 검사"}</Button>
                <Button tone="primary" disabled={!text.trim()} onClick={() => void saveFinal()}>확인하고 확정</Button>
              </div>
            </div>
            {saved && <p className="mt-2 text-sm font-semibold text-ok" role="status">{saved}</p>}
            {nBlank > 0 && (
              <p className="mt-3 text-sm text-ink-2 [word-break:keep-all]">
                빈칸: {(text.match(PLACEHOLDER) ?? []).map((b, i) => <mark key={i} className="mr-1 rounded bg-hl/70 px-1">{b}</mark>)}
              </p>
            )}
            <Findings rows={checkRows ?? live} title={checkRows ? "검증관·문체·중복 검사 결과" : "지금 글의 문체 검사"} />
            {unit.memo && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-semibold text-ink-2">작성 메모</summary>
                <div className="mt-2"><Markdown text={unit.memo} /></div>
              </details>
            )}
          </Panel>

          <Panel title="만든 과정 보기">
            <div className="mb-3 flex flex-wrap gap-1" role="tablist">
              {([["verify", "사전 검증", unit.verify_md], ["card", "정리(활동 카드)", unit.card_md]] as const).map(([k, l, has]) => (
                <button key={k} role="tab" aria-selected={tab === k} disabled={!has} onClick={() => setTab(k)}
                  className={`rounded px-3 py-1.5 text-sm ${tab === k ? "bg-ink font-semibold text-white" : "text-ink-2 hover:bg-slate-100 disabled:text-slate-300"}`}>{l}</button>
              ))}
            </div>
            {tab === "verify" && (unit.verify_md ? <Markdown text={unit.verify_md} /> : <Empty />)}
            {tab === "card" && (unit.card_md ? <Markdown text={unit.card_md} /> : <Empty />)}
          </Panel>
        </div>
      </div>
    </div>
  );
}

const Empty = () => <p className="py-6 text-center text-sm text-ink-3">아직 없어요.</p>;

function Findings({ rows, title }: { rows: Finding[]; title: string }) {
  return (
    <div className="mt-4">
      <h4 className="text-sm font-bold">{title} {rows.length ? <span className="font-normal text-ink-2">{rows.length}건</span> : null}</h4>
      {rows.length === 0 ? <p className="mt-1 text-sm text-ok">걸리는 곳이 없어요.</p> : (
        <ul className="mt-2 space-y-1.5">
          {rows.map((r, i) => (
            <li key={i} className="flex gap-2 text-sm">
              <span className={`h-fit shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${KIND_STYLE[r.kind] ?? "bg-slate-200"}`}>{r.kind}</span>
              <span className="[word-break:keep-all]"><b>{r.problem}</b>{r.where !== "(전체)" && <span className="text-ink-2"> — {r.where}</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NoteBox({ note, onSave, onRedraft, disabled }: { note: string; onSave: (n: string) => Promise<void>; onRedraft: () => void; disabled: boolean }) {
  const [v, setV] = useState(note);
  const [msg, setMsg] = useState("");
  useEffect(() => setV(note), [note]);
  return (
    <Panel title="이 영역 관찰 메모">
      <label htmlFor="note" className="sr-only">관찰 메모</label>
      <textarea id="note" rows={4} value={v} onChange={e => setV(e.target.value)} className={field}
        placeholder="예시: 발표 때 친구 질문에 자기 풀이의 한계를 먼저 말함. 모둠에서 자료 정리를 맡음." />
      <p className="mt-1 text-xs text-ink-3 [word-break:keep-all]">선생님이 직접 본 것은 사실로 넣어요. 저장한 뒤 ‘다시 쓰기’를 누르면 활동 카드부터 새로 만들어요.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button onClick={() => void onSave(v).then(() => { setMsg("저장했어요"); setTimeout(() => setMsg(""), 2000); })}>메모 저장</Button>
        <Button disabled={disabled} onClick={() => void onSave(v).then(onRedraft)}>이 메모로 초안 다시 쓰기</Button>
        {msg && <span className="text-sm text-ok" role="status">{msg}</span>}
      </div>
    </Panel>
  );
}

function Sources({ studentId, area, sources, onChange, disabled }: { studentId: number; area: string; sources: Source[]; onChange: () => Promise<void>; disabled: boolean }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const add = async (t: string, b: string, kind: string) => api("/api/sources", { json: { student_id: studentId, area, title: t, kind, body: b } });
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr("");
    for (const f of [...files]) {
      setBusy(`${f.name} 읽는 중…`);
      try {
        const { text, kind } = await extractText(f);
        await add(f.name, text, kind);
      } catch (e) {
        setErr(`${f.name}: ${(e as Error).message}`);
      }
    }
    setBusy("");
    if (input.current) input.current.value = "";
    await onChange();
  };

  return (
    <Panel title={`학생 자료 ${sources.length ? `${sources.length}개` : ""}`}
      action={<div className="flex gap-2">
        <Button disabled={disabled || !!busy} onClick={() => input.current?.click()}>파일 올리기</Button>
        <Button tone="quiet" disabled={disabled} onClick={() => setWriting(w => !w)}>직접 쓰기</Button>
      </div>}>
      <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={e => void upload(e.target.files)} />
      {sources.length === 0 && !writing && (
        <button disabled={disabled} onClick={() => input.current?.click()}
          className="w-full rounded-md border-2 border-dashed border-slate-300 px-4 py-6 text-center text-sm text-ink-2 hover:border-ink"
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void upload(e.dataTransfer.files); }}>
          보고서·질문 답변·활동지를 여기에 끌어 놓거나 눌러서 올려요<br /><span className="text-xs text-ink-3">PDF, 한글(hwpx), 워드, 사진, 텍스트</span>
        </button>
      )}
      <ul className="space-y-1.5">
        {sources.map(s => (
          <li key={s.id} className="rounded-md border border-slate-200">
            <div className="flex items-center gap-2 px-3 py-2 text-sm">
              <button className="flex-1 truncate text-left font-medium hover:underline" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>{s.title}</button>
              <span className="text-xs text-ink-3">{s.kind} · {s.body.length.toLocaleString()}자</span>
              <button className="text-xs text-pen hover:underline disabled:opacity-40" disabled={disabled}
                onClick={() => { if (confirm(`'${s.title}'을(를) 지울까요?`)) void api(`/api/sources/${s.id}`, { method: "DELETE" }).then(onChange); }}>지우기</button>
            </div>
            {open === s.id && <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-slate-200 bg-paper px-3 py-2 font-sans text-[13px] leading-relaxed">{s.body}</pre>}
          </li>
        ))}
      </ul>
      {busy && <p className="mt-2 text-sm text-ink-2" aria-live="polite">{busy}</p>}
      <ErrorLine>{err}</ErrorLine>
      {writing && (
        <div className="mt-3 space-y-2">
          <div><label htmlFor="st" className={label}>제목</label><input id="st" className={field} value={title} onChange={e => setTitle(e.target.value)} placeholder="예시: 질문 답변, 탐구 보고서 요약" /></div>
          <div><label htmlFor="sb" className={label}>내용</label><textarea id="sb" rows={6} className={field} value={body} onChange={e => setBody(e.target.value)} placeholder="학생이 쓴 글을 붙여 넣어요" /></div>
          <Button tone="primary" disabled={body.trim().length < 5} onClick={() => void add(title || "직접 쓴 자료", body, "text").then(async () => { setBody(""); setTitle(""); setWriting(false); await onChange(); }, e => setErr((e as Error).message))}>자료로 넣기</Button>
        </div>
      )}
    </Panel>
  );
}
