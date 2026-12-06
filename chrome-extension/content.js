(function () {
  if (window.__scrapplRegionSelectionInjected) return;
  window.__scrapplRegionSelectionInjected = true;

  let selectRoot = null;
  let onSelectionKeyDown = null;

  function sendToBackground(message) {
    return chrome.runtime.sendMessage(message);
  }

  function closeSelection() {
    if (selectRoot) {
      document.removeEventListener('keydown', onSelectionKeyDown, true);
      onSelectionKeyDown = null;
      selectRoot.remove();
      selectRoot = null;
    }
  }

  const SELECT_HTML = `
    <div class="rs-overlay">
      <div class="rs-hint">Click and drag to select an area · Esc to cancel</div>
      <div class="rs-box"></div>
      <div class="rs-controls">
        <button type="button" class="rs-use">Use this ✓</button>
        <button type="button" class="rs-redo">Redo</button>
        <button type="button" class="rs-cancel">Cancel</button>
      </div>
    </div>
    <dialog class="rs-error" aria-labelledby="rs-error-message">
      <p id="rs-error-message">Could not send this capture to Scrappl.</p>
      <form method="dialog"><button autofocus>OK</button></form>
    </dialog>`;

  const SELECT_CSS = `
    .rs-overlay { position: fixed; inset: 0; cursor: crosshair; background: rgba(0,0,0,.15); }
    .rs-hint { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); background: rgba(0,0,0,.75); color: #fff; padding: 8px 16px; border-radius: 6px; font: 13px -apple-system, BlinkMacSystemFont, sans-serif; pointer-events: none; }
    .rs-box { position: fixed; display: none; border: 2px dashed #3b82f6; background: rgba(59,130,246,.12); box-sizing: border-box; }
    .rs-controls { position: fixed; display: none; gap: 6px; font: 13px -apple-system, BlinkMacSystemFont, sans-serif; }
    .rs-controls button { padding: 6px 12px; border: 0; border-radius: 6px; cursor: pointer; }
    .rs-use { background: #2980b9; color: #fff; } .rs-redo, .rs-cancel { background: #f5f5f5; color: #333; }
    .rs-error { margin:auto; padding:24px; max-width:min(360px, 90vw); border:0; border-radius:12px; background:white; color:#26343b; font:15px/1.5 -apple-system, BlinkMacSystemFont, sans-serif; box-shadow:0 12px 40px #0003; }
    .rs-error::backdrop { background:rgba(15,23,42,.5); }
    .rs-error p { margin:0 0 16px; } .rs-error form { text-align:right; }
    .rs-error button { background:#28658b; color:white; border:0; padding:8px 16px; border-radius:8px; cursor:pointer; }
  `;

  function startRegionSelection(pageUrl, pageTitle) {
    closeSelection();
    selectRoot = document.createElement('div');
    selectRoot.id = 'scrapbook-region-select-host';
    selectRoot.style.cssText = 'position:fixed;inset:0;z-index:2147483647';
    document.body.appendChild(selectRoot);
    const shadow = selectRoot.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = SELECT_CSS;
    shadow.append(style);
    const wrapper = document.createElement('div');
    wrapper.innerHTML = SELECT_HTML;
    shadow.append(...wrapper.children);

    const overlay = shadow.querySelector('.rs-overlay');
    const box = shadow.querySelector('.rs-box');
    const controls = shadow.querySelector('.rs-controls');
    const error = shadow.querySelector('.rs-error');
    error.addEventListener('keydown', event => event.stopPropagation());
    error.addEventListener('close', () => shadow.querySelector('.rs-use').focus());
    let startX; let startY; let dragging = false; let rect = null;
    onSelectionKeyDown = (event) => {
      if (event.key === 'Escape' && !error.open) {
        event.preventDefault();
        closeSelection();
      }
    };
    const updateBox = (x, y) => {
      const left = Math.min(startX, x); const top = Math.min(startY, y);
      rect = { x: left, y: top, width: Math.abs(x - startX), height: Math.abs(y - startY) };
      Object.assign(box.style, { display: 'block', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    };
    overlay.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      dragging = true; startX = event.clientX; startY = event.clientY; controls.style.display = 'none'; updateBox(startX, startY);
    });
    overlay.addEventListener('mousemove', (event) => { if (dragging) updateBox(event.clientX, event.clientY); });
    overlay.addEventListener('mouseup', (event) => {
      if (!dragging) return;
      dragging = false; updateBox(event.clientX, event.clientY);
      if (rect.width < 4 || rect.height < 4) { box.style.display = 'none'; rect = null; return; }
      Object.assign(controls.style, { display: 'flex', left: `${rect.x}px`, top: `${Math.min(rect.y + rect.height + 8, window.innerHeight - 40)}px` });
    });
    shadow.querySelector('.rs-cancel').addEventListener('click', closeSelection);
    shadow.querySelector('.rs-redo').addEventListener('click', () => { box.style.display = 'none'; controls.style.display = 'none'; rect = null; });
    controls.addEventListener('mousedown', (event) => event.stopPropagation());
    shadow.querySelector('.rs-use').addEventListener('click', async () => {
      if (!rect) return;
      const captureRoot = selectRoot;
      const captureRect = { ...rect, devicePixelRatio: window.devicePixelRatio || 1 };
      captureRoot.style.display = 'none';
      try {
        // Let the browser paint without the tint, border, hint, or controls.
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!captureRoot.isConnected) return;
        const crop = await sendToBackground({ type: 'CAPTURE_REGION', rect: captureRect });
        const handoff = crop.ok && await sendToBackground({ type: 'OPEN_HANDOFF', dataUrl: crop.dataUrl, pageUrl, pageTitle });
        if (!captureRoot.isConnected) return;
        if (handoff && handoff.ok) { closeSelection(); return; }
      } catch (captureError) {
        // Restore the selection below so a failed request can be retried.
      }
      captureRoot.style.display = '';
      error.showModal();
      controls.style.display = 'flex';
    });
    document.addEventListener('keydown', onSelectionKeyDown, true);
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'START_REGION_CAPTURE') startRegionSelection(message.pageUrl, message.pageTitle);
  });
})();
