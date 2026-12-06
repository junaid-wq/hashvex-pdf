import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

interface RedactBox {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

const dropEl = document.getElementById('rdDrop') as HTMLDivElement;
const fileInput = document.getElementById('rdFile') as HTMLInputElement;
const fileInfoEl = document.getElementById('rdFileInfo') as HTMLDivElement;
const workspaceEl = document.getElementById('rdWorkspace') as HTMLDivElement;
const canvas = document.getElementById('rdCanvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const pageLabelEl = document.getElementById('rdPageLabel') as HTMLSpanElement;
const boxCountEl = document.getElementById('rdBoxCount') as HTMLSpanElement;
const metaListEl = document.getElementById('rdMetaList') as HTMLDivElement;
const statusEl = document.getElementById('rdStatus') as HTMLDivElement;
const colorSel = document.getElementById('rdColor') as HTMLSelectElement;
const flattenAllChk = document.getElementById('rdFlattenAll') as HTMLInputElement;
const scrubMetaChk = document.getElementById('rdScrubMeta') as HTMLInputElement;
const prevBtn = document.getElementById('rdPrev') as HTMLButtonElement;
const nextBtn = document.getElementById('rdNext') as HTMLButtonElement;
const undoBtn = document.getElementById('rdUndo') as HTMLButtonElement;
const clearPageBtn = document.getElementById('rdClearPage') as HTMLButtonElement;
const exportBtn = document.getElementById('rdExport') as HTMLButtonElement;

let rawBytes: Uint8Array | null = null;
let pdfDocJs: pdfjsLib.PDFDocumentProxy | null = null;
let fileName = 'document.pdf';
let currentPage = 1;
let totalPages = 0;
let baseSnapshot: ImageData | null = null;
const boxesByPage = new Map<number, RedactBox[]>();

let isDrawing = false;
let startX = 0;
let startY = 0;
let dragRect: RedactBox | null = null;

function getPageBoxes(pageNum: number): RedactBox[] {
  let list = boxesByPage.get(pageNum);
  if (!list) {
    list = [];
    boxesByPage.set(pageNum, list);
  }
  return list;
}

function totalBoxCount(): number {
  let sum = 0;
  boxesByPage.forEach((arr) => { sum += arr.length; });
  return sum;
}

function updateCounters(): void {
  const pageBoxes = getPageBoxes(currentPage).length;
  pageLabelEl.textContent = 'Page ' + currentPage + ' / ' + totalPages;
  boxCountEl.textContent = pageBoxes + ' on page ? ' + totalBoxCount() + ' total';
  prevBtn.disabled = currentPage <= 1;
  nextBtn.disabled = currentPage >= totalPages;
  undoBtn.disabled = pageBoxes === 0;
  clearPageBtn.disabled = pageBoxes === 0;
}

function redrawOverlays(): void {
  if (!baseSnapshot) return;
  ctx.putImageData(baseSnapshot, 0, 0);
  const list = getPageBoxes(currentPage);
  for (const b of list) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x * canvas.width, b.y * canvas.height, b.w * canvas.width, b.h * canvas.height);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x * canvas.width, b.y * canvas.height, b.w * canvas.width, b.h * canvas.height);
  }
  if (dragRect) {
    ctx.fillStyle = dragRect.color === '#ffffff' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.82)';
    ctx.fillRect(dragRect.x * canvas.width, dragRect.y * canvas.height, dragRect.w * canvas.width, dragRect.h * canvas.height);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.strokeRect(dragRect.x * canvas.width, dragRect.y * canvas.height, dragRect.w * canvas.width, dragRect.h * canvas.height);
  }
}

async function renderPage(num: number): Promise<void> {
  if (!pdfDocJs) return;
  currentPage = num;
  statusEl.textContent = 'Rendering page ' + num + '...';
  const page = await pdfDocJs.getPage(num);
  const unscaled = page.getViewport({ scale: 1 });
  const targetWidth = Math.min(860, Math.max(320, (workspaceEl.clientWidth || 760) - 24));
  const scale = targetWidth / unscaled.width;
  const viewport = page.getViewport({ scale });

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  baseSnapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
  redrawOverlays();
  updateCounters();
  statusEl.textContent = 'Drag across any sensitive text or photo to paint a permanent blackout box.';
}

async function inspectMetadata(bytes: Uint8Array): Promise<void> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const rows: [string, string][] = [
      ['Title', doc.getTitle() || '(empty)'],
      ['Author', doc.getAuthor() || '(empty)'],
      ['Creator', doc.getCreator() || '(empty)'],
      ['Producer', doc.getProducer() || '(empty)'],
      ['Subject', doc.getSubject() || '(empty)'],
      ['Keywords', doc.getKeywords() || '(empty)']
    ];
    metaListEl.innerHTML = rows
      .map(([k, v]) => '<div class="meta-chip"><span>' + k + ':</span> <strong>' + v.replace(/</g, '&lt;') + '</strong></div>')
      .join('');
  } catch {
    metaListEl.innerHTML = '<div class="meta-chip">Metadata ready to scrub on export.</div>';
  }
}

async function loadPdfFile(file: File | undefined): Promise<void> {
  if (!file) return;
  fileName = file.name;
  fileInfoEl.textContent = 'Loaded: ' + file.name + ' (' + (file.size / 1048576).toFixed(2) + ' MB)';
  statusEl.textContent = 'Opening PDF locally in browser RAM...';
  boxesByPage.clear();

  try {
    const buf = await file.arrayBuffer();
    rawBytes = new Uint8Array(buf);
    await inspectMetadata(rawBytes);

    const loadingTask = pdfjsLib.getDocument({ data: rawBytes.slice() });
    pdfDocJs = await loadingTask.promise;
    totalPages = pdfDocJs.numPages;
    workspaceEl.style.display = 'block';
    exportBtn.disabled = false;
    await renderPage(1);
  } catch (err) {
    statusEl.textContent = 'Could not read PDF (check if password-protected or corrupted).';
    console.error(err);
  }
}

