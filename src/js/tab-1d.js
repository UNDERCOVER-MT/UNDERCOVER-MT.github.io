// Interactive profiles sampled from the four final 3D models.
(function () {
    'use strict';

    const COLORS = ['#d73027', '#542788', '#2166ac', '#1a9850'];
    const SERIES = [
        { name: 'Gravity', axis: 'Density contrast (kg/m³)', sampleIndex: 1 },
        { name: 'Magnetic', axis: 'Susceptibility (SI)', sampleIndex: 2 },
        { name: 'Seismic', axis: 'Vs (km/s)', sampleIndex: 3 },
        { name: 'MT', axis: 'log₁₀ Resistivity (Ω·m)', sampleIndex: 4 }
    ];

    let map1d = null;
    let oneDChart = null;
    let selectedMarker = null;

    function modelData() {
        return window.finalModels1d;
    }

    function profileSeries(profile, sampleIndex) {
        return profile[2]
            .map((sample) => [Number(sample[sampleIndex]), Number(sample[0])])
            .filter((point) => point.every(Number.isFinite));
    }

    function formatValue(seriesName, value) {
        if (seriesName === 'Gravity') return `${value.toFixed(2)} kg/m³`;
        if (seriesName === 'Magnetic') return `${value.toExponential(3)} SI`;
        if (seriesName === 'Seismic') return `${value.toFixed(3)} km/s`;
        return `${value.toFixed(3)} log₁₀(Ω·m)`;
    }

    function tooltipFormatter(params) {
        const value = Number(params.value[0]);
        const depth = Number(params.value[1]);
        return [
            `<b>${params.seriesName}</b>`,
            `Depth: ${depth.toFixed(3)} km`,
            `Value: ${formatValue(params.seriesName, value)}`
        ].join('<br>');
    }

    function init1DChart() {
        if (oneDChart) return;
        const element = document.getElementById('oneDChart');
        if (!element || typeof echarts === 'undefined') return;

        const gridLeft = ['5%', '29%', '53%', '77%'];
        const grids = SERIES.map((_, index) => ({
            left: gridLeft[index],
            width: '18%',
            top: 78,
            bottom: 45,
            containLabel: index === 0
        }));

        const xAxes = SERIES.map((definition, index) => ({
            gridIndex: index,
            type: 'value',
            scale: true,
            name: definition.axis,
            nameLocation: 'middle',
            nameGap: 30,
            position: 'top',
            splitLine: { show: false },
            axisLine: { lineStyle: { color: COLORS[index], width: 2 } },
            axisLabel: {
                color: COLORS[index],
                hideOverlap: true,
                formatter: index === 1 ? (value) => Number(value).toExponential(1) : undefined
            },
            nameTextStyle: { color: COLORS[index], fontWeight: 'bold' }
        }));

        const yAxes = SERIES.map((_, index) => ({
            gridIndex: index,
            type: 'value',
            inverse: true,
            min: 0,
            max: 100,
            name: index === 0 ? 'Depth (km)' : '',
            nameLocation: 'middle',
            nameGap: 42,
            axisLabel: { show: index === 0 },
            axisTick: { show: index === 0 },
            axisLine: { show: index === 0 },
            splitLine: { lineStyle: { color: '#e5e7eb' } }
        }));

        const chartSeries = SERIES.map((definition, index) => ({
            name: definition.name,
            type: 'line',
            step: 'end',
            showSymbol: false,
            xAxisIndex: index,
            yAxisIndex: index,
            data: [],
            lineStyle: { width: 2, color: COLORS[index] },
            itemStyle: { color: COLORS[index] },
            emphasis: { focus: 'series' }
        }));

        oneDChart = echarts.init(element, null, { renderer: 'canvas' });
        oneDChart.setOption({
            animation: false,
            title: {
                text: 'Final-model 1D profiles',
                subtext: 'Select a blue model location on the map',
                left: 12,
                top: 3,
                textStyle: { fontSize: 16 },
                subtextStyle: { fontSize: 12 }
            },
            tooltip: {
                trigger: 'item',
                formatter: tooltipFormatter,
                confine: true,
                backgroundColor: 'rgba(255,255,255,0.96)',
                borderColor: '#d1d5db',
                textStyle: { color: '#1f2937' }
            },
            grid: grids,
            xAxis: xAxes,
            yAxis: yAxes,
            series: chartSeries
        });
    }

    function updateChart(profile) {
        init1DChart();
        if (!oneDChart || !profile) return;

        const lon = Number(profile[0]);
        const lat = Number(profile[1]);
        oneDChart.setOption({
            title: {
                text: `Final-model 1D profiles — ${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E`,
                subtext: 'Gravity · Magnetic · Seismic Vs · MT log₁₀ resistivity'
            },
            series: SERIES.map((definition) => ({
                name: definition.name,
                data: profileSeries(profile, definition.sampleIndex)
            }))
        });
    }

    function selectProfile(profile, marker) {
        if (selectedMarker) {
            selectedMarker.setStyle({
                radius: 3.5,
                color: '#111827',
                weight: 0.8,
                fillColor: '#0077ff'
            });
        }
        marker.setStyle({
            radius: 7,
            color: '#fff',
            weight: 2,
            fillColor: '#ff8c00'
        });
        marker.bringToFront();
        selectedMarker = marker;
        updateChart(profile);
    }

    function showMapMessage(message) {
        const mapElement = document.getElementById('map1d');
        if (mapElement) mapElement.innerHTML = `<div class="oneD-error">${message}</div>`;
    }

    function init1DMap() {
        if (map1d) return;
        const dataset = modelData();

        if (typeof L === 'undefined') {
            showMapMessage('The map library could not be loaded.');
            return;
        }
        if (!dataset || !Array.isArray(dataset.profiles) || !dataset.profiles.length) {
            showMapMessage('The final 1D model profiles could not be loaded.');
            return;
        }

        map1d = L.map('map1d', {
            center: [66, 28.2],
            zoom: 7,
            minZoom: 2,
            preferCanvas: true,
            attributionControl: true
        });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map1d);

        const pointsLayer = L.layerGroup().addTo(map1d);
        const bounds = [];
        let firstMarker = null;

        dataset.profiles.forEach((profile, index) => {
            const lon = Number(profile[0]);
            const lat = Number(profile[1]);
            const marker = L.circleMarker([lat, lon], {
                radius: 3.5,
                fillColor: '#0077ff',
                color: '#111827',
                weight: 0.8,
                fillOpacity: 0.7
            });

            marker.bindTooltip(
                `${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E<br>` +
                `${profile[2].length} levels to ${dataset.maximumDepthKm} km`,
                { direction: 'top' }
            );
            marker.on('click', () => selectProfile(profile, marker));
            marker.addTo(pointsLayer);
            bounds.push([lat, lon]);
            if (index === 0) firstMarker = marker;
        });

        map1d.fitBounds(bounds, { padding: [20, 20] });
        L.control.scale({ imperial: false }).addTo(map1d);
        selectProfile(dataset.profiles[0], firstMarker);
        setTimeout(() => map1d.invalidateSize(), 50);
    }

    function setup1DPanel() {
        const panel = document.getElementById('oneDPanel');
        const handle = document.getElementById('oneDHandle');
        const toggleButton = document.getElementById('oneDToggle');
        if (!panel || !handle || !toggleButton) return;

        let dragging = false;
        let startY = 0;
        let startHeight = 0;

        function resizeViews() {
            if (map1d) map1d.invalidateSize();
            if (oneDChart) oneDChart.resize();
        }

        function setPanelHeight(height) {
            const maximum = Math.floor(window.innerHeight * 0.72);
            const bounded = Math.max(180, Math.min(maximum, height));
            panel.style.flexBasis = `${bounded}px`;
            panel.style.height = `${bounded}px`;
            resizeViews();
        }

        handle.addEventListener('pointerdown', (event) => {
            if (event.target === toggleButton || panel.classList.contains('is-collapsed')) return;
            dragging = true;
            startY = event.clientY;
            startHeight = panel.getBoundingClientRect().height;
            handle.setPointerCapture(event.pointerId);
            document.body.classList.add('oneD-resizing');
        });
        handle.addEventListener('pointermove', (event) => {
            if (dragging) setPanelHeight(startHeight + startY - event.clientY);
        });
        const stopDragging = () => {
            dragging = false;
            document.body.classList.remove('oneD-resizing');
        };
        handle.addEventListener('pointerup', stopDragging);
        handle.addEventListener('pointercancel', stopDragging);

        toggleButton.addEventListener('click', () => {
            const collapsed = panel.classList.toggle('is-collapsed');
            toggleButton.textContent = collapsed ? 'Expand' : 'Collapse';
            toggleButton.setAttribute('aria-expanded', String(!collapsed));
            setTimeout(resizeViews, 100);
        });
        window.addEventListener('resize', resizeViews);
    }

    document.addEventListener('DOMContentLoaded', () => {
        const tabButton = document.getElementById('models1d-tab');
        if (tabButton) {
            tabButton.addEventListener('shown.bs.tab', () => {
                init1DMap();
                init1DChart();
                setTimeout(() => {
                    if (map1d) map1d.invalidateSize();
                    if (oneDChart) oneDChart.resize();
                }, 100);
            });
        }
        setup1DPanel();
    });
})();
