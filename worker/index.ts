// /api 는 여기서, 나머지 화면은 정적 파일(ASSETS)이 처리한다.
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { type Area, AREAS, areasFor, commonPhrases, isArea, LIMIT, mechanical, NAME } from "../src/lib/rules";
import {
  AiError, cardFacts, factLines, cardPrompt, chat, draftPrompt, factcheck, fullCheck, grounding, judgePrompt, keywords, mask, MODELS,
  ocr, parseJudge, rarity, score, splitDraft, unfence, verdictOf, verifyPrompt, WRITER_LABEL, type Env,
} from "./ai";
import { type Bindings as Base, bad, checkSecret, clean, csv, describeError, hashSecret, rateLimited } from "./lib";

type Bindings = Base & Env;
type C = Context<{ Bindings: Bindings }>;
const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

app.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
});

app.get("/health", c => c.json({ ok: true }));

// --- 설정 값 ---------------------------------------------------------------------------------
async function getSetting<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  const r = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  if (!r) return fallback;
  try { return JSON.parse(r.value) as T; } catch { return fallback; }
}
const putSetting = (db: D1Database, key: string, value: unknown) =>
  db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(key, JSON.stringify(value)).run();

// --- 로그인: 처음 연 사람이 비밀번호를 정한다 ------------------------------------------------------
const COOKIE = "sgb_session";
const WEEK = 7 * 864e5;
async function signedIn(c: C) {
  const t = getCookie(c, COOKIE);
  if (!t) return false;
  const r = await c.env.DB.prepare("SELECT expires_at FROM sessions WHERE token = ?").bind(t).first<{ expires_at: number }>();
  return !!r && r.expires_at > Date.now();
}
async function startSession(c: C) {
  const token = crypto.randomUUID() + crypto.randomUUID();
  await c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()).run();
  await c.env.DB.prepare("INSERT INTO sessions (token, expires_at) VALUES (?, ?)").bind(token, Date.now() + WEEK).run();
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Lax", path: "/", maxAge: WEEK / 1000, secure: new URL(c.req.url).protocol === "https:" });
}

app.get("/auth", async c => {
  const hash = await getSetting(c.env.DB, "password", "");
  return c.json({ setup: !hash, authed: hash ? await signedIn(c) : false });
});
app.post("/auth/setup", async c => {
  const b = await c.req.json().catch(() => ({})) as { password?: unknown };
  const pw = clean(b.password, 100);
  if (await getSetting(c.env.DB, "password", "")) return bad(c, "이미 비밀번호가 정해져 있어요", 409);
  if (pw.length < 4) return bad(c, "비밀번호는 4글자 이상으로 정해 주세요");
  await putSetting(c.env.DB, "password", await hashSecret(pw));
  await startSession(c);
  return c.json({ ok: true });
});
app.post("/auth/login", async c => {
  const b = await c.req.json().catch(() => ({})) as { password?: unknown };
  const hash = await getSetting(c.env.DB, "password", "");
  if (!hash) return bad(c, "먼저 비밀번호를 정해 주세요", 409);
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (await rateLimited(c, `login:${ip}`, 5, 600)) return bad(c, "여러 번 틀렸어요. 10분 뒤 다시 시도해 주세요", 429);
  if (!(await checkSecret(hash, clean(b.password, 100)))) return bad(c, "비밀번호가 맞지 않아요", 403);
  await startSession(c);
  return c.json({ ok: true });
});
app.post("/auth/logout", async c => {
  const t = getCookie(c, COOKIE);
  if (t) await c.env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(t).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

app.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/auth") || c.req.path === "/api/health") return next();
  if (!(await signedIn(c))) return c.json({ error: "다시 로그인해 주세요" }, 401);
  return next();
});

