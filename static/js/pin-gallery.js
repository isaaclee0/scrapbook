/* Pin image navigation and saved gallery mutations. Notes intentionally stay outside. */
(function () {
    'use strict';
    const root = document.querySelector('[data-pin-gallery]');
    if (!root) return;
    const endpoint = `/api/pin/${root.dataset.pinId}/images`;
    const surface = root.querySelector('.pin-image-container');
    const image = surface.querySelector('.pin-image');
    const title = image.alt;
    const placeholder = '/static/images/default_pin.png';
    let images = [], selectedId = null, busy = false, ready = false;
    let pending = Promise.resolve();
    const missingDisplaySources = new Set();
    const missingThumbnailSources = new Map();
    const requestedId = new URLSearchParams(location.search).get('image');

    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Pin images');
    root.tabIndex = 0;
    root.dataset.galleryAdd = '';
    const toolbar = document.createElement('div');
    toolbar.className = 'gallery-toolbar';
    root.appendChild(toolbar);
    const controls = document.createElement('div');
    controls.className = 'gallery-navigation';
    controls.innerHTML = '<button type="button" data-gallery-previous aria-label="Previous image">‹</button><span data-gallery-position aria-live="polite" aria-atomic="true">Loading images…</span><button type="button" data-gallery-next aria-label="Next image">›</button>';
    const thumbs = document.createElement('div');
    thumbs.className = 'gallery-thumbnails';
    thumbs.setAttribute('aria-label', 'Choose an image');
    toolbar.append(thumbs, controls);
    const picker = document.createElement('button');
    picker.type = 'button';
    picker.className = 'gallery-icon-button';
    picker.dataset.galleryPicker = '';
    picker.setAttribute('aria-label', 'Add images');
    picker.title = 'Add images · or drop/paste into the gallery';
    picker.setAttribute('aria-haspopup', 'dialog');
    picker.textContent = '+';
    const menuToggle = document.createElement('button');
    menuToggle.type = 'button';
    menuToggle.className = 'image-control-btn gallery-menu-toggle';
    menuToggle.setAttribute('aria-label', 'Image actions');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-controls', 'gallery-actions');
    menuToggle.title = 'Image actions';
    menuToggle.textContent = '⋯';
    toolbar.appendChild(picker);
    surface.querySelector('.image-hover-controls').appendChild(menuToggle);
    const actions = document.createElement('div');
    actions.id = 'gallery-actions';
    actions.className = 'gallery-actions';
    actions.hidden = true;
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', 'Image actions');
    actions.innerHTML = '<button type="button" data-gallery-cover>Make cover</button><button type="button" data-gallery-earlier aria-label="Move image earlier">Move earlier</button><button type="button" data-gallery-later aria-label="Move image later">Move later</button><button type="button" data-gallery-replace>Replace image</button><button type="button" data-gallery-remove>Remove image</button><button type="button" data-gallery-fullscreen>Fullscreen image</button>';
    const extraActions = root.querySelector('[data-gallery-extra-actions]');
    if (extraActions) { extraActions.hidden = false; actions.appendChild(extraActions); }
    surface.appendChild(actions);
    toolbar.insertAdjacentHTML('beforeend', '<input type="file" accept="image/*" multiple data-gallery-files hidden><input type="file" accept="image/*" data-gallery-replacement hidden>');
    const dropHint = document.createElement('div');
    dropHint.className = 'gallery-drop-hint';
    dropHint.textContent = 'Drop images to add';
    dropHint.hidden = true;
    surface.appendChild(dropHint);
    const uploadFeedback = document.createElement('div');
    const uploadSummary = document.createElement('p');
    uploadSummary.setAttribute('role', 'status');
    const uploads = document.createElement('ul');
    uploads.className = 'gallery-upload-results';
    uploadFeedback.append(uploadSummary, uploads);
    const uploadProgress = { pending: 0, added: 0, replaced: 0 };
    let uploadNotice;
    const reviewUploads = document.createElement('button');
    reviewUploads.type = 'button';
    reviewUploads.textContent = 'Review failed uploads';
    reviewUploads.hidden = true;
    reviewUploads.onclick = updateUploadFeedback;
    root.appendChild(reviewUploads);
    const retryAction = document.createElement('button');
    retryAction.type = 'button';
    retryAction.textContent = 'Retry action';
    retryAction.hidden = true;
    root.appendChild(retryAction);
    const retryImage = document.createElement('button');
    retryImage.type = 'button';
    retryImage.textContent = 'Retry image';
    retryImage.className = 'gallery-image-retry';
    retryImage.hidden = true;
    surface.appendChild(retryImage);
    const $ = selector => root.querySelector(selector);
    const current = () => images.find(item => String(item.id) === String(selectedId)) || null;
    const index = () => images.findIndex(item => String(item.id) === String(selectedId));
    const displayKey = item => JSON.stringify([item.id, item.display_url, item.image_url]);
    const readableSource = item => missingDisplaySources.has(displayKey(item)) ? item.image_url : (item.display_url || item.image_url);
    const readableUrl = () => current() ? readableSource(current()) : null;

    function render() {
        const active = current(), position = index();
        const url = active ? readableSource(active) : placeholder;
        if (ready && (image.getAttribute('src') !== url || image.dataset.galleryImageId !== String(active?.id || ''))) {
            retryImage.hidden = true;
            image.src = url;
        }
        if (ready) image.dataset.originalUrl = active ? active.image_url : placeholder;
        image.dataset.galleryImageId = active ? active.id : '';
        image.alt = active ? `${title}, image ${position + 1} of ${images.length}` : title;
        $('[data-gallery-position]').textContent = !ready ? 'Loading images…' : images.length ? `${position + 1} / ${images.length}` : 'No images';
        for (const direction of ['previous', 'next']) {
            $(`[data-gallery-${direction}]`).hidden = images.length < 2;
        }
        root.setAttribute('aria-busy', String(busy || !ready));
        $('[data-gallery-cover]').disabled = busy || !ready || position <= 0;
        $('[data-gallery-cover]').textContent = position === 0 ? 'Cover image' : 'Make cover';
        $('[data-gallery-earlier]').disabled = busy || !ready || position <= 1;
        $('[data-gallery-later]').disabled = busy || !ready || position <= 0 || position === images.length - 1;
        for (const action of ['replace', 'remove', 'fullscreen']) $(`[data-gallery-${action}]`).disabled = busy || !ready || !active;
        root.querySelectorAll('[data-gallery-extra-actions] button, .fullscreen-btn').forEach(button => {
            button.disabled = busy || !ready || !active;
        });
        $('[data-gallery-picker]').disabled = !ready;
        thumbs.hidden = images.length < 2;
        // Keep keyboard focus on its selected thumbnail when the saved collection changes.
        const focusedId = document.activeElement && document.activeElement.dataset.galleryThumbnail;
        thumbs.replaceChildren();
        images.forEach((item, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.galleryThumbnail = item.id;
            button.setAttribute('aria-label', `Select image ${i + 1}`);
            button.setAttribute('aria-pressed', String(item === active));
            button.title = `Image ${i + 1}${i === 0 ? ' · Cover' : ''}`;
            const thumbnail = document.createElement('img');
            const sources = [...new Set([item.preview_url, item.display_url, item.image_url].filter(Boolean))];
            const key = JSON.stringify([item.id, ...sources]);
            if (!missingThumbnailSources.has(key)) missingThumbnailSources.set(key, new Set());
            const failed = missingThumbnailSources.get(key);
            const nextSource = () => sources.find(source => !failed.has(source));
            thumbnail.onerror = () => {
                failed.add(thumbnail.getAttribute('src'));
                const next = nextSource();
                if (next) thumbnail.src = next;
                else { thumbnail.onerror = null; thumbnail.src = placeholder; }
            };
            thumbnail.src = nextSource() || placeholder;
            thumbnail.alt = '';
            thumbnail.loading = 'lazy';
            button.appendChild(thumbnail);
            if (i === 0) {
                const badge = document.createElement('span');
                badge.textContent = '★';
                badge.setAttribute('aria-hidden', 'true');
                button.appendChild(badge);
            }
            button.addEventListener('click', () => select(item.id));
            thumbs.appendChild(button);
        });
        if (focusedId) {
            const focused = Array.from(thumbs.children).find(button => button.dataset.galleryThumbnail === focusedId);
            (focused || root).focus({ preventScroll: true });
        }
        // Scroll only the thumbnail strip, never the enclosing page or pin.
        const selectedThumb = thumbs.querySelector('[aria-pressed="true"]');
        if (selectedThumb && !thumbs.hidden) {
            const item = selectedThumb.getBoundingClientRect(), strip = thumbs.getBoundingClientRect();
            if (item.left < strip.left) thumbs.scrollLeft -= strip.left - item.left;
            else if (item.right > strip.right) thumbs.scrollLeft += item.right - strip.right;
        }
    }

    function closeActions(restoreFocus = false) {
        if (actions.hidden) return;
        actions.hidden = true;
        menuToggle.setAttribute('aria-expanded', 'false');
        if (restoreFocus) menuToggle.focus({ preventScroll: true });
    }
    function select(id) {
        closeActions();
        selectedId = id;
        render();
    }
    function navigate(delta) {
        if (images.length > 1) select(images[(index() + delta + images.length) % images.length].id);
    }
    function apply(data) {
        if (!Array.isArray(data.images)) throw new Error('The gallery response was incomplete. Please retry.');
        const oldPosition = index();
        images = data.images;
        if (!current()) selectedId = images[Math.max(0, Math.min(oldPosition, images.length - 1))]?.id || null;
        ready = true;
        render();
    }
    async function request(url, options) {
        const response = await fetch(url, options);
        let data;
        try { data = await response.json(); }
        catch (_) { throw new Error('Could not read the server response. Please retry.'); }
        if (!response.ok || !data.success) {
            const error = new Error(data.error || 'Could not save images. Please retry.');
            error.status = response.status;
            throw error;
        }
        return data;
    }
    async function report(error, retry) {
        retryAction.hidden = true;
        if (await showNotificationDialog(error.message, 'error', {action: 'Retry action'})) {
            retry();
        } else {
            retryAction.onclick = () => { retryAction.hidden = true; retry(); };
            retryAction.hidden = false;
        }
    }
    async function load(initial = false) {
        const data = await request(endpoint);
        if (initial) selectedId = requestedId;
        apply(data);
    }
    async function loadWithRecovery(initial = false) {
        try {
            await load(initial);
            retryAction.hidden = true;
        } catch (error) {
            if (!ready) {
                root.setAttribute('aria-busy', 'false');
                $('[data-gallery-position]').textContent = 'Images unavailable';
            }
            report(error, () => loadWithRecovery(initial));
        }
    }
    function enqueue(operation) {
        pending = pending.then(async () => {
            busy = true;
            render();
            try { return await operation(); }
            finally { busy = false; render(); }
        });
        // Each operation handles and displays its own error. Keep the queue alive.
        pending = pending.catch(error => { report(error, () => loadWithRecovery()); });
        return pending;
    }
    async function save(url, options) {
        try {
            apply(await request(url, options));
            if (typeof window.notifyPinOverlay === 'function') window.notifyPinOverlay('changed', 'updated');
        } catch (error) {
            if ([404, 409].includes(error.status)) {
                try { await load(); } catch (_) { /* Preserve the last saved gallery if refresh fails. */ }
            }
            throw error;
        }
    }
    function manage(payload) {
        return enqueue(async () => {
            try {
                await save(endpoint + '/manage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                retryAction.hidden = true;
            } catch (error) { report(error, () => manage(payload)); }
        });
    }
    function reorder(delta) {
        const position = index();
        if (position <= 0 || position + delta <= 0 || position + delta >= images.length) return;
        const ids = images.map(item => item.id);
        [ids[position], ids[position + delta]] = [ids[position + delta], ids[position]];
        manage({ action: 'reorder', image_ids: ids });
    }
    function updateUploadFeedback() {
        const { pending, added, replaced } = uploadProgress;
        let message;
        if (pending) message = pending === 1 ? 'Uploading image…' : `Uploading ${pending} images…`;
        else if (added && replaced) message = 'Images saved';
        else if (added) message = added === 1 ? 'Image added' : `${added} images added`;
        else if (replaced) message = replaced === 1 ? 'Image replaced' : `${replaced} images replaced`;
        else message = 'Upload failed';
        uploadSummary.textContent = message;
        reviewUploads.hidden = true;
        if (!uploadNotice) {
            uploadNotice = showNotificationDialog(uploadFeedback, 'info', {title: 'Image uploads'}).then(() => {
                uploadNotice = null;
                reviewUploads.hidden = !uploads.childElementCount;
            });
        }
    }
    function uploadFiles(files, replaceId = null) {
        Array.from(files).forEach(file => {
            const row = document.createElement('li');
            const attempt = () => {
                if (!uploadProgress.pending) { uploadProgress.added = 0; uploadProgress.replaced = 0; }
                uploadProgress.pending++;
                if (row.contains(document.activeElement)) uploadFeedback.closest('dialog')?.querySelector('[autofocus]').focus();
                row.remove();
                updateUploadFeedback();
                return enqueue(async () => {
                    const form = new FormData();
                    form.append('file', file);
                    if (replaceId !== null) form.append('replace_id', replaceId);
                    try {
                        await save(endpoint, { method: 'POST', body: form });
                        uploadProgress[replaceId === null ? 'added' : 'replaced']++;
                    } catch (error) {
                        row.textContent = `${file.name}: ${error.message} `;
                        const retry = document.createElement('button');
                        retry.type = 'button';
                        retry.textContent = 'Retry';
                        retry.setAttribute('aria-label', `Retry ${file.name}`);
                        retry.onclick = attempt;
                        row.appendChild(retry);
                        uploads.appendChild(row);
                    } finally {
                        uploadProgress.pending--;
                        updateUploadFeedback();
                    }
                });
            };
            attempt();
        });
    }
    function openAddImage() {
        if (!ready || document.querySelector('.gallery-add-dialog')) return;
        closeActions();
        const dialog = document.createElement('dialog');
        dialog.className = 'gallery-add-dialog';
        dialog.setAttribute('aria-labelledby', 'gallery-add-heading');
        dialog.innerHTML = `
            <form novalidate>
                <h2 id="gallery-add-heading">Add an image</h2>
                <p class="gallery-add-intro">Add an image URL, or copy and paste an image here.</p>
                <label for="gallery-image-url">Image URL</label>
                <input id="gallery-image-url" type="url" placeholder="https://…" autocomplete="off" spellcheck="false" maxlength="2048" aria-describedby="gallery-url-help" autofocus>
                <p id="gallery-url-help" class="gallery-add-help">Use a link directly to an image.</p>
                <div class="gallery-paste-area" tabindex="0" role="group" aria-label="Paste or drop images here">
                    <div data-paste-prompt><span class="gallery-paste-symbol" aria-hidden="true">▧</span><strong>Paste an image here</strong><span>or drag and drop</span></div>
                    <div class="gallery-add-preview" hidden></div>
                </div>
                <div class="gallery-add-source"><button type="button" data-computer-upload>Upload from computer</button><span data-selection-count></span></div>
                <input type="file" accept="image/*" multiple hidden data-dialog-files>
                <p class="gallery-add-error" role="alert" hidden></p>
                <div class="gallery-add-footer"><button type="button" data-cancel>Cancel</button><button type="submit" data-submit disabled>Add image</button></div>
            </form>`;
        const form = dialog.querySelector('form');
        const urlInput = dialog.querySelector('input[type="url"]');
        const preview = dialog.querySelector('.gallery-add-preview');
        const pasteArea = dialog.querySelector('.gallery-paste-area');
        const prompt = dialog.querySelector('[data-paste-prompt]');
        const selectionCount = dialog.querySelector('[data-selection-count]');
        const error = dialog.querySelector('[role="alert"]');
        const submit = dialog.querySelector('[data-submit]');
        const cancel = dialog.querySelector('[data-cancel]');
        const fileInput = dialog.querySelector('[data-dialog-files]');
        let files = [], objectUrls = [], imageUrl = '', previewTimer, generation = 0, saving = false;
        function showError(message = '') {
            error.textContent = message;
            error.hidden = !message;
        }
        function clearPreview() {
            clearTimeout(previewTimer);
            generation++;
            objectUrls.forEach(url => URL.revokeObjectURL(url));
            objectUrls = [];
            files = [];
            imageUrl = '';
            preview.replaceChildren();
            preview.hidden = true;
            prompt.hidden = false;
            selectionCount.textContent = '';
            submit.disabled = true;
            submit.textContent = 'Add image';
            showError();
        }
        function stageFiles(incoming) {
            if (saving) return;
            const selected = Array.from(incoming).filter(file => file.type.startsWith('image/'));
            if (!selected.length) { showError('Choose an image file to add.'); return; }
            clearPreview();
            urlInput.value = '';
            files = selected;
            for (const [index, file] of files.entries()) {
                const thumbnail = document.createElement('img');
                const url = URL.createObjectURL(file);
                objectUrls.push(url);
                thumbnail.src = url;
                thumbnail.alt = `Selected image ${index + 1}`;
                preview.appendChild(thumbnail);
            }
            preview.hidden = false;
            prompt.hidden = true;
            selectionCount.textContent = files.length === 1 ? '1 image selected' : `${files.length} images selected`;
            submit.textContent = files.length === 1 ? 'Add image' : `Add ${files.length} images`;
            submit.disabled = false;
        }
        urlInput.addEventListener('input', () => {
            clearPreview();
            const value = urlInput.value.trim();
            if (!value) return;
            try {
                const parsed = new URL(value);
                if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || /[\s\\\x00-\x1f\x7f]/.test(value)) throw new Error();
            } catch (_) { showError('Enter an image URL starting with http:// or https://.'); return; }
            const version = generation;
            selectionCount.textContent = 'Loading preview…';
            previewTimer = setTimeout(() => {
                const candidate = document.createElement('img');
                candidate.alt = 'Image preview';
                candidate.onload = () => {
                    if (!dialog.open || generation !== version) return;
                    imageUrl = value;
                    preview.hidden = false;
                    prompt.hidden = true;
                    selectionCount.textContent = '1 image selected';
                    submit.disabled = false;
                };
                candidate.onerror = () => {
                    if (!dialog.open || generation !== version) return;
                    selectionCount.textContent = '';
                    preview.replaceChildren();
                    showError('Couldn’t load that image. Check the image URL or upload it from your computer.');
                };
                preview.appendChild(candidate);
                candidate.src = value;
            }, 250);
        });
        dialog.addEventListener('paste', event => {
            const pasted = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
            if (pasted.length) { event.preventDefault(); stageFiles(pasted); }
        });
        dialog.addEventListener('dragover', event => {
            if (hasFiles(event)) { event.preventDefault(); if (!saving) pasteArea.classList.add('is-dragging'); }
        });
        dialog.addEventListener('dragleave', event => {
            if (!dialog.contains(event.relatedTarget)) pasteArea.classList.remove('is-dragging');
        });
        dialog.addEventListener('drop', event => {
            if (!hasFiles(event)) return;
            event.preventDefault();
            pasteArea.classList.remove('is-dragging');
            stageFiles(event.dataTransfer.files);
        });
        dialog.querySelector('[data-computer-upload]').onclick = () => fileInput.click();
        fileInput.onchange = () => { stageFiles(fileInput.files); fileInput.value = ''; };
        cancel.onclick = () => dialog.close();
        dialog.addEventListener('keydown', event => {
            if (event.key !== 'Tab') return;
            const focusable = dialog.querySelectorAll('button:not(:disabled), input:not(:disabled):not([hidden]), [tabindex="0"]');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
        dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
        dialog.addEventListener('close', () => { clearPreview(); dialog.remove(); picker.focus({ preventScroll: true }); });
        form.onsubmit = event => {
            event.preventDefault();
            if (saving || submit.disabled) return;
            if (files.length) {
                const selected = files;
                dialog.close();
                uploadFiles(selected);
                return;
            }
            if (!imageUrl) return;
            const data = new FormData();
            data.append('image_url', imageUrl);
            saving = true;
            showError();
            form.querySelectorAll('button, input').forEach(control => { control.disabled = true; });
            submit.textContent = 'Adding…';
            enqueue(async () => {
                try {
                    await save(endpoint, { method: 'POST', body: data });
                    dialog.close();
                    showNotificationDialog('Image added', 'success');
                } catch (failure) {
                    showError(failure.message);
                    form.querySelectorAll('button, input').forEach(control => { control.disabled = false; });
                    submit.textContent = 'Add image';
                    submit.focus({ preventScroll: true });
                } finally { saving = false; }
            });
        };
        document.body.appendChild(dialog);
        dialog.showModal();
        urlInput.focus();
    }
    function chooseReplacement() {
        if (current() && !busy) $('[data-gallery-replacement]').click();
        document.getElementById('toolsMenu')?.classList.remove('active');
    }
    function removeSelected() {
        if (current() && !busy) return manage({ action: 'remove', image_id: current().id });
    }
    function fullscreen(opener = document.activeElement) {
        const active = current();
        if (!active) return;
        const dialog = document.createElement('dialog');
        dialog.className = 'gallery-fullscreen';
        dialog.setAttribute('aria-label', 'Fullscreen image');
        dialog.innerHTML = '<div class="gallery-fullscreen-toolbar"><button type="button" data-zoom>Enlarge image</button><button type="button" data-close>Close fullscreen</button></div><div class="gallery-fullscreen-viewport"><img alt=""><div class="gallery-fullscreen-error" hidden>Original image could not load. <button type="button">Retry original</button></div></div>';
        const original = dialog.querySelector('img');
        const viewport = dialog.querySelector('.gallery-fullscreen-viewport');
        original.src = active.image_url;
        original.alt = image.alt;
        let enlarged = false, pan = null;
        const zoom = dialog.querySelector('[data-zoom]');
        zoom.onclick = () => {
            enlarged = !enlarged;
            dialog.classList.toggle('is-enlarged', enlarged);
            zoom.textContent = enlarged ? 'Fit image' : 'Enlarge image';
            viewport.scrollTo(0, 0);
        };
        const failed = dialog.querySelector('.gallery-fullscreen-error');
        const fallbackSource = readableSource(active);
        let triedFallback = false;
        original.onerror = () => {
            if (!triedFallback && fallbackSource !== active.image_url) {
                triedFallback = true;
                original.src = fallbackSource;
                return;
            }
            failed.hidden = false;
        };
        original.onload = () => { failed.hidden = true; };
        failed.querySelector('button').onclick = () => {
            failed.hidden = true;
            triedFallback = false;
            original.removeAttribute('src');
            requestAnimationFrame(() => { if (dialog.isConnected && dialog.open) original.src = active.image_url; });
        };
        dialog.querySelector('[data-close]').onclick = () => dialog.close();
        dialog.addEventListener('close', () => { dialog.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); });
        viewport.addEventListener('pointerdown', event => {
            if (!enlarged || event.target.closest('button')) return;
            pan = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
            viewport.setPointerCapture(event.pointerId);
        });
        viewport.addEventListener('pointermove', event => {
            if (!pan) return;
            viewport.scrollLeft = pan.left + pan.x - event.clientX;
            viewport.scrollTop = pan.top + pan.y - event.clientY;
        });
        viewport.addEventListener('pointerup', () => { pan = null; });
        viewport.addEventListener('pointercancel', () => { pan = null; });
        original.draggable = false;
        document.body.appendChild(dialog);
        dialog.showModal();
        dialog.querySelector('[data-close]').focus();
    }

    // Called by the embedded template's document listener before base-page
    // shortcuts. Target handlers have already had a chance to consume Escape.
    function handleEscape(event) {
        if (event.key !== 'Escape' || event.defaultPrevented) return false;
        // Native dialogs close through their own cancel default action. Do not
        // prevent that action or forward the same key to the enclosing pin.
        if (document.querySelector('dialog[open]')) return true;
        if (!actions.hidden) {
            event.preventDefault();
            closeActions(true);
            return true;
        }
        const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
        const confirmations = Array.from(document.querySelectorAll('.confirmation-dialog-overlay')).filter(visible);
        if (confirmations.length) {
            event.preventDefault();
            confirmations[confirmations.length - 1].remove();
            return true;
        }
        const modals = Array.from(document.querySelectorAll('.modal')).filter(visible);
        if (modals.length) {
            event.preventDefault();
            const modal = modals[modals.length - 1];
            const cancel = modal.querySelector('.secondary-button, .modal-header .close-button');
            if (cancel) cancel.click();
            else { modal.classList.remove('active'); modal.style.display = 'none'; }
            return true;
        }
        const menus = Array.from(document.querySelectorAll('.tools-menu.active, .board-menu.active, .section-menu.active')).filter(visible);
        if (menus.length) {
            event.preventDefault();
            menus[menus.length - 1].classList.remove('active');
            return true;
        }
        const urlEditor = document.getElementById('urlEdit');
        if (urlEditor && visible(urlEditor)) {
            event.preventDefault();
            if (typeof window.cancelUrlEdit === 'function') window.cancelUrlEdit();
            return true;
        }
        if (event.target.closest('[contenteditable="true"]')) {
            event.preventDefault();
            return true;
        }
        return false;
    }

    $('[data-gallery-previous]').onclick = () => navigate(-1);
    $('[data-gallery-next]').onclick = () => navigate(1);
    $('[data-gallery-cover]').onclick = () => current() && manage({ action: 'cover', image_id: current().id });
    $('[data-gallery-earlier]').onclick = () => reorder(-1);
    $('[data-gallery-later]').onclick = () => reorder(1);
    $('[data-gallery-replace]').onclick = chooseReplacement;
    $('[data-gallery-remove]').onclick = removeSelected;
    $('[data-gallery-fullscreen]').onclick = () => fullscreen(menuToggle);
    $('[data-gallery-picker]').onclick = openAddImage;
    $('[data-gallery-files]').onchange = event => { uploadFiles(event.target.files); event.target.value = ''; };
    $('[data-gallery-replacement]').onchange = event => { if (current()) uploadFiles(event.target.files, current().id); event.target.value = ''; };
    menuToggle.onclick = () => {
        if (!actions.hidden) { closeActions(); return; }
        const surfaceBounds = surface.getBoundingClientRect();
        const menuBottom = menuToggle.getBoundingClientRect().bottom;
        actions.style.top = `${menuBottom - surfaceBounds.top + 8}px`;
        actions.style.maxHeight = `${Math.min(420, Math.max(0, surfaceBounds.bottom - menuBottom - 20))}px`;
        actions.hidden = false;
        menuToggle.setAttribute('aria-expanded', 'true');
        actions.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    };
    actions.addEventListener('click', event => {
        // Close before the action can disable its button or open a native dialog.
        if (event.target.closest('button:not(:disabled)')) closeActions(true);
    }, true);
    document.addEventListener('pointerdown', event => {
        if (!actions.contains(event.target) && !menuToggle.contains(event.target)) closeActions();
    });
    document.addEventListener('focusin', event => {
        // Safari focuses this tabindex ancestor when a menu button is clicked.
        // Outside pointer presses are handled separately, before focus changes.
        if (!actions.contains(event.target) && event.target !== menuToggle && event.target !== root) closeActions();
    });
    window.addEventListener('resize', () => closeActions());
    const hasFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
    root.addEventListener('dragover', event => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        if (ready) { closeActions(); dropHint.hidden = false; }
    });
    root.addEventListener('dragleave', event => {
        if (!root.contains(event.relatedTarget)) dropHint.hidden = true;
    });
    root.addEventListener('drop', event => {
        dropHint.hidden = true;
        if (!hasFiles(event)) return;
        event.preventDefault();
        if (ready) uploadFiles(event.dataTransfer.files);
    });
    root.addEventListener('paste', event => {
        if (event.target.closest('input, textarea, [contenteditable="true"]')) return;
        const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
        if (files.length && ready) { event.preventDefault(); uploadFiles(files); }
    });
    root.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !actions.hidden) { event.preventDefault(); closeActions(true); return; }
        if (event.target.closest('input, textarea, [contenteditable="true"]') || actions.contains(event.target)) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); navigate(event.key === 'ArrowLeft' ? -1 : 1); }
    });
    let gesture = null;
    surface.style.touchAction = 'pan-y pinch-zoom';
    surface.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' && !event.target.closest('button')) {
            gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
            if (event.isTrusted) surface.setPointerCapture(event.pointerId);
        }
    });
    surface.addEventListener('pointerup', event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
        gesture = null;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) navigate(dx < 0 ? 1 : -1);
    });
    surface.addEventListener('pointercancel', () => { gesture = null; });
    image.onerror = async () => {
        const active = current();
        if (!active) {
            if (!ready && image.dataset.originalUrl && image.getAttribute('src') !== image.dataset.originalUrl) {
                image.src = image.dataset.originalUrl;
            }
            return;
        }
        const display = active.display_url || active.image_url;
        const key = displayKey(active);
        if (image.getAttribute('src') === display && display !== active.image_url && !missingDisplaySources.has(key)) {
            missingDisplaySources.add(key);
            retryImage.hidden = true;
            image.src = active.image_url;
            return;
        }
        if (!retryImage.hidden) return;
        const retry = await showNotificationDialog('This image could not load.', 'error', {action: 'Retry image'});
        if (current() && displayKey(current()) === key && !image.naturalWidth) {
            if (retry) retryImage.onclick();
            else retryImage.hidden = false;
        }
    };
    image.onload = () => { retryImage.hidden = true; };
    retryImage.onclick = () => {
        retryImage.hidden = true;
        const source = readableUrl() || placeholder;
        const key = current() ? displayKey(current()) : null;
        image.removeAttribute('src');
        requestAnimationFrame(() => {
            if (current() && displayKey(current()) === key && readableUrl() === source) image.src = source;
        });
    };

    window.pinGallery = { current, readableUrl, fullscreen, handleEscape, replace: chooseReplacement, remove: removeSelected, uploadFiles, reload: load,
        async saveImage(value) {
            if (value instanceof Blob) return uploadFiles([value], current()?.id ?? null);
            if (value === placeholder) return removeSelected();
            if (typeof value === 'string' && value.startsWith('data:image/')) {
                const response = await fetch(value);
                uploadFiles([new File([await response.blob()], 'replacement.png', { type: response.headers.get('content-type') || 'image/png' })], current()?.id ?? null);
            }
        }
    };
    render();
    loadWithRecovery(true);
})();
