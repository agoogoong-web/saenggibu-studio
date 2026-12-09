// AI가 쓴 검증·사실확인·활동 카드(마크다운)를 화면에 그리는 작은 변환기: 제목, 표, 목록, 문단, 굵게, 링크.
import type { ReactNode } from "react";

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|https?:\/\/[^\s|)<>]+)/g;
  let last = 0, i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const t = m[0];
    out.push(t.startsWith("**")
      ? <strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>
      : <a key={`${key}-${i++}`} href={t} target="_blank" rel="noreferrer" className="break-all text-info underline">{t}</a>);
    last = m.index! + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const k = `b${i}`;
    if (!l.trim()) continue;
    if (l.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        if (!/^\|[\s|:-]+\|?$/.test(lines[i])) rows.push(lines[i].replace(/^\||\|$/g, "").split("|").map(c => c.trim()));
        i++;
      }
      i--;
      const [head, ...body] = rows;
      blocks.push(
        <div key={k} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead><tr>{head.map((h, j) => <th key={j} className="border-b border-slate-300 px-2 py-1.5 text-left font-semibold text-ink-2">{inline(h, `${k}h${j}`)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri} className="border-b border-slate-100 align-top">{r.map((c, j) => <td key={j} className="px-2 py-1.5">{inline(c, `${k}${ri}${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    if (h) {
      const lvl = h[1].length;
      blocks.push(lvl <= 1
        ? <h3 key={k} className="mb-1 mt-1 text-base font-bold">{h[2]}</h3>
        : <h4 key={k} className={`mb-1 font-bold ${lvl === 2 ? "mt-4 text-[15px]" : "mt-3 text-sm text-ink-2"}`}>{h[2]}</h4>);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s/.test(l)) {
      const items: string[] = [];
      const ordered = /^\s*\d+\./.test(l);
      while (i < lines.length && /^\s*([-*]|\d+\.)\s/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s/, ""));
      i--;
      const Tag = ordered ? "ol" : "ul";
      blocks.push(<Tag key={k} className={`my-1 space-y-0.5 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>{items.map((t, j) => <li key={j}>{inline(t, `${k}${j}`)}</li>)}</Tag>);
      continue;
    }
    blocks.push(<p key={k} className="my-1">{inline(l.replace(/^>\s?/, ""), k)}</p>);
  }
  return <div className="text-sm leading-relaxed [word-break:keep-all]">{blocks}</div>;
}
