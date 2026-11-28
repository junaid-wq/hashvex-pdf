import { PDFDocument, PageSizes } from 'pdf-lib';
import mammoth from 'mammoth';
import html2canvas from 'html2canvas';
import { compressPdfToTarget } from './compress';

export interface ConvertResult {
  bytes: Uint8Array;
  pageCount: number;
  newSize: number;
  compressedToTarget?: boolean;
  reachedTarget?: boolean;
  targetSize?: number;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not decode image: ${file.name}`));
    };
    img.src = url;
  });
}

async function fileToJpegBytes(file: File): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const img = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encoding failed'))), 'image/jpeg', 0.92);
  });
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: canvas.width,
    height: canvas.height,
  };
}

export async function imagesToPdf(
  files: File[],
  options: {
    pageSize: 'A4' | 'LETTER' | 'FIT';
    targetBytes?: number;
    grayscale?: boolean;
  },
  onProgress?: (pct: number, msg: string) => void
): Promise<ConvertResult> {
  if (files.length === 0) throw new Error('Please select at least one image.');
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('HASHVEX PDF (https://pdf.hashvex.tech)');
  pdfDoc.setProducer('HASHVEX Client-Side PDF Engine');

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(Math.round(((i + 0.3) / files.length) * 65), `Embedding image ${i + 1} of ${files.length}...`);

    let embedded;
    let imgW = 0;
    let imgH = 0;

    if (file.type === 'image/png') {
      const pngBytes = new Uint8Array(await file.arrayBuffer());
      embedded = await pdfDoc.embedPng(pngBytes);
      imgW = embedded.width;
      imgH = embedded.height;
    } else if (file.type === 'image/jpeg' || file.type === 'image/jpg') {
      const jpgBytes = new Uint8Array(await file.arrayBuffer());
      embedded = await pdfDoc.embedJpg(jpgBytes);
      imgW = embedded.width;
      imgH = embedded.height;
    } else {
      const converted = await fileToJpegBytes(file);
      embedded = await pdfDoc.embedJpg(converted.bytes);
      imgW = converted.width;
      imgH = converted.height;
    }

    if (options.pageSize === 'FIT') {
      const page = pdfDoc.addPage([imgW, imgH]);
      page.drawImage(embedded, { x: 0, y: 0, width: imgW, height: imgH });
    } else {
      const base = options.pageSize === 'LETTER' ? PageSizes.Letter : PageSizes.A4;
      const isLandscape = imgW > imgH;
      const [pageW, pageH] = isLandscape ? [base[1], base[0]] : base;
      const margin = 24;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    }
  }

  onProgress?.(72, 'Assembling PDF document...');
  const rawBytes = await pdfDoc.save({ useObjectStreams: true });

  if (options.targetBytes && options.targetBytes > 0) {
    onProgress?.(80, 'Optimizing PDF to fit target file size...');
    const tempFile = new File([rawBytes], 'images.pdf', { type: 'application/pdf' });
    const comp = await compressPdfToTarget(
      tempFile,
      options.targetBytes,
      { grayscale: Boolean(options.grayscale) },
      (p) => onProgress?.(80 + Math.round(p.percent * 0.2), p.message)
    );
    return {
      bytes: comp.bytes,
      pageCount: comp.pageCount,
      newSize: comp.newSize,
      compressedToTarget: true,
      reachedTarget: comp.reachedTarget,
      targetSize: comp.targetSize,
    };
  }

  onProgress?.(100, 'Done!');
  return {
    bytes: rawBytes,
    pageCount: pdfDoc.getPageCount(),
    newSize: rawBytes.byteLength,
  };
}

export async function wordToPdf(
  file: File,
  options: {
    targetBytes?: number;
    grayscale?: boolean;
  },
  onProgress?: (pct: number, msg: string) => void
): Promise<ConvertResult> {
  if (!file.name.toLowerCase().endsWith('.docx')) {
    throw new Error('Please select a valid Word (.docx) document. Legacy .doc files should be saved as .docx first.');
  }

  onProgress?.(15, 'Parsing Word (.docx) structure locally...');
  const arrayBuffer = await file.arrayBuffer();
  const { value: bodyHtml } = await mammoth.convertToHtml({ arrayBuffer });

  onProgress?.(35, 'Laying out paginated A4 document...');
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = '794px'; // A4 at 96 DPI
  host.style.background = '#ffffff';
  host.style.color = '#111827';
  host.style.padding = '56px 64px';
  host.style.boxSizing = 'border-box';
  host.style.fontFamily = "'Segoe UI', Arial, Helvetica, sans-serif";
  host.style.fontSize = '14px';
  host.style.lineHeight = '1.6';
  host.innerHTML = `
    <style>
      .docx-render h1 { font-size: 22px; margin: 0 0 12px; color: #0f172a; }
      .docx-render h2 { font-size: 18px; margin: 18px 0 8px; color: #0f172a; }
      .docx-render h3 { font-size: 15px; margin: 14px 0 6px; color: #1e293b; }
      .docx-render p { margin: 0 0 10px; }
      .docx-render table { width: 100%; border-collapse: collapse; margin: 12px 0; }
      .docx-render th, .docx-render td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
      .docx-render img { max-width: 100%; height: auto; }
      .docx-render ul, .docx-render ol { margin: 0 0 10px; padding-left: 22px; }
    </style>
    <div class="docx-render">${bodyHtml || '<p>(Empty document)</p>'}</div>
  `;
  document.body.appendChild(host);

  try {
    onProgress?.(55, 'Rendering pages to high-DPI canvas...');
    const fullCanvas = await html2canvas(host, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
    });

    const pdfDoc = await PDFDocument.create();
    pdfDoc.setCreator('HASHVEX PDF (https://pdf.hashvex.tech)');
    const [a4W, a4H] = PageSizes.A4;
    const pagePixelHeight = Math.floor((fullCanvas.width * a4H) / a4W);
    const totalPages = Math.max(1, Math.ceil(fullCanvas.height / pagePixelHeight));

    for (let p = 0; p < totalPages; p++) {
      onProgress?.(60 + Math.round(((p + 1) / totalPages) * 20), `Building PDF page ${p + 1} of ${totalPages}...`);
      const sliceY = p * pagePixelHeight;
      const sliceH = Math.min(pagePixelHeight, fullCanvas.height - sliceY);

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = fullCanvas.width;
      pageCanvas.height = pagePixelHeight;
      const pCtx = pageCanvas.getContext('2d')!;
      pCtx.fillStyle = '#ffffff';
      pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      pCtx.drawImage(fullCanvas, 0, sliceY, fullCanvas.width, sliceH, 0, 0, fullCanvas.width, sliceH);

      const jpegBlob: Blob = await new Promise((resolve, reject) => {
        pageCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Page render failed'))), 'image/jpeg', 0.92);
      });
      const jpgEmbed = await pdfDoc.embedJpg(new Uint8Array(await jpegBlob.arrayBuffer()));
      const page = pdfDoc.addPage([a4W, a4H]);
      page.drawImage(jpgEmbed, { x: 0, y: 0, width: a4W, height: a4H });
    }

    const rawBytes = await pdfDoc.save({ useObjectStreams: true });

    if (options.targetBytes && options.targetBytes > 0) {
      onProgress?.(85, 'Compressing converted PDF to target size...');
      const tempFile = new File([rawBytes], 'document.pdf', { type: 'application/pdf' });
      const comp = await compressPdfToTarget(
        tempFile,
        options.targetBytes,
        { grayscale: Boolean(options.grayscale) },
        (prog) => onProgress?.(85 + Math.round(prog.percent * 0.15), prog.message)
      );
      return {
        bytes: comp.bytes,
        pageCount: comp.pageCount,
        newSize: comp.newSize,
        compressedToTarget: true,
        reachedTarget: comp.reachedTarget,
        targetSize: comp.targetSize,
      };
    }

    onProgress?.(100, 'Done!');
    return {
      bytes: rawBytes,
      pageCount: pdfDoc.getPageCount(),
      newSize: rawBytes.byteLength,
    };
  } finally {
    document.body.removeChild(host);
  }
}