app.post("/auth/password", async c => {
  const b = await c.req.json().catch(() => ({})) as { current?: unknown; next?: unknown };
  const hash = await getSetting(c.env.DB, "password", "");
  if (!(await checkSecret(hash, clean(b.current, 100)))) return bad(c, "지금 비밀번호가 맞지 않아요", 403);
  const pw = clean(b.next, 100);
  if (pw.length < 4) return bad(c, "새 비밀번호는 4글자 이상으로 정해 주세요");
  await putSetting(c.env.DB, "password", await hashSecret(pw));
  await c.env.DB.prepare("DELETE FROM sessions").run();
  await startSession(c);
  return c.json({ ok: true });
});

// --- 학생·전체 현황 -----------------------------------------------------------------------------
type Student = { id: number; sid: string; name: string; ban: string; math: number; club: number; sport: number; homeroom: number; career: string; traits: string; keywords: string };
type Unit = {
  id: number; student_id: number; area: Area; stage: string; verdict: string; verify_md: string; factcheck_md: string; card_md: string;
  draft: string; draft_alt: string; draft_meta: string; memo: string; note: string; check_json: string; final_text: string; final_at: string | null; updated_at: string;
};
const banOf = (sid: string) => (sid.length >= 5 ? String(Number(sid.slice(1, 3))) : "");

app.get("/state", async c => {
  const db = c.env.DB;
  const [{ results: students }, { results: units }, { results: counts }] = await Promise.all([
    db.prepare("SELECT * FROM students ORDER BY sid").all<Student>(),
    db.prepare("SELECT student_id, area, stage, verdict, length(draft) AS draft_len, length(final_text) AS final_len, check_json, final_at, updated_at, length(note) AS note_len FROM units").all(),
    db.prepare("SELECT student_id, area, COUNT(*) AS n FROM sources GROUP BY student_id, area").all(),
  ]);
  const homeroom = await getSetting(db, "homeroom", "");
  return c.json({
    homeroom,
    clubName: await getSetting(db, "clubName", ""),
    students: students.map(s => ({ ...s, areas: areasFor(s, homeroom) })),
    units,
    counts,
    limits: LIMIT,
  });
});

app.put("/settings", async c => {
  const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  if ("homeroom" in b) await putSetting(c.env.DB, "homeroom", clean(b.homeroom, 10));
  if ("clubName" in b) await putSetting(c.env.DB, "clubName", clean(b.clubName, 40));
  return c.json({ ok: true });
});

const flag = (v: unknown, d = 0) => (v === undefined || v === null || v === "" ? d : v === true || v === 1 || v === "1" || v === "O" || v === "o" || v === "○" || v === "예" ? 1 : 0);