function getNormCoords(evt: PointerEvent): { nx: number; ny: number } {
  const rect = canvas.getBoundingClientRect();
  const nx = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (evt.clientY - rect.top) / rect.height));
  return { nx, ny };
}

canvas.addEventListener('pointerdown', (e) => {
  if (!baseSnapshot) return;
  canvas.setPointerCapture(e.pointerId);
  const { nx, ny } = getNormCoords(e);
  isDrawing = true;
  startX = nx;
  startY = ny;
  dragRect = { x: nx, y: ny, w: 0, h: 0, color: colorSel.value };
});

canvas.addEventListener('pointermove', (e) => {
  if (!isDrawing) return;
  const { nx, ny } = getNormCoords(e);
  dragRect = {
    x: Math.min(startX, nx),
    y: Math.min(startY, ny),
    w: Math.abs(nx - startX),
    h: Math.abs(ny - startY),
    color: colorSel.value
  };
  redrawOverlays();
});

function finishDraw(): void {
  if (!isDrawing) return;
  isDrawing = false;
  if (dragRect && dragRect.w > 0.008 && dragRect.h > 0.008) {
    getPageBoxes(currentPage).push(dragRect);
    updateCounters();
  }
  dragRect = null;
  redrawOverlays();
}

canvas.addEventListener('pointerup', finishDraw);
canvas.addEventListener('pointercancel', finishDraw);

prevBtn.addEventListener('click', () => { if (currentPage > 1) renderPage(currentPage - 1); });
nextBtn.addEventListener('click', () => { if (currentPage < totalPages) renderPage(currentPage + 1); });
undoBtn.addEventListener('click', () => {
  getPageBoxes(currentPage).pop();
  updateCounters();
  redrawOverlays();
});
clearPageBtn.addEventListener('click', () => {
  boxesByPage.set(currentPage, []);
  updateCounters();
  redrawOverlays();
});

exportBtn.addEventListener('click', async () => {
  if (!rawBytes || !pdfDocJs) return;
  exportBtn.disabled = true;
  statusEl.textContent = 'Flattening redacted pages & scrubbing hidden metadata...';

  try {
    const srcPdf = await PDFDocument.load(rawBytes.slice(), { ignoreEncryption: true });
    const outPdf = await PDFDocument.create();
    const flattenAll = flattenAllChk.checked;
    const offCanvas = document.createElement('canvas');
    const offCtx = offCanvas.getContext('2d')!;

    for (let i = 0; i < totalPages; i++) {
      const pageNum = i + 1;
      const pageBoxes = boxesByPage.get(pageNum) || [];

      if (pageBoxes.length > 0 || flattenAll) {
        statusEl.textContent = 'Flattening page ' + pageNum + ' of ' + totalPages + ' (destroying underlying text)...';
        const jsPage = await pdfDocJs.getPage(pageNum);
        const vp = jsPage.getViewport({ scale: 2.0 });
        offCanvas.width = Math.floor(vp.width);
        offCanvas.height = Math.floor(vp.height);
        await jsPage.render({ canvasContext: offCtx, viewport: vp }).promise;

        for (const b of pageBoxes) {
          offCtx.fillStyle = b.color;
          offCtx.fillRect(b.x * offCanvas.width, b.y * offCanvas.height, b.w * offCanvas.width, b.h * offCanvas.height);
        }

        const blob = await new Promise<Blob>((resolve, reject) => {
          offCanvas.toBlob((res) => (res ? resolve(res) : reject(new Error('Canvas export failed'))), 'image/jpeg', 0.90);
        });
        const imgBytes = new Uint8Array(await blob.arrayBuffer());
        const jpgImg = await outPdf.embedJpg(imgBytes);
        const origSize = srcPdf.getPage(i).getSize();
        const newPage = outPdf.addPage([origSize.width, origSize.height]);
        newPage.drawImage(jpgImg, { x: 0, y: 0, width: origSize.width, height: origSize.height });
      } else {
        const [copied] = await outPdf.copyPages(srcPdf, [i]);
        outPdf.addPage(copied);
      }
    }

    if (scrubMetaChk.checked) {
      outPdf.setTitle('');
      outPdf.setAuthor('');
      outPdf.setSubject('');
      outPdf.setKeywords([]);
      outPdf.setProducer('');
      outPdf.setCreator('');
      outPdf.setCreationDate(new Date(0));
      outPdf.setModificationDate(new Date(0));
    }

    const finalBytes = await outPdf.save({ useObjectStreams: true });
    const outBlob = new Blob([finalBytes as unknown as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(outBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.replace(/.pdf$/i, '') + '_redacted_clean.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);

    statusEl.textContent = 'Done! Downloaded ' + (finalBytes.byteLength / 1024).toFixed(1) + ' KB clean PDF (' + totalBoxCount() + ' permanent redactions).';
  } catch (err) {
    statusEl.textContent = 'Export error ? try enabling Flatten All Pages or a smaller PDF.';
    console.error(err);
  } finally {
    exportBtn.disabled = false;
  }
});

dropEl.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => loadPdfFile((e.target as HTMLInputElement).files?.[0]));
dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('drag'); });
dropEl.addEventListener('dragleave', () => dropEl.classList.remove('drag'));
dropEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dropEl.classList.remove('drag');
  loadPdfFile(e.dataTransfer?.files?.[0]);
});
