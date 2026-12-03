import JSZip from "jszip";
import { extractText } from "unpdf";
import { badRequest } from "../../lib/errors.js";

const MAX_CHARS = 80_000;

function extOf(fileName: string) {
  return (/\.([a-z0-9]+)$/.exec(fileName.toLowerCase()) ?? [])[1] ?? "";
}

function decodeXml(xml: string) {
  return xml
    .replace(/<w:tab\/>/g, " ")
    .replace(/<w:br\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function docxText(buffer: Buffer) {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw badRequest("This Word file could not be opened. Save it as .docx and upload it again.");
  }
  const file = zip.file("word/document.xml");
  if (!file) throw badRequest("This Word file has no document text.");
  return decodeXml(await file.async("string"));
}

async function pdfText(buffer: Buffer) {
  try {
    const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
    return text;
  } catch {
    throw badRequest("This PDF could not be read. Save the SOP as .docx or .txt and upload that.");
  }
}

/** Pull plain text from a .docx, .pdf, .txt, or .md SOP. */
export async function extractSopText(fileName: string, buffer: Buffer): Promise<string> {
  const ext = extOf(fileName);
  let text = "";
  if (ext === "txt" || ext === "md" || ext === "csv") text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  else if (ext === "docx") text = await docxText(buffer);
  else if (ext === "pdf") text = await pdfText(buffer);
  else if (ext === "doc") throw badRequest("Save the SOP as .docx, .pdf, or .txt. The older .doc format cannot be read.");
  else throw badRequest("Upload the SOP as a .docx, .pdf, or .txt file.");
  text = text.replace(/\u0000/g, "").trim();
  if (text.length < 20) throw badRequest("No readable text was found. If the SOP is a scanned image, paste it into a .txt file and upload that.");
  return text.slice(0, MAX_CHARS);
}
