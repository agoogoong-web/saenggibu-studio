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
type Cand = { writer: string; total: number; bad: number; warn: number; cov: string; expected: number; ungrounded: number; rare: number; judge: { 특성: number; 매력: number } | null; memo: string };
type Meta = { chosen: "A" | "B"; judgeWhy: string; keywords: string[]; cands: Record<string, Cand>; swapped?: boolean };

const parse = <T,>(s: string, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const KIND_STYLE: Record<string, string> = { 위반: "bg-pen text-white", "글자 수 초과": "bg-pen text-white", "근거 없음": "bg-warn text-white", 주의: "bg-hl text-ink" };

export default function Unit() {
  const { studentId, area: rawArea } = useParams();
  const area = isArea(rawArea) ? rawArea : null;
  const sid = Number(studentId);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"verify" | "factcheck" | "card" | "drafts">("card");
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
    setRunErr(null);
    const r = await runPipeline(sid, area, from, setStage, force);
    setStage(null);
    if (!r.ok) setRunErr({ msg: r.error, stopped: r.stopped });
    await load();
    if (r.ok) setTab("drafts");
  };
  const put = async (body: Record<string, unknown>) => {
    const r = await api<{ unit: UnitRow }>(`/api/units/${sid}/${encodeURIComponent(area)}`, { method: "PUT", json: body });
    setData(d => (d ? { ...d, unit: r.unit } : d));
    return r.unit;
  };
  const saveFinal = async () => {
    const u = await put({ final_text: text.trim() });
    setCheckRows(parse<Finding[]>(u.check_json, []));
    setSaved("완성본으로 저장했어요");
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
        {unit.final_at && <p className="rounded bg-ok px-2.5 py-1 text-sm font-semibold text-white">완성본 저장됨</p>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-5">
          <Sources studentId={sid} area={area} sources={sources} onChange={load} disabled={busy} />

          <Panel title="초안 만들기">
            <ol className="space-y-1.5">
              {STAGES.map((s, i) => {
                const now = stage === s.id, done = !now && i <= doneIdx;
                return (
                  <li key={s.id} className="flex items-start gap-3 text-sm">
                    <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${now ? "animate-pulse bg-hl text-ink" : done ? "bg-ink text-white" : "bg-slate-200 text-ink-3"}`}>{i + 1}</span>
                    <span><b className={now ? "" : done ? "" : "text-ink-3"}>{s.label}</b> <span className="text-ink-3">{now ? "· 진행 중…" : s.help}</span></span>
                  </li>
                );
              })}
            </ol>
            {unit.verdict && <p className="mt-3 text-sm">사전 검증 판정: <b className={unit.verdict === "반려" ? "text-pen" : unit.verdict === "보류" ? "text-warn" : "text-ok"}>{unit.verdict}</b></p>}
            {runErr && (
              <div className="mt-3 rounded-md bg-pen/5 p-3 text-sm text-pen">
                {runErr.msg}
                {runErr.stopped && <div className="mt-2"><Button tone="danger" onClick={() => void run("factcheck", true)}>그래도 계속 만들기</Button></div>}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button tone="primary" disabled={busy || !sources.length} onClick={() => void run("verify")}>
                {busy ? "만드는 중… 화면을 닫지 마세요" : unit.draft ? "처음부터 다시 만들기" : "초안 만들기"}
              </Button>
              {unit.card_md && !busy && <Button onClick={() => void run("draft")}>카드로 초안만 다시 쓰기</Button>}
              {doneIdx >= 0 && doneIdx < 3 && !busy && <Button onClick={() => void run(STAGES[doneIdx + 1].id)}>멈춘 단계부터 이어서</Button>}
            </div>
            {!sources.length && <p className="mt-2 text-xs text-ink-3">먼저 위에 학생 자료를 올려 주세요.</p>}
            <p className="mt-3 text-xs leading-relaxed text-ink-3 [word-break:keep-all]">한 칸에 2~4분 걸려요. AI로 보내기 전에 이름·학번·연락처·학교 이름은 가려요.</p>
          </Panel>

          <NoteBox note={unit.note} onSave={async note => { await put({ note }); }} onRedraft={() => void run("card")} disabled={busy || !unit.verify_md} />
        </div>

        <div className="space-y-5">
          <Panel
            title="초안 고치기"
            action={meta && <span className="text-xs text-ink-2">{meta.cands[meta.chosen]?.writer} 안 {meta.swapped ? "(바꾼 안)" : "(뽑힌 안)"}</span>}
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
                <Button disabled={checking || !text} onClick={() => void fullCheck()}>{checking ? "점검 중…" : "점검하기"}</Button>
                <Button tone="primary" disabled={!text.trim()} onClick={() => void saveFinal()}>완성본 저장</Button>
              </div>
            </div>
            {saved && <p className="mt-2 text-sm font-semibold text-ok" role="status">{saved}</p>}
            {nBlank > 0 && (
              <p className="mt-3 text-sm text-ink-2 [word-break:keep-all]">
                빈칸: {(text.match(PLACEHOLDER) ?? []).map((b, i) => <mark key={i} className="mr-1 rounded bg-hl/70 px-1">{b}</mark>)}
              </p>
            )}
            <Findings rows={checkRows ?? live} title={checkRows ? "점검 결과" : "지금 글의 기계 점검"} />
            {unit.memo && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer font-semibold text-ink-2">작성 메모</summary>
                <div className="mt-2"><Markdown text={unit.memo} /></div>
              </details>
            )}
          </Panel>

          <Panel title="만든 과정 보기">
            <div className="mb-3 flex flex-wrap gap-1" role="tablist">
              {([["verify", "사전 검증", unit.verify_md], ["factcheck", "사실확인", unit.factcheck_md], ["card", "활동 카드", unit.card_md], ["drafts", "두 초안", unit.draft]] as const).map(([k, l, has]) => (
                <button key={k} role="tab" aria-selected={tab === k} disabled={!has} onClick={() => setTab(k)}
                  className={`rounded px-3 py-1.5 text-sm ${tab === k ? "bg-ink font-semibold text-white" : "text-ink-2 hover:bg-slate-100 disabled:text-slate-300"}`}>{l}</button>
              ))}
            </div>
            {tab === "verify" && (unit.verify_md ? <Markdown text={unit.verify_md} /> : <Empty />)}
            {tab === "factcheck" && (unit.factcheck_md ? <Markdown text={unit.factcheck_md} /> : <Empty />)}
            {tab === "card" && (unit.card_md ? <Markdown text={unit.card_md} /> : <Empty />)}
            {tab === "drafts" && (meta ? (
              <Drafts meta={meta} unit={unit} onPick={async () => { const u = await put({ swap: true }); setText(u.draft); setCheckRows(null); }} onLoad={t => { setText(t); setCheckRows(null); }} />
            ) : <Empty />)}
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

function Drafts({ meta, unit, onPick, onLoad }: { meta: Meta; unit: UnitRow; onPick: () => Promise<void>; onLoad: (t: string) => void }) {
  const other = meta.chosen === "A" ? "B" : "A";
  const rows = [meta.chosen, other].filter(k => meta.cands[k]);
  return (
    <div className="space-y-4">
      {meta.judgeWhy && <p className="text-sm text-ink-2 [word-break:keep-all]">면접위원 평가: {meta.judgeWhy}</p>}
      {meta.keywords.length > 0 && <p className="text-sm">키워드: {meta.keywords.map(k => <span key={k} className="mr-1 rounded bg-slate-100 px-1.5 py-0.5">{k}</span>)}</p>}
      {rows.map(k => {
        const c = meta.cands[k];
        const body = k === meta.chosen ? unit.draft : unit.draft_alt;
        return (
          <div key={k} className={`rounded-md border p-3 ${k === meta.chosen ? "border-ink" : "border-slate-200"}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold">{c.writer} 안 {k === meta.chosen && <span className="ml-1 rounded bg-ink px-1.5 py-0.5 text-xs text-white">지금 쓰는 안</span>}</p>
              <p className="text-xs tabular-nums text-ink-2">
                점수 {c.total} · 위반 {c.bad} · 주의 {c.warn} · 근거 없음 {c.ungrounded} · 키워드 {c.cov}
                {c.judge && ` · 특성 ${c.judge.특성} · 매력 ${c.judge.매력}`} · 희소성 {c.rare}
              </p>
            </div>
            <p className="text-[14px] leading-[1.8] [word-break:keep-all]">{body}</p>
            <div className="mt-2 flex gap-2">
              {k !== meta.chosen && body && <Button onClick={() => void onPick()}>이 안으로 바꾸기</Button>}
              {k === meta.chosen && <Button tone="quiet" onClick={() => onLoad(body)}>편집 칸에 다시 넣기</Button>}
            </div>
          </div>
        );
      })}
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
