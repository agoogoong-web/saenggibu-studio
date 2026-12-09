import { useCallback, useEffect, useState, type FormEvent } from "react";
import { NavLink, Outlet, ScrollRestoration } from "react-router";
import { content } from "./content";
import { api } from "./lib/api";
import { Button, ErrorLine, field, label } from "./ui";

const NAV = [
  { to: "/", label: "학생 목록" },
  { to: "/results", label: "결과 모아보기" },
  { to: "/traits", label: "학생 특성" },
  { to: "/setup", label: "명렬표·설정" },
];

export default function App() {
  const [auth, setAuth] = useState<{ setup: boolean; authed: boolean } | null>(null);
  const check = useCallback(() => api<{ setup: boolean; authed: boolean }>("/api/auth").then(setAuth, () => setAuth({ setup: false, authed: false })), []);
  useEffect(() => {
    void check();
    const out = () => setAuth(a => (a ? { ...a, authed: false } : a));
    window.addEventListener("sgb:signed-out", out);
    return () => window.removeEventListener("sgb:signed-out", out);
  }, [check]);

  if (!auth) return <div className="min-h-dvh bg-paper" />;
  if (!auth.authed) return <Gate setup={auth.setup} onDone={() => void check()} />;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-20 border-b border-slate-300 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 sm:px-5">
          <NavLink to="/" className="text-lg font-bold tracking-tight">{content.title}</NavLink>
          <nav className="-mx-1 flex flex-1 gap-1 overflow-x-auto text-sm">
            {NAV.map(n => (
              <NavLink key={n.to} to={n.to} end={n.to === "/"}
                className={({ isActive }) => `whitespace-nowrap rounded px-2.5 py-1.5 ${isActive ? "bg-ink text-white font-semibold" : "text-ink-2 hover:bg-slate-100"}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <button className="text-sm text-ink-3 hover:text-ink" onClick={() => void api("/api/auth/logout", { method: "POST" }).then(check)}>로그아웃</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-5 sm:py-8">
        <Outlet />
      </main>
      <ScrollRestoration />
    </div>
  );
}

function Gate({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (setup && pw !== pw2) return setErr("두 비밀번호가 달라요");
    setBusy(true);
    setErr("");
    try {
      await api(setup ? "/api/auth/setup" : "/api/auth/login", { json: { password: pw } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-dvh place-items-center bg-paper px-5 text-ink">
      <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-slate-300 bg-white p-6">
        <h1 className="text-xl font-bold tracking-tight">{content.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-2 [word-break:keep-all]">
          {setup ? "처음 오셨어요. 이 작업실을 잠글 비밀번호를 정해 주세요. 학생 자료가 들어가니 나만 아는 것으로 정하세요." : "비밀번호를 넣어 주세요."}
        </p>
        <div className="mt-5 space-y-3">
          <div>
            <label htmlFor="pw" className={label}>비밀번호</label>
            <input id="pw" type="password" autoComplete={setup ? "new-password" : "current-password"} className={field} value={pw} onChange={e => setPw(e.target.value)} required minLength={4} autoFocus />
          </div>
          {setup && (
            <div>
              <label htmlFor="pw2" className={label}>한 번 더</label>
              <input id="pw2" type="password" autoComplete="new-password" className={field} value={pw2} onChange={e => setPw2(e.target.value)} required minLength={4} />
            </div>
          )}
        </div>
        <ErrorLine>{err}</ErrorLine>
        <Button tone="primary" className="mt-5 w-full" disabled={busy}>{setup ? "비밀번호 정하고 시작" : "들어가기"}</Button>
      </form>
    </div>
  );
}
