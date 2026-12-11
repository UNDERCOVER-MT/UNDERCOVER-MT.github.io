(function () {
    'use strict';

    const tabs = {
        maps: 'maps-tab',
        models1d: 'models1d-tab',
        models3d: 'models3d-tab'
    };
    let pendingHistoryTab = null;

    function requestedTab() {
        const tab = new URL(window.location.href).searchParams.get('tab');
        return Object.hasOwn(tabs, tab) ? tab : 'maps';
    }

    function tabNameForButton(button) {
        return Object.keys(tabs).find((name) => tabs[name] === button.id);
    }

    function updateUrl(tab, method) {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', tab);
        window.history[method]({ tab: tab }, '', url);
    }

    function showTab(tab, fromHistory) {
        const button = document.getElementById(tabs[tab]);
        if (!button || button.classList.contains('active')) {
            pendingHistoryTab = null;
            return;
        }
        pendingHistoryTab = fromHistory ? tab : null;
        bootstrap.Tab.getOrCreateInstance(button).show();
    }

    document.addEventListener('DOMContentLoaded', function () {
        Object.values(tabs).forEach(function (buttonId) {
            const button = document.getElementById(buttonId);
            if (!button) return;

            button.addEventListener('shown.bs.tab', function () {
                const tab = tabNameForButton(button);
                if (tab === 'maps' && window.map) {
                    setTimeout(function () {
                        window.map.invalidateSize();
                    }, 0);
                }

                if (!tab) return;
                if (pendingHistoryTab === tab) {
                    pendingHistoryTab = null;
                    return;
                }
                updateUrl(tab, 'pushState');
            });
        });

        const initialTab = requestedTab();
        updateUrl(initialTab, 'replaceState');
        showTab(initialTab, true);

        window.addEventListener('popstate', function () {
            showTab(requestedTab(), true);
        });
    });
})();
