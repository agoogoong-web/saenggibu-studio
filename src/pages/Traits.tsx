import { useState } from "react";
import { api } from "../lib/api";
import { type Student, useAppState } from "../lib/state";
import { ErrorLine, field } from "../ui";

export default function Traits() {
  const { state, error } = useAppState();
  const [q, setQ] = useState("");
  if (error) return <ErrorLine>{error}</ErrorLine>;
  if (!state) return <p className="text-ink-3">불러오는 중…</p>;
  const list = state.students.filter(s => !q || s.name.includes(q) || s.sid.includes(q));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">학생 특성</h1>
        <input aria-label="학생 찾기" value={q} onChange={e => setQ(e.target.value)} placeholder="이름·학번 찾기" className="w-40 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm" />
      </div>
      <p className="mb-5 max-w-2xl text-sm leading-relaxed text-ink-2 [word-break:keep-all]">
        선생님이 직접 본 것을 적어 두면 활동 카드에 사실로 들어가요. 키워드는 초안에 꼭 드러나게 써요. 칸에서 나가면 저장돼요.
      </p>
      {list.length === 0 && <p className="text-ink-3">학생이 없어요. 명렬표부터 넣어 주세요.</p>}
      <div className="space-y-3">{list.map(s => <Row key={s.id} s={s} />)}</div>
    </div>
  );
}

function Row({ s }: { s: Student }) {
  const [v, setV] = useState({ career: s.career, keywords: s.keywords, traits: s.traits });
  const [msg, setMsg] = useState("");
  const save = async (k: keyof typeof v) => {
    if (v[k] === s[k]) return;
    try {
      await api(`/api/students/${s.id}`, { method: "PATCH", json: { [k]: v[k] } });
      s[k] = v[k];
      setMsg("저장했어요");
    } catch (e) {
      setMsg((e as Error).message);
    }
    setTimeout(() => setMsg(""), 2000);
  };
  return (
    <div className="grid gap-3 rounded-lg border border-slate-300 bg-white p-4 md:grid-cols-[9rem_1fr_1fr_2fr]">
      <div>
        <p className="font-semibold">{s.name}</p>
        <p className="text-sm tabular-nums text-ink-3">{s.sid}</p>
        {msg && <p className="mt-1 text-xs text-ok" role="status">{msg}</p>}
      </div>
      <div>
        <label htmlFor={`c${s.id}`} className="mb-1 block text-xs font-semibold text-ink-2">진로 희망</label>
        <input id={`c${s.id}`} className={field} value={v.career} onChange={e => setV({ ...v, career: e.target.value })} onBlur={() => void save("career")} placeholder="예시: 데이터 분석가" />
      </div>
      <div>
        <label htmlFor={`k${s.id}`} className="mb-1 block text-xs font-semibold text-ink-2">키워드</label>
        <input id={`k${s.id}`} className={field} value={v.keywords} onChange={e => setV({ ...v, keywords: e.target.value })} onBlur={() => void save("keywords")} placeholder="예시: 단위 점검 · 끈기" />
      </div>
      <div>
        <label htmlFor={`t${s.id}`} className="mb-1 block text-xs font-semibold text-ink-2">특성·관찰</label>
        <textarea id={`t${s.id}`} rows={2} className={field} value={v.traits} onChange={e => setV({ ...v, traits: e.target.value })} onBlur={() => void save("traits")} placeholder="예시: 모르는 것을 그냥 넘기지 않고 쉬는 시간에 다시 물어봄" />
      </div>
    </div>
  );
}
