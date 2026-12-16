// DOCX-Export im Browser (docx-Bibliothek, wird erst beim Export geladen)
async function lib() {
  if (!window.docx) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = new URL('../vendor/docx.iife.js', import.meta.url).href; s.onload = res; s.onerror = rej; document.head.append(s); });
  return window.docx;
}

export async function buildDocx({ title, chapters, font }) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } = await lib();
  // Inline-Markdown (*kursiv*, **fett**, <q>) in TextRuns umwandeln
  const runs = (text) => {
    const clean = text.replace(/<q[^>]*>/g, '').replace(/<\/q>/g, '');
    const out = []; const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*)/g; let last = 0, m;
    while ((m = re.exec(clean))) {
      if (m.index > last) out.push(new TextRun({ text: clean.slice(last, m.index) }));
      if (m[2] !== undefined) out.push(new TextRun({ text: m[2], bold: true }));
      else out.push(new TextRun({ text: m[3], italics: true }));
      last = re.lastIndex;
    }
    if (last < clean.length) out.push(new TextRun({ text: clean.slice(last) }));
    return out;
  };
  const children = [];
  if (title) children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }));
  chapters.forEach((ch, i) => {
    if (i > 0 && ch.level === 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(new Paragraph({ text: ch.title, heading: ch.level === 0 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2 }));
    const paras = ch.md.split(/\n\s*\n/).map(s => s.replace(/\n/g, ' ').trim()).filter(Boolean);
    for (const p of paras) children.push(new Paragraph({ children: runs(p), spacing: { after: 160, line: 360 } }));
  });
  const doc = new Document({ styles: { default: { document: { run: { font: font || 'Georgia', size: 24 } } } }, sections: [{ children }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
