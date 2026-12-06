// Show one acknowledgement at a time, including when another Scrappl form is open.
(() => {
    const pending = [];
    let active = false;

    function showNext() {
        if (active || !pending.length) return;
        active = true;
        const {message, type, options, resolve} = pending.shift();
        const dialog = document.createElement('dialog');
        dialog.className = 'scrappl-notice';
        dialog.setAttribute('aria-labelledby', 'scrappl-notice-title');
        dialog.innerHTML = '<h2 id="scrappl-notice-title"></h2><div class="notice-body"></div>' +
            '<form method="dialog"><button value="dismiss" autofocus>OK</button></form>';
        dialog.querySelector('h2').textContent = options.title || (type === 'success' ? 'Success' : 'Attention needed');
        const body = dialog.querySelector('.notice-body');
        if (message instanceof Node) {
            body.append(message);
        } else {
            body.textContent = message;
            body.id = 'scrappl-notice-message';
            dialog.setAttribute('aria-describedby', body.id);
        }
        if (options.action) {
            const action = document.createElement('button');
            action.value = 'action';
            action.textContent = options.action;
            dialog.querySelector('form').append(action);
        }
        // Keep shortcuts on the underlying pin, board or editing form from firing.
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('close', () => {
            dialog.remove();
            active = false;
            resolve(dialog.returnValue === 'action');
            showNext();
        }, {once: true});
        document.body.append(dialog);
        dialog.showModal();
    }

    window.showNotificationDialog = (message, type = 'error', options = {}) => new Promise(resolve => {
        pending.push({message, type, options, resolve});
        showNext();
    });
})();
