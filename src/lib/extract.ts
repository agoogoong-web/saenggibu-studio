// 올린 파일에서 글자를 뽑는다(브라우저 안에서). 사진은 서버의 AI가 읽는다.
import { api } from "./api";

const xmlText = (xml: string, paraTag: string) => {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const paras = [...doc.getElementsByTagName(paraTag)];
  return paras.map(p => (p.textContent ?? "").trim()).filter(Boolean).join("\n");
};

async function fromPdf(file: File) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    pages.push(c.items.map(it => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
  }
  return pages.join("\n\n").trim();
}

async function fromZipXml(file: File, kind: "hwpx" | "docx") {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  if (kind === "docx") return xmlText(await zip.file("word/document.xml")!.async("text"), "w:p");
  const sections = Object.keys(zip.files).filter(n => /^Contents\/section\d+\.xml$/.test(n)).sort();
  const parts = await Promise.all(sections.map(n => zip.file(n)!.async("text")));
  return parts.map(x => xmlText(x, "hp:p")).join("\n");
}

async function shrinkImage(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export const ACCEPT = ".pdf,.hwpx,.docx,.txt,.md,.csv,image/*";

export async function extractText(file: File): Promise<{ text: string; kind: string }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".hwp")) throw new Error("한글(.hwp) 파일은 바로 읽을 수 없어요. 한글에서 'hwpx' 또는 PDF로 저장해서 올려 주세요.");
  if (name.endsWith(".pdf")) {
    const text = await fromPdf(file);
    if (text.replace(/\s/g, "").length < 20) throw new Error("스캔한 PDF라 글자를 읽지 못했어요. 페이지를 사진으로 올리거나 내용을 붙여 넣어 주세요.");
    return { text, kind: "pdf" };
  }
  if (name.endsWith(".hwpx")) return { text: await fromZipXml(file, "hwpx"), kind: "hwpx" };
  if (name.endsWith(".docx")) return { text: await fromZipXml(file, "docx"), kind: "docx" };
  if (file.type.startsWith("image/")) {
    const r = await api<{ text: string }>("/api/ocr", { json: { image: await shrinkImage(file) } });
    return { text: r.text, kind: "사진" };
  }
  return { text: await file.text(), kind: "text" };
}