app.post("/students/import", async c => {
  const b = await c.req.json().catch(() => ({})) as { rows?: Record<string, unknown>[] };
  const rows = (b.rows ?? []).slice(0, 1000);
  let added = 0, updated = 0;
  for (const r of rows) {
    const sid = clean(String(r.sid ?? ""), 20).replace(/\s/g, ""), name = clean(String(r.name ?? ""), 40);
    if (!sid || !name) continue;
    const ban = clean(String(r.ban ?? ""), 10) || banOf(sid);
    const old = await c.env.DB.prepare("SELECT id FROM students WHERE sid = ?").bind(sid).first<{ id: number }>();
    if (old) {
      await c.env.DB.prepare("UPDATE students SET name = ?, ban = ?, club = CASE WHEN ? < 0 THEN club ELSE ? END, sport = CASE WHEN ? < 0 THEN sport ELSE ? END WHERE id = ?")
        .bind(name, ban, r.club === undefined ? -1 : flag(r.club), flag(r.club), r.sport === undefined ? -1 : flag(r.sport), flag(r.sport), old.id).run();
      updated++;
    } else {
      await c.env.DB.prepare("INSERT INTO students (sid, name, ban, club, sport, math) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(sid, name, ban, flag(r.club), flag(r.sport), flag(r.math, 1)).run();
      added++;
    }
  }
  return c.json({ added, updated });
});

app.post("/students", async c => {
  const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const sid = clean(b.sid, 20).replace(/\s/g, ""), name = clean(b.name, 40);
  if (!sid || !name) return bad(c, "학번과 이름을 적어 주세요");
  if (await c.env.DB.prepare("SELECT 1 FROM students WHERE sid = ?").bind(sid).first()) return bad(c, "같은 학번이 이미 있어요", 409);
  await c.env.DB.prepare("INSERT INTO students (sid, name, ban, math, club, sport, homeroom) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(sid, name, clean(b.ban, 10) || banOf(sid), flag(b.math, 1), flag(b.club), flag(b.sport), flag(b.homeroom)).run();
  return c.json({ ok: true }, 201);
});

app.patch("/students/:id", async c => {
  const id = Number(c.req.param("id"));
  const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const sets: string[] = [], vals: unknown[] = [];
  for (const k of ["math", "club", "sport", "homeroom"]) if (k in b) { sets.push(`${k} = ?`); vals.push(flag(b[k])); }
  for (const [k, max] of [["name", 40], ["ban", 10], ["career", 2000], ["traits", 2000], ["keywords", 300]] as const)
    if (k in b) { sets.push(`${k} = ?`); vals.push(clean(b[k], max)); }
  if (!sets.length) return bad(c, "바꿀 내용이 없어요");
  await c.env.DB.prepare(`UPDATE students SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id).run();
  return c.json({ ok: true });
});

app.delete("/students/:id", async c => {
  const id = Number(c.req.param("id"));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sources WHERE student_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM units WHERE student_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM students WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

// --- 자료 ------------------------------------------------------------------------------------
app.post("/sources", async c => {
  const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const studentId = Number(b.student_id), area = b.area;
  if (!isArea(area)) return bad(c, "영역을 골라 주세요");
  const body = clean(b.body, 60000);
  if (body.length < 5) return bad(c, "글자를 읽지 못했어요. 내용을 직접 붙여 넣어 주세요");
  await c.env.DB.prepare("INSERT INTO sources (student_id, area, title, kind, body) VALUES (?, ?, ?, ?, ?)")
    .bind(studentId, area, clean(b.title, 120) || "제출 자료", clean(b.kind, 20) || "text", body).run();
  return c.json({ ok: true }, 201);
});
app.delete("/sources/:id", async c => {
  await c.env.DB.prepare("DELETE FROM sources WHERE id = ?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});
app.post("/ocr", async c => {
  const b = await c.req.json().catch(() => ({})) as { image?: unknown };
  const img = typeof b.image === "string" ? b.image : "";
  if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(img) || img.length > 8_000_000) return bad(c, "사진은 6MB 이하 JPG·PNG로 올려 주세요");
  return c.json({ text: await ocr(c.env, img) });
});

// --- 영역 작업 하나 ------------------------------------------------------------------------------
async function loadUnit(c: C, studentId: number, area: Area) {
  await c.env.DB.prepare("INSERT OR IGNORE INTO units (student_id, area) VALUES (?, ?)").bind(studentId, area).run();
  return (await c.env.DB.prepare("SELECT * FROM units WHERE student_id = ? AND area = ?").bind(studentId, area).first<Unit>())!;
}
async function saveUnit(c: C, id: number, fields: Partial<Unit>) {
  const keys = Object.keys(fields);
  await c.env.DB.prepare(`UPDATE units SET ${keys.map(k => `${k} = ?`).join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`)
    .bind(...keys.map(k => (fields as Record<string, unknown>)[k]), id).run();
}
const unitParams = (c: C) => {
  const studentId = Number(c.req.param("sid")), area = c.req.param("area");
  return isArea(area) && studentId > 0 ? { studentId, area } : null;
};

app.get("/units/:sid/:area", async c => {
  const p = unitParams(c);
  if (!p) return bad(c, "없는 영역이에요", 404);
  const student = await c.env.DB.prepare("SELECT * FROM students WHERE id = ?").bind(p.studentId).first<Student>();
  if (!student) return bad(c, "없는 학생이에요", 404);
  const unit = await loadUnit(c, p.studentId, p.area);
  const { results: sources } = await c.env.DB.prepare("SELECT id, title, kind, body, created_at FROM sources WHERE student_id = ? AND area = ? ORDER BY id").bind(p.studentId, p.area).all();
  return c.json({ student, unit, sources, limit: LIMIT[p.area], name: NAME[p.area] });
});

const STAGES = ["verify", "factcheck", "card", "draft", "check"] as const;
type Stage = (typeof STAGES)[number];

async function runStage(c: C, stage: Stage, student: Student, unit: Unit, force: boolean) {
  const env = c.env, area = unit.area;
  const { results: roster } = await c.env.DB.prepare("SELECT name, sid FROM students").all<{ name: string; sid: string }>();
  const m = (t: string) => mask(t, student, roster);
  const areaNote = (await c.env.DB.prepare("SELECT body FROM area_notes WHERE area = ?").bind(area).first<{ body: string }>())?.body ?? "";

  if (stage === "verify") {
    const { results } = await c.env.DB.prepare("SELECT title, body FROM sources WHERE student_id = ? AND area = ? ORDER BY id").bind(student.id, area).all<{ title: string; body: string }>();
    if (!results.length) throw new AiError("먼저 학생 자료를 올려 주세요.");
    const report = m(results.map(r => `### ${r.title}\n${r.body}`).join("\n\n"));
    const md = unfence(await chat(env, MODELS.verify, [{ role: "user", content: verifyPrompt(area, report) }], 6000));
    const verdict = verdictOf(md);
    await saveUnit(c, unit.id, { verify_md: m(md), verdict, stage: "verify" });
    return { stop: verdict === "반려" && !force };
  }
  if (stage === "factcheck") {
    const md = await factcheck(env, area, unit.verify_md);
    await saveUnit(c, unit.id, { factcheck_md: m(md), stage: "factcheck" });
    return { stop: false };
  }
  if (stage === "card") {
    const { results } = await c.env.DB.prepare("SELECT title, body FROM sources WHERE student_id = ? AND area = ? ORDER BY id").bind(student.id, area).all<{ title: string; body: string }>();
    const teacher = [
      student.career && `- 진로 희망: ${student.career}`,
      student.keywords && `- [선생님이 정한 키워드]: ${student.keywords}`,
      student.traits && `- 특성: ${student.traits}`,
      unit.note && `- 이 영역 관찰: ${unit.note}`,
    ].filter(Boolean).join("\n");
    const md = unfence(await chat(env, MODELS.card, [{ role: "user", content: cardPrompt(area, {
      verify: unit.verify_md, fact: unit.factcheck_md, report: m(results.map(r => `### ${r.title}\n${r.body}`).join("\n\n")), teacher: m(teacher), areaNote,
    }) }], 8000));
    await saveUnit(c, unit.id, { card_md: m(md), stage: "card" });
    return { stop: false };
  }
  if (stage === "draft") {
    if (!unit.card_md) throw new AiError("활동 카드가 아직 없어요.");
    if (factLines(unit.card_md) < 2) throw new AiError("활동 카드에 확인된 사실이 거의 없어 초안을 쓰지 않았어요. ‘만든 과정 보기’의 활동 카드 4장을 보고, 관찰 메모를 적거나 자료를 더 올린 뒤 다시 만들어 주세요.");
    const { results: others } = await c.env.DB.prepare("SELECT CASE WHEN final_text <> '' THEN final_text ELSE draft END AS t FROM units WHERE area = ? AND student_id <> ? AND (final_text <> '' OR draft <> '')").bind(area, student.id).all<{ t: string }>();
    const otherTexts = others.map(o => o.t);
    const avoid = commonPhrases(otherTexts);
    const prompt = draftPrompt(area, unit.card_md, areaNote, avoid);
    const kws = keywords(unit.card_md);
    const facts = cardFacts(unit.card_md);
    const write = async (model: string) => {
      try {
        const d = splitDraft(await chat(env, model, [{ role: "user", content: prompt }], 5000));
        if (!d.body) return null;
        const body = m(d.body);
        const ung = await grounding(env, facts, body).catch(() => []);
        return { ...d, body, ungrounded: ung.length, score: score(area, body, ung.length, kws), rare: rarity(body, otherTexts) };
      } catch (e) {
        console.error(`[draft] ${model} ${describeError(e)}`);
        return null;
      }
    };
    const [A, B] = await Promise.all([write(MODELS.writerA), write(MODELS.writerB)]);
    if (!A && !B) throw new AiError("초안을 받지 못했어요. 다시 시도해 주세요.");
    let judge: { A?: { 특성: number; 매력: number }; B?: { 특성: number; 매력: number }; why: string } = { why: "" };
    if (A && B) {
      const flip = Math.random() < 0.5; // 순서 치우침을 막으려고 무작위로 A/B 자리를 바꾼다
      const [first, second] = flip ? [B, A] : [A, B];
      const j = parseJudge(await chat(env, MODELS.judge, [{ role: "user", content: judgePrompt(area, kws, first.body, second.body) }], 2000).catch(() => ""));
      if (j) {
        const name = (s: string) => s.replace(/(^|[^A-Za-z])([AB])(?![A-Za-z])\s?안?/g, (_m, pre: string, k: "A" | "B") => `${pre}${WRITER_LABEL[(k === "A") !== flip ? "A" : "B"]} 안`);
        judge = flip ? { A: j.B, B: j.A, why: name(j.이유 ?? "") } : { A: j.A, B: j.B, why: name(j.이유 ?? "") };
      }
    }
    const total = (d: NonNullable<typeof A>, k: "A" | "B") => d.score.total + (judge[k] ? 4 * (Number(judge[k]!.특성) + Number(judge[k]!.매력)) : 0) + d.rare;
    const cand = [A && { key: "A" as const, d: A, total: total(A, "A") }, B && { key: "B" as const, d: B, total: total(B, "B") }].filter(Boolean) as { key: "A" | "B"; d: NonNullable<typeof A>; total: number }[];
    cand.sort((x, y) => y.total - x.total);
    const [best, alt] = cand;
    const meta = {
      chosen: best.key, judgeWhy: judge.why, keywords: kws,
      cands: Object.fromEntries(cand.map(x => [x.key, { writer: WRITER_LABEL[x.key], ...x.d.score, base: x.d.score.total, total: Math.round(x.total * 10) / 10, ungrounded: x.d.ungrounded, rare: x.d.rare, judge: judge[x.key] ?? null, memo: x.d.memo }])),
    };
    await saveUnit(c, unit.id, { draft: best.d.body, draft_alt: alt?.d.body ?? "", memo: best.d.memo, draft_meta: JSON.stringify(meta), stage: "draft" });
    return { stop: false };
  }
  // check
  const text = unit.final_text || unit.draft;
  const rows = await fullCheck(env, area, text, unit.card_md);
  await saveUnit(c, unit.id, { check_json: JSON.stringify(rows), stage: "check" });
  return { stop: false };
}

app.post("/units/:sid/:area/run/:stage", async c => {
  const p = unitParams(c);
  const stage = c.req.param("stage") as Stage;
  if (!p || !STAGES.includes(stage)) return bad(c, "없는 단계예요", 404);
  const student = await c.env.DB.prepare("SELECT * FROM students WHERE id = ?").bind(p.studentId).first<Student>();
  if (!student) return bad(c, "없는 학생이에요", 404);
  const force = c.req.query("force") === "1";
  try {
    const r = await runStage(c, stage, student, await loadUnit(c, p.studentId, p.area), force);
    return c.json({ ...r, unit: await loadUnit(c, p.studentId, p.area) });
  } catch (e) {
    if (e instanceof AiError) return c.json({ error: e.message }, 502);
    throw e;
  }
});

app.put("/units/:sid/:area", async c => {
  const p = unitParams(c);
  if (!p) return bad(c, "없는 영역이에요", 404);
  const unit = await loadUnit(c, p.studentId, p.area);
  const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const f: Partial<Unit> = {};
  if ("note" in b) f.note = clean(b.note, 3000);
  if ("draft" in b) f.draft = clean(b.draft, 3000);
  if ("final_text" in b) {
    f.final_text = clean(b.final_text, 3000);
    f.final_at = f.final_text ? new Date().toISOString() : null;
    f.check_json = JSON.stringify(mechanical(p.area, f.final_text));
  }
  if (b.swap === true && unit.draft_alt) {
    f.draft = unit.draft_alt;
    f.draft_alt = unit.draft;
    try {
      const meta = JSON.parse(unit.draft_meta);
      meta.chosen = meta.chosen === "A" ? "B" : "A";
      meta.swapped = true;
      f.draft_meta = JSON.stringify(meta);
    } catch { /* 메타 없음 */ }
  }
  if (!Object.keys(f).length) return bad(c, "바꿀 내용이 없어요");
  await saveUnit(c, unit.id, f);
  return c.json({ unit: await loadUnit(c, p.studentId, p.area) });
});

app.post("/units/:sid/:area/check", async c => {
  const p = unitParams(c);
  if (!p) return bad(c, "없는 영역이에요", 404);
  const unit = await loadUnit(c, p.studentId, p.area);
  const b = await c.req.json().catch(() => ({})) as { text?: unknown };
  const text = clean(b.text, 3000);
  try {
    const rows = await fullCheck(c.env, p.area, text, unit.card_md);
    await saveUnit(c, unit.id, { check_json: JSON.stringify(rows) });
    return c.json({ rows });
  } catch (e) {
    if (e instanceof AiError) return c.json({ error: e.message }, 502);
    throw e;
  }
});

// --- 결과 모아보기·내보내기 ----------------------------------------------------------------------
async function results(c: C, area: string | undefined) {
  const where = isArea(area) ? "WHERE u.area = ?" : "";
  const stmt = c.env.DB.prepare(`SELECT s.id AS student_id, s.sid, s.name, u.area, u.final_text, u.draft, u.check_json, u.stage FROM units u JOIN students s ON s.id = u.student_id ${where} ORDER BY s.sid, u.area`);
  return (await (isArea(area) ? stmt.bind(area) : stmt).all<{ student_id: number; sid: string; name: string; area: Area; final_text: string; draft: string; check_json: string; stage: string }>()).results;
}
app.get("/results", async c => c.json({ rows: await results(c, c.req.query("area")) }));
app.get("/export.csv", async c => {
  const area = c.req.query("area");
  const rows = (await results(c, area)).filter(r => r.final_text);
  return csv(c, `생기부_완성본${isArea(area) ? "_" + area : ""}.csv`, ["학번", "이름", "영역", "내용", "글자수"], rows.map(r => [r.sid, r.name, r.area, r.final_text, r.final_text.length]));
});

// --- 영역별 선생님 자료 -------------------------------------------------------------------------
app.get("/area-notes", async c => {
  const { results: rows } = await c.env.DB.prepare("SELECT area, body FROM area_notes").all<{ area: string; body: string }>();
  return c.json({ notes: Object.fromEntries(AREAS.map(a => [a, rows.find(r => r.area === a)?.body ?? ""])) });
});
app.put("/area-notes/:area", async c => {
  const area = c.req.param("area");
  if (!isArea(area)) return bad(c, "없는 영역이에요", 404);
  const b = await c.req.json().catch(() => ({})) as { body?: unknown };
  await c.env.DB.prepare("INSERT INTO area_notes (area, body, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now')) ON CONFLICT(area) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at")
    .bind(area, clean(b.body, 8000)).run();
  return c.json({ ok: true });
});

app.notFound(c => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path} 500\n${describeError(err)}`);
  return c.json({ error: "잠시 뒤 다시 시도해 주세요" }, 500);
});

export default app;
