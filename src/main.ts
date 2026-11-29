import { inject } from '@vercel/analytics';
inject();
import { compressPdfToTarget, formatBytes, inspectPdf } from './compress';
import { imagesToPdf, wordToPdf } from './convert';

type ToolMode = 'compress' | 'images' | 'word';

function initCompressor() {
  const root = document.getElementById('compressor-root');
  if (!root) return;

  const defaultVal = Number(root.dataset.defaultValue || '200');
  const defaultUnit = (root.dataset.defaultUnit === 'MB' ? 'MB' : 'KB') as 'KB' | 'MB';
  const defaultGray = root.dataset.defaultGrayscale === 'true';
  const initialMode = (
    root.dataset.defaultMode === 'images' || root.dataset.defaultMode === 'word'
      ? root.dataset.defaultMode
      : 'compress'
  ) as ToolMode;

  root.innerHTML = `
    <div class="glass-panel">
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;" role="tablist" aria-label="PDF Tool Mode">
        <button type="button" class="mode-tab" data-mode="compress" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:#0f172a;color:#e2e8f0;font-weight:600;cursor:pointer;">Compress PDF</button>
        <button type="button" class="mode-tab" data-mode="images" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:#0f172a;color:#e2e8f0;font-weight:600;cursor:pointer;">Images to PDF (JPG/PNG/WebP)</button>
        <button type="button" class="mode-tab" data-mode="word" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:#0f172a;color:#e2e8f0;font-weight:600;cursor:pointer;">Word (.docx) to PDF</button>
      </div>

      <div id="dropzone" class="dropzone" tabindex="0" role="button" aria-label="Select or drop files">
        <input id="file-input" type="file" accept="application/pdf,.pdf" class="hidden" />
        <p class="dropzone-title" id="dropzone-title">Drop your PDF here or click to choose a file</p>
        <p class="dropzone-sub" id="dropzone-sub">Processed 100% locally in your browser — never uploaded to any server</p>
      </div>

      <div id="file-warning" class="banner banner-warn hidden" role="status"></div>

      <div class="controls-grid">
        <div class="field" id="page-size-wrap" style="display:none;">
          <label for="page-size-select">PDF Page Layout</label>
          <select id="page-size-select" class="select">
            <option value="A4" selected>A4 Standard (Auto-Rotate)</option>
            <option value="LETTER">US Letter (8.5 &times; 11 in)</option>
            <option value="FIT">Original Image Size (No Margins)</option>
          </select>
        </div>

        <div class="field">
          <label for="target-size" id="target-size-label">Target Maximum Size</label>
          <div class="size-input-group">
            <input id="target-size" class="input" type="number" min="5" step="any" value="${defaultVal}" />
            <select id="target-unit" class="select" aria-label="Size unit">
              <option value="KB" ${defaultUnit === 'KB' ? 'selected' : ''}>KB</option>
              <option value="MB" ${defaultUnit === 'MB' ? 'selected' : ''}>MB</option>
            </select>
          </div>
        </div>

        <div>
          <label class="checkbox-row" id="cap-toggle-wrap" style="display:none;margin-bottom:6px;">
            <input id="enable-target-cap" type="checkbox" />
            <span>Also compress output under target size</span>
          </label>
          <label class="checkbox-row">
            <input id="grayscale-toggle" type="checkbox" ${defaultGray ? 'checked' : ''} />
            <span>Grayscale (smaller output)</span>
          </label>
        </div>

        <div>
          <button id="action-btn" class="btn-primary" type="button" disabled>Compress PDF</button>
        </div>
      </div>

      <div id="progress-wrap" class="progress-wrap hidden" aria-live="polite">
        <div class="progress-track"><div id="progress-fill" class="progress-fill"></div></div>
        <div id="progress-label" class="progress-label">Preparing...</div>
      </div>

      <div id="error-banner" class="banner banner-error hidden" role="alert"></div>
      <div id="result-area" class="hidden" aria-live="polite"></div>
    </div>
  `;

  const modeTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-tab'));
  const dropzone = document.getElementById('dropzone')!;
  const fileInput = document.getElementById('file-input') as HTMLInputElement;
  const dropTitle = document.getElementById('dropzone-title')!;
  const dropSub = document.getElementById('dropzone-sub')!;
  const fileWarning = document.getElementById('file-warning')!;
  const pageSizeWrap = document.getElementById('page-size-wrap')!;
  const pageSizeSelect = document.getElementById('page-size-select') as HTMLSelectElement;
  const targetSizeLabel = document.getElementById('target-size-label')!;
  const targetSizeInput = document.getElementById('target-size') as HTMLInputElement;
  const targetUnitSelect = document.getElementById('target-unit') as HTMLSelectElement;
  const capToggleWrap = document.getElementById('cap-toggle-wrap')!;
  const enableTargetCap = document.getElementById('enable-target-cap') as HTMLInputElement;
  const grayscaleToggle = document.getElementById('grayscale-toggle') as HTMLInputElement;
  const actionBtn = document.getElementById('action-btn') as HTMLButtonElement;
  const progressWrap = document.getElementById('progress-wrap')!;
  const progressFill = document.getElementById('progress-fill')!;
  const progressLabel = document.getElementById('progress-label')!;
  const errorBanner = document.getElementById('error-banner')!;
  const resultArea = document.getElementById('result-area')!;

  let currentMode: ToolMode = initialMode;
  let selectedFiles: File[] = [];
  let activeDownloadUrl: string | null = null;

  function resetFeedback() {
    errorBanner.classList.add('hidden');
    errorBanner.textContent = '';
    resultArea.classList.add('hidden');
    resultArea.innerHTML = '';
    if (activeDownloadUrl) {
      URL.revokeObjectURL(activeDownloadUrl);
      activeDownloadUrl = null;
    }
  }

  function setMode(mode: ToolMode) {
    currentMode = mode;
    selectedFiles = [];
    fileInput.value = '';
    actionBtn.disabled = true;
    resetFeedback();
    fileWarning.classList.add('hidden');

    modeTabs.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.style.background = active ? '#22d3ee' : '#0f172a';
      btn.style.color = active ? '#070b14' : '#e2e8f0';
      btn.style.borderColor = active ? '#22d3ee' : 'rgba(255,255,255,0.14)';
    });

    if (mode === 'compress') {
      fileInput.accept = 'application/pdf,.pdf';
      fileInput.multiple = false;
      dropTitle.textContent = 'Drop your PDF here or click to choose a file';
      dropSub.textContent = 'Processed 100% locally in your browser — never uploaded to any server';
      pageSizeWrap.style.display = 'none';
      capToggleWrap.style.display = 'none';
      targetSizeLabel.textContent = 'Target Maximum Size';
      actionBtn.textContent = 'Compress PDF';
    } else if (mode === 'images') {
      fileInput.accept = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
      fileInput.multiple = true;
      dropTitle.textContent = 'Drop JPG, PNG, or WebP images here (select multiple pages)';
      dropSub.textContent = 'Combine scans or phone photos into one PDF locally — zero cloud uploads';
      pageSizeWrap.style.display = 'block';
      capToggleWrap.style.display = 'flex';
      targetSizeLabel.textContent = 'Optional Max PDF Size';
      actionBtn.textContent = 'Convert Images to PDF';
    } else {
      fileInput.accept = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      fileInput.multiple = false;
      dropTitle.textContent = 'Drop your Word (.docx) document here or click to select';
      dropSub.textContent = 'Converts .docx resumes, letters & reports to PDF locally in your browser';
      pageSizeWrap.style.display = 'none';
      capToggleWrap.style.display = 'flex';
      targetSizeLabel.textContent = 'Optional Max PDF Size';
      actionBtn.textContent = 'Convert Word to PDF';
    }
  }

  modeTabs.forEach((btn) => {
    btn.addEventListener('click', () => setMode((btn.dataset.mode as ToolMode) || 'compress'));
  });

  async function handleFiles(fileList: FileList | null | undefined) {
    if (!fileList || fileList.length === 0) return;
    resetFeedback();
    fileWarning.classList.add('hidden');
    const files = Array.from(fileList);

    if (currentMode === 'compress') {
      const file = files[0];
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
        selectedFiles = [];
        actionBtn.disabled = true;
        errorBanner.textContent = 'Please select a valid PDF (.pdf) file.';
        errorBanner.classList.remove('hidden');
        return;
      }
      try {
        const info = await inspectPdf(file);
        selectedFiles = [file];
        dropTitle.textContent = file.name;
        dropSub.textContent = `${formatBytes(info.size)} · ${info.pageCount} page${info.pageCount === 1 ? '' : 's'} · Ready to compress locally`;
        actionBtn.disabled = false;
      } catch (err: unknown) {
        selectedFiles = [];
        actionBtn.disabled = true;
        errorBanner.textContent = err instanceof Error ? err.message : 'Could not read PDF file.';
        errorBanner.classList.remove('hidden');
      }
    } else if (currentMode === 'images') {
      const valid = files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name) || f.type.startsWith('image/'));
      if (valid.length === 0) {
        errorBanner.textContent = 'Please select JPG, PNG, or WebP image files.';
        errorBanner.classList.remove('hidden');
        return;
      }
      selectedFiles = valid;
      const totalBytes = valid.reduce((sum, f) => sum + f.size, 0);
      dropTitle.textContent = valid.length === 1 ? valid[0].name : `${valid.length} images selected`;
      dropSub.textContent = `${formatBytes(totalBytes)} total · Ready to convert to PDF locally`;
      actionBtn.disabled = false;
    } else {
      const file = files[0];
      if (!file.name.toLowerCase().endsWith('.docx')) {
        errorBanner.textContent = 'Please select a Word (.docx) file.';
        errorBanner.classList.remove('hidden');
        return;
      }
      selectedFiles = [file];
      dropTitle.textContent = file.name;
      dropSub.textContent = `${formatBytes(file.size)} · Ready to convert Word to PDF locally`;
      actionBtn.disabled = false;
    }
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => handleFiles(fileInput.files));
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFiles(e.dataTransfer?.files);
  });

  actionBtn.addEventListener('click', async () => {
    if (selectedFiles.length === 0) return;
    resetFeedback();

    const num = Number(targetSizeInput.value);
    const multiplier = targetUnitSelect.value === 'MB' ? 1024 * 1024 : 1024;
    const targetBytes = Number.isFinite(num) && num > 0 ? Math.round(num * multiplier) : 0;

    actionBtn.disabled = true;
    progressWrap.classList.remove('hidden');
    progressFill.style.width = '8%';
    progressLabel.textContent = 'Processing locally in your browser...';

    try {
      if (currentMode === 'compress') {
        if (targetBytes <= 0) throw new Error('Please enter a valid positive target size.');
        const file = selectedFiles[0];
        const res = await compressPdfToTarget(
          file,
          targetBytes,
          { grayscale: grayscaleToggle.checked },
          (p) => {
            progressFill.style.width = `${p.percent}%`;
            progressLabel.textContent = p.message;
          }
        );
        const blob = new Blob([res.bytes], { type: 'application/pdf' });
        activeDownloadUrl = URL.createObjectURL(blob);
        const outName = `${file.name.replace(/\.pdf$/i, '')}-compressed.pdf`;
        const statusBanner = res.reachedTarget
          ? `<div class="banner banner-success"><strong>Target reached!</strong> Your compressed PDF is ${formatBytes(res.newSize)} (under your ${formatBytes(res.targetSize)} limit).</div>`
          : `<div class="banner banner-warn"><strong>Target could not be reached.</strong> Smallest achievable size was <strong>${formatBytes(res.newSize)}</strong> (target: ${formatBytes(res.targetSize)}).</div>`;

        resultArea.innerHTML = `
          ${statusBanner}
          <div class="result-card">
            <div class="stats-row">
              <div class="stat-box"><div class="stat-label">Original Size</div><div class="stat-value">${formatBytes(res.originalSize)}</div></div>
              <div class="stat-box"><div class="stat-label">New Size</div><div class="stat-value">${formatBytes(res.newSize)}</div></div>
              <div class="stat-box"><div class="stat-label">Pages</div><div class="stat-value">${res.pageCount}</div></div>
            </div>
            <a href="${activeDownloadUrl}" download="${outName}" class="btn-download">Download PDF (${formatBytes(res.newSize)})</a>
          </div>
        `;
      } else if (currentMode === 'images') {
        const res = await imagesToPdf(
          selectedFiles,
          {
            pageSize: pageSizeSelect.value as 'A4' | 'LETTER' | 'FIT',
            targetBytes: enableTargetCap.checked ? targetBytes : undefined,
            grayscale: grayscaleToggle.checked,
          },
          (pct, msg) => {
            progressFill.style.width = `${pct}%`;
            progressLabel.textContent = msg;
          }
        );
        const blob = new Blob([res.bytes], { type: 'application/pdf' });
        activeDownloadUrl = URL.createObjectURL(blob);
        const outName = `${selectedFiles[0].name.replace(/\.[^.]+$/, '')}-converted.pdf`;
        resultArea.innerHTML = `
          <div class="banner banner-success"><strong>Converted to PDF!</strong> Created a ${res.pageCount}-page PDF (${formatBytes(res.newSize)}) locally in your browser.</div>
          <div class="result-card">
            <div class="stats-row">
              <div class="stat-box"><div class="stat-label">Input Images</div><div class="stat-value">${selectedFiles.length}</div></div>
              <div class="stat-box"><div class="stat-label">PDF Pages</div><div class="stat-value">${res.pageCount}</div></div>
              <div class="stat-box"><div class="stat-label">Output Size</div><div class="stat-value">${formatBytes(res.newSize)}</div></div>
            </div>
            <a href="${activeDownloadUrl}" download="${outName}" class="btn-download">Download Converted PDF (${formatBytes(res.newSize)})</a>
          </div>
        `;
      } else {
        const file = selectedFiles[0];
        const res = await wordToPdf(
          file,
          {
            targetBytes: enableTargetCap.checked ? targetBytes : undefined,
            grayscale: grayscaleToggle.checked,
          },
          (pct, msg) => {
            progressFill.style.width = `${pct}%`;
            progressLabel.textContent = msg;
          }
        );
        const blob = new Blob([res.bytes], { type: 'application/pdf' });
        activeDownloadUrl = URL.createObjectURL(blob);
        const outName = `${file.name.replace(/\.docx$/i, '')}.pdf`;
        resultArea.innerHTML = `
          <div class="banner banner-success"><strong>Word (.docx) converted to PDF!</strong> Generated ${res.pageCount} page${res.pageCount === 1 ? '' : 's'} (${formatBytes(res.newSize)}) locally with zero server uploads.</div>
          <div class="result-card">
            <div class="stats-row">
              <div class="stat-box"><div class="stat-label">Source File</div><div class="stat-value" style="font-size:0.88rem">${file.name}</div></div>
              <div class="stat-box"><div class="stat-label">PDF Pages</div><div class="stat-value">${res.pageCount}</div></div>
              <div class="stat-box"><div class="stat-label">Output Size</div><div class="stat-value">${formatBytes(res.newSize)}</div></div>
            </div>
            <a href="${activeDownloadUrl}" download="${outName}" class="btn-download">Download PDF (${formatBytes(res.newSize)})</a>
          </div>
        `;
      }
      resultArea.classList.remove('hidden');
    } catch (err: unknown) {
      errorBanner.textContent = err instanceof Error ? err.message : 'An unexpected conversion error occurred.';
      errorBanner.classList.remove('hidden');
    } finally {
      actionBtn.disabled = false;
      progressWrap.classList.add('hidden');
    }
  });

  setMode(initialMode);
}

initCompressor